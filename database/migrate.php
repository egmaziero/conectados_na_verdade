<?php
/**
 * Executor de migrações versionadas do banco de dados MySQL.
 *
 * Uso via CLI (SSH no servidor):
 *   php database/migrate.php
 *   php database/migrate.php --status
 *
 * Também pode ser incluído por api/site-data.php para consultar/executar
 * migrações pendentes a partir de uma sessão administrativa autenticada.
 *
 * Compatível com PHP 7.4+ sem dependências externas.
 */

declare(strict_types=1);

date_default_timezone_set('America/Sao_Paulo');

$CNV_BASE_DIR = dirname(__DIR__);
require_once $CNV_BASE_DIR . DIRECTORY_SEPARATOR . 'api' . DIRECTORY_SEPARATOR . 'db.php';

/**
 * Divide um script SQL em instruções individuais respeitando strings e comentários.
 *
 * @return array<int, string>
 */
function migrations_split_sql(string $sql): array
{
    $statements = [];
    $buffer = '';
    $len = strlen($sql);
    $inSingle = false;
    $inDouble = false;
    $inBacktick = false;
    $inLineComment = false;
    $inBlockComment = false;

    for ($i = 0; $i < $len; $i++) {
        $ch = $sql[$i];
        $next = ($i + 1 < $len) ? $sql[$i + 1] : '';

        if ($inLineComment) {
            if ($ch === "\n") {
                $inLineComment = false;
            }
            continue;
        }

        if ($inBlockComment) {
            if ($ch === '*' && $next === '/') {
                $inBlockComment = false;
                $i++;
            }
            continue;
        }

        if (!$inSingle && !$inDouble && !$inBacktick) {
            if ($ch === '-' && $next === '-') {
                $inLineComment = true;
                $i++;
                continue;
            }
            if ($ch === '#') {
                $inLineComment = true;
                continue;
            }
            if ($ch === '/' && $next === '*') {
                $inBlockComment = true;
                $i++;
                continue;
            }
        }

        if ($ch === "'" && !$inDouble && !$inBacktick) {
            $escaped = ($i > 0 && $sql[$i - 1] === '\\');
            if (!$escaped) {
                $inSingle = !$inSingle;
            }
        } elseif ($ch === '"' && !$inSingle && !$inBacktick) {
            $escaped = ($i > 0 && $sql[$i - 1] === '\\');
            if (!$escaped) {
                $inDouble = !$inDouble;
            }
        } elseif ($ch === '`' && !$inSingle && !$inDouble) {
            $inBacktick = !$inBacktick;
        }

        if ($ch === ';' && !$inSingle && !$inDouble && !$inBacktick) {
            $trimmed = trim($buffer);
            if ($trimmed !== '') {
                $statements[] = $trimmed;
            }
            $buffer = '';
        } else {
            $buffer .= $ch;
        }
    }

    $trimmed = trim($buffer);
    if ($trimmed !== '') {
        $statements[] = $trimmed;
    }

    return $statements;
}

/**
 * Descobre todos os arquivos de migração em database/migrations/ ordenados pelo nome.
 *
 * @return array<int, array<string, string>>
 */
function migrations_discover_files(string $migrationsDir): array
{
    if (!is_dir($migrationsDir)) {
        return [];
    }

    $entries = scandir($migrationsDir);
    if (!is_array($entries)) {
        return [];
    }

    $migrations = [];
    foreach ($entries as $fname) {
        if (!preg_match('/^(\d{3}_[a-zA-Z0-9_]+)\.(sql|php)$/', $fname, $m)) {
            continue;
        }
        $migrations[] = [
            'version' => $m[1],
            'type' => $m[2],
            'filename' => $fname,
            'path' => $migrationsDir . DIRECTORY_SEPARATOR . $fname,
            'description' => str_replace('_', ' ', $m[1]),
        ];
    }

    usort($migrations, function (array $a, array $b): int {
        return strcmp($a['filename'], $b['filename']);
    });

    return $migrations;
}

/**
 * Garante que a tabela schema_migrations exista.
 */
function migrations_ensure_table(PDO $pdo): void
{
    $pdo->exec(
        'CREATE TABLE IF NOT EXISTS `schema_migrations` (
            `version` VARCHAR(64) NOT NULL,
            `description` VARCHAR(255) NOT NULL,
            `applied_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (`version`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
    );
}

/**
 * Retorna mapa de versões já aplicadas [version => applied_at].
 *
 * @return array<string, string>
 */
function migrations_get_applied(PDO $pdo): array
{
    if (!db_table_exists($pdo, 'schema_migrations')) {
        return [];
    }
    $rows = $pdo->query('SELECT version, applied_at FROM schema_migrations ORDER BY version ASC')->fetchAll();
    $applied = [];
    foreach ($rows as $row) {
        $applied[(string)$row['version']] = (string)$row['applied_at'];
    }
    return $applied;
}

/**
 * Retorna o status atual das migrações (aplicadas e pendentes).
 *
 * @return array<string, mixed>
 */
function migrations_get_status(PDO $pdo, ?string $baseDir = null): array
{
    $root = $baseDir ?: dirname(__DIR__);
    $migrationsDir = $root . DIRECTORY_SEPARATOR . 'database' . DIRECTORY_SEPARATOR . 'migrations';
    $all = migrations_discover_files($migrationsDir);
    $appliedMap = migrations_get_applied($pdo);

    $items = [];
    $pendingCount = 0;
    foreach ($all as $m) {
        $isApplied = isset($appliedMap[$m['version']]);
        if (!$isApplied) {
            $pendingCount++;
        }
        $items[] = [
            'version' => $m['version'],
            'filename' => $m['filename'],
            'applied' => $isApplied,
            'appliedAt' => $isApplied ? $appliedMap[$m['version']] : null,
        ];
    }

    return [
        'total' => count($items),
        'applied' => count($items) - $pendingCount,
        'pending' => $pendingCount,
        'migrations' => $items,
    ];
}

/**
 * Executa todas as migrações pendentes em ordem.
 *
 * @return array<string, mixed>
 */
function migrations_run_pending(PDO $pdo, ?string $baseDir = null): array
{
    $root = $baseDir ?: dirname(__DIR__);
    $migrationsDir = $root . DIRECTORY_SEPARATOR . 'database' . DIRECTORY_SEPARATOR . 'migrations';

    migrations_ensure_table($pdo);

    $all = migrations_discover_files($migrationsDir);
    $appliedMap = migrations_get_applied($pdo);
    $executed = [];

    $stmtInsert = $pdo->prepare(
        'INSERT INTO schema_migrations (version, description) VALUES (:version, :description)'
    );

    foreach ($all as $m) {
        if (isset($appliedMap[$m['version']])) {
            continue;
        }

        $detail = '';
        if ($m['type'] === 'sql') {
            $sql = file_get_contents($m['path']);
            if ($sql === false) {
                throw new RuntimeException('Falha ao ler migração SQL: ' . $m['filename']);
            }
            $statements = migrations_split_sql($sql);
            foreach ($statements as $statement) {
                $pdo->exec($statement);
            }
            $detail = sprintf('%d instruções SQL executadas.', count($statements));
        } elseif ($m['type'] === 'php') {
            $runner = require $m['path'];
            if (!is_callable($runner)) {
                throw new RuntimeException('Migração PHP deve retornar uma função callable: ' . $m['filename']);
            }
            $res = $runner($pdo, $root);
            $detail = is_string($res) ? $res : 'Migração PHP executada.';
        }

        $stmtInsert->execute([
            ':version' => $m['version'],
            ':description' => $m['description'],
        ]);

        $executed[] = [
            'version' => $m['version'],
            'filename' => $m['filename'],
            'detail' => $detail,
        ];
    }

    return [
        'sucesso' => true,
        'executedCount' => count($executed),
        'executed' => $executed,
        'status' => migrations_get_status($pdo, $root),
    ];
}

// ============================================================================
// EXECUÇÃO VIA CLI (apenas quando rodado diretamente: php database/migrate.php)
// ============================================================================
if (PHP_SAPI === 'cli' && isset($_SERVER['SCRIPT_FILENAME']) && realpath($_SERVER['SCRIPT_FILENAME']) === realpath(__FILE__)) {
    $statusOnly = in_array('--status', $argv ?? [], true);

    try {
        $pdo = db_connect();
        if ($statusOnly) {
            $status = migrations_get_status($pdo, $CNV_BASE_DIR);
            fwrite(STDOUT, "=== Status das Migrações MySQL ===\n");
            foreach ($status['migrations'] as $item) {
                $mark = $item['applied'] ? '[APLICADA]' : '[PENDENTE]';
                $when = $item['appliedAt'] ? ' em ' . $item['appliedAt'] : '';
                fwrite(STDOUT, sprintf(" %s %s%s\n", $mark, $item['filename'], $when));
            }
            fwrite(STDOUT, sprintf("\nTotal: %d | Aplicadas: %d | Pendentes: %d\n", $status['total'], $status['applied'], $status['pending']));
            exit(0);
        }

        fwrite(STDOUT, "Executando migrações pendentes no MySQL...\n");
        $result = migrations_run_pending($pdo, $CNV_BASE_DIR);
        if ($result['executedCount'] === 0) {
            fwrite(STDOUT, "Nenhuma migração pendente. Banco já está atualizado.\n");
        } else {
            foreach ($result['executed'] as $item) {
                fwrite(STDOUT, sprintf(" [OK] %s — %s\n", $item['filename'], $item['detail']));
            }
            fwrite(STDOUT, sprintf("\nConcluído! %d migração(ões) aplicada(s).\n", $result['executedCount']));
        }
        exit(0);
    } catch (Throwable $e) {
        fwrite(STDERR, "[ERRO] " . $e->getMessage() . "\n");
        exit(1);
    }
}
