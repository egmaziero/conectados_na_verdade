<?php
/**
 * Migration 002: Carga inicial dos dados do site a partir de database/seed_initial_data.sql.
 *
 * Idempotente: só importa se a tabela `site_configuracao` ainda estiver vazia.
 * Se você já populou o banco manualmente (ex.: via phpMyAdmin), esta migração
 * apenas se registra como concluída sem sobrescrever nenhum registro.
 */

declare(strict_types=1);

return function (PDO $pdo, string $baseDir): string {
    $count = (int)$pdo->query('SELECT COUNT(*) FROM site_configuracao')->fetchColumn();
    if ($count > 0) {
        return 'Tabelas já possuem dados; carga inicial ignorada sem sobrescrever.';
    }

    $seedPath = $baseDir . DIRECTORY_SEPARATOR . 'database' . DIRECTORY_SEPARATOR . 'seed_initial_data.sql';
    if (!is_file($seedPath)) {
        throw new RuntimeException('Arquivo database/seed_initial_data.sql não encontrado.');
    }

    $sql = file_get_contents($seedPath);
    if ($sql === false) {
        throw new RuntimeException('Não foi possível ler database/seed_initial_data.sql.');
    }

    $statements = migrations_split_sql($sql);
    $executed = 0;

    foreach ($statements as $statement) {
        $upper = strtoupper(ltrim($statement));
        // Evita conflito com o controle de transação/schema_migrations gerenciado por migrate.php
        if (
            strpos($upper, 'START TRANSACTION') === 0 ||
            strpos($upper, 'COMMIT') === 0 ||
            strpos($upper, 'INSERT IGNORE INTO `SCHEMA_MIGRATIONS`') === 0
        ) {
            continue;
        }
        $pdo->exec($statement);
        $executed++;
    }

    return sprintf('Carga inicial aplicada via seed_initial_data.sql (%d instruções SQL).', $executed);
};
