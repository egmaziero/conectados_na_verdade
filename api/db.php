<?php
/**
 * Camada de acesso ao banco de dados MySQL (PDO) do site Conectados na Verdade.
 *
 * Responsável por:
 * - Conexão segura via PDO (prepared statements nativos, utf8mb4, timezone -03:00)
 * - Leitura do estado atual diretamente das tabelas relacionais
 * - Salvamento transacional (atomicamente atualiza todas as tabelas relacionais + grava snapshot em site_versoes)
 * - Listagem, download e restauração de versões do histórico (site_versoes)
 * - Autenticação e troca/redefinição de senha administrativa na tabela admin_auth
 *
 * Compatível com PHP 7.4+ sem dependências externas.
 */

declare(strict_types=1);

/**
 * Carrega as credenciais do MySQL a partir de api/db-config.php ou variáveis de ambiente.
 *
 * @return array<string, mixed>
 */
function db_load_config(): array
{
    $configFile = __DIR__ . DIRECTORY_SEPARATOR . 'db-config.php';
    if (is_file($configFile)) {
        $cfg = require $configFile;
        if (!is_array($cfg)) {
            throw new RuntimeException('O arquivo api/db-config.php deve retornar um array de configuração.');
        }
        return [
            'host' => isset($cfg['host']) ? (string)$cfg['host'] : '127.0.0.1',
            'port' => isset($cfg['port']) ? (int)$cfg['port'] : 3306,
            'database' => isset($cfg['database']) ? (string)$cfg['database'] : '',
            'username' => isset($cfg['username']) ? (string)$cfg['username'] : '',
            'password' => isset($cfg['password']) ? (string)$cfg['password'] : '',
            'charset' => isset($cfg['charset']) && $cfg['charset'] !== '' ? (string)$cfg['charset'] : 'utf8mb4',
            'unix_socket' => isset($cfg['unix_socket']) && is_string($cfg['unix_socket']) && $cfg['unix_socket'] !== '' ? $cfg['unix_socket'] : null,
            'ssl_ca' => isset($cfg['ssl_ca']) && is_string($cfg['ssl_ca']) ? $cfg['ssl_ca'] : null,
        ];
    }

    $envHost = getenv('CNV_DB_HOST');
    $envDb = getenv('CNV_DB_NAME');
    $envUser = getenv('CNV_DB_USER');
    if ($envHost !== false && $envDb !== false && $envUser !== false) {
        $envPort = getenv('CNV_DB_PORT');
        $envPass = getenv('CNV_DB_PASS');
        $envCharset = getenv('CNV_DB_CHARSET');
        $envSocket = getenv('CNV_DB_SOCKET');
        $envSslCa = getenv('CNV_DB_SSL_CA');
        return [
            'host' => (string)$envHost,
            'port' => ($envPort !== false && $envPort !== '') ? (int)$envPort : 3306,
            'database' => (string)$envDb,
            'username' => (string)$envUser,
            'password' => $envPass !== false ? (string)$envPass : '',
            'charset' => ($envCharset !== false && $envCharset !== '') ? (string)$envCharset : 'utf8mb4',
            'unix_socket' => ($envSocket !== false && $envSocket !== '') ? (string)$envSocket : null,
            'ssl_ca' => ($envSslCa !== false && $envSslCa !== '') ? (string)$envSslCa : null,
        ];
    }

    throw new RuntimeException(
        'Configuração do MySQL não encontrada. Crie api/db-config.php no servidor a partir de api/db-config.example.php.'
    );
}

/**
 * Retorna instância singleton de PDO conectada ao MySQL.
 */
function db_connect(): PDO
{
    static $pdo = null;
    if ($pdo instanceof PDO) {
        return $pdo;
    }

    if (!extension_loaded('pdo_mysql')) {
        throw new RuntimeException('Extensão PHP pdo_mysql não está habilitada neste servidor.');
    }

    $cfg = db_load_config();
    if ($cfg['database'] === '' || $cfg['username'] === '') {
        throw new RuntimeException('Credenciais do MySQL incompletas em api/db-config.php (verifique database e username).');
    }

    $options = [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
    ];

    if (!empty($cfg['ssl_ca']) && defined('PDO::MYSQL_ATTR_SSL_CA')) {
        $options[PDO::MYSQL_ATTR_SSL_CA] = $cfg['ssl_ca'];
    }

    // Monta lista ordenada de DSNs candidatos (resolve diferenças de UNIX socket em servidores Nginx + MariaDB)
    $dsnList = [];
    if (!empty($cfg['unix_socket'])) {
        $dsnList[] = sprintf(
            'mysql:unix_socket=%s;dbname=%s;charset=%s',
            $cfg['unix_socket'],
            $cfg['database'],
            $cfg['charset']
        );
    } else {
        $dsnList[] = sprintf(
            'mysql:host=%s;port=%d;dbname=%s;charset=%s',
            $cfg['host'],
            $cfg['port'],
            $cfg['database'],
            $cfg['charset']
        );

        if (strtolower($cfg['host']) === 'localhost') {
            $commonSockets = [
                '/tmp/mysql.sock',
                '/run/mysqld/mysqld.sock',
                '/var/run/mysqld/mysqld.sock',
                '/var/lib/mysql/mysql.sock',
            ];
            foreach ($commonSockets as $sock) {
                if (@file_exists($sock)) {
                    $dsnList[] = sprintf(
                        'mysql:unix_socket=%s;dbname=%s;charset=%s',
                        $sock,
                        $cfg['database'],
                        $cfg['charset']
                    );
                }
            }
            $dsnList[] = sprintf(
                'mysql:host=127.0.0.1;port=%d;dbname=%s;charset=%s',
                $cfg['port'],
                $cfg['database'],
                $cfg['charset']
            );
        }
    }

    $lastException = null;
    foreach ($dsnList as $dsn) {
        try {
            $pdo = new PDO($dsn, $cfg['username'], $cfg['password'], $options);
            $pdo->exec("SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci");
            $pdo->exec("SET time_zone = '-03:00'");
            return $pdo;
        } catch (PDOException $e) {
            $lastException = $e;
            // Se o erro for de autenticação (1045) ou banco inexistente (1049), não adianta tentar outro socket
            $msg = $e->getMessage();
            if (strpos($msg, '[1045]') !== false || strpos($msg, '[1049]') !== false) {
                break;
            }
        }
    }

    $detail = $lastException ? $lastException->getMessage() : 'erro desconhecido';
    throw new RuntimeException('Não foi possível conectar ao MySQL: ' . $detail);
}

/**
 * Verifica se uma tabela existe no banco atual.
 */
function db_table_exists(PDO $pdo, string $tableName): bool
{
    $stmt = $pdo->prepare(
        'SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = :tbl'
    );
    $stmt->execute([':tbl' => $tableName]);
    return ((int)$stmt->fetchColumn()) > 0;
}

/**
 * Verifica se uma coluna existe em uma tabela do banco atual.
 */
function db_column_exists(PDO $pdo, string $tableName, string $columnName): bool
{
    $stmt = $pdo->prepare(
        'SELECT COUNT(*) FROM information_schema.columns
         WHERE table_schema = DATABASE() AND table_name = :tbl AND column_name = :col'
    );
    $stmt->execute([':tbl' => $tableName, ':col' => $columnName]);
    return ((int)$stmt->fetchColumn()) > 0;
}

/**
 * Garante que as colunas de "Informações adicionais" existam na tabela turmas.
 * Deve ser chamada fora de transação (ALTER TABLE faz commit implícito no MySQL).
 *
 * @return array<string, bool>
 */
function db_ensure_turmas_info_columns(PDO $pdo): array
{
    static $cached = null;
    if (is_array($cached) && $cached['info_adicional_2_url'] && $cached['info_adicional_2_titulo'] && $cached['info_adicional_texto']) {
        return $cached;
    }

    $defs = [
        'info_adicional_2_url' => 'ALTER TABLE `turmas` ADD COLUMN `info_adicional_2_url` VARCHAR(500) DEFAULT NULL AFTER `audio_extra_titulo`',
        'info_adicional_2_titulo' => 'ALTER TABLE `turmas` ADD COLUMN `info_adicional_2_titulo` VARCHAR(255) DEFAULT NULL AFTER `info_adicional_2_url`',
        'info_adicional_texto' => 'ALTER TABLE `turmas` ADD COLUMN `info_adicional_texto` TEXT DEFAULT NULL AFTER `info_adicional_2_titulo`',
    ];

    $status = [];
    foreach ($defs as $col => $sql) {
        $exists = db_column_exists($pdo, 'turmas', $col);
        if (!$exists && !$pdo->inTransaction()) {
            try {
                $pdo->exec($sql);
                $exists = true;
            } catch (Throwable $e) {
                // Pode já existir por corrida ou usuário sem permissão ALTER; verifica novamente
                $exists = db_column_exists($pdo, 'turmas', $col);
            }
        }
        $status[$col] = $exists;
    }

    $cached = $status;
    return $status;
}

/**
 * Garante que a coluna `series_json` exista na tabela turmas.
 * Deve ser chamada fora de transação (ALTER TABLE faz commit implícito no MySQL).
 */
function db_ensure_turmas_series_column(PDO $pdo): bool
{
    static $cached = null;
    if ($cached === true) {
        return true;
    }

    $exists = db_column_exists($pdo, 'turmas', 'series_json');
    if (!$exists && !$pdo->inTransaction()) {
        try {
            $pdo->exec('ALTER TABLE `turmas` ADD COLUMN `series_json` VARCHAR(255) DEFAULT NULL AFTER `dias_json`');
            $exists = true;
        } catch (Throwable $e) {
            $exists = db_column_exists($pdo, 'turmas', 'series_json');
        }
    }

    $cached = $exists;
    return $exists;
}

/**
 * Garante que a coluna `preco_parcelado_centavos` exista na tabela materiais.
 * Deve ser chamada fora de transação (ALTER TABLE faz commit implícito no MySQL).
 */
function db_ensure_materiais_preco_parcelado_column(PDO $pdo): bool
{
    static $cached = null;
    if ($cached === true) {
        return true;
    }

    $exists = db_column_exists($pdo, 'materiais', 'preco_parcelado_centavos');
    if (!$exists && !$pdo->inTransaction()) {
        try {
            $pdo->exec('ALTER TABLE `materiais` ADD COLUMN `preco_parcelado_centavos` INT UNSIGNED DEFAULT NULL AFTER `preco_centavos`');
            $exists = true;
        } catch (Throwable $e) {
            $exists = db_column_exists($pdo, 'materiais', 'preco_parcelado_centavos');
        }
    }

    $cached = $exists;
    return $exists;
}

/**
 * Codifica valor para JSON UTF-8 preservando caracteres e barras.
 *
 * @param mixed $value
 */
function db_json_encode($value, bool $pretty = false): string
{
    $flags = JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES;
    if ($pretty) {
        $flags |= JSON_PRETTY_PRINT;
    }
    $encoded = json_encode($value, $flags);
    if ($encoded === false) {
        throw new RuntimeException('Erro ao serializar JSON: ' . json_last_error_msg());
    }
    return $encoded;
}

/**
 * Decodifica JSON para array associativo ou retorna valor padrão.
 *
 * @param mixed $default
 * @return mixed
 */
function db_json_decode(?string $raw, $default = null)
{
    if ($raw === null || $raw === '') {
        return $default;
    }
    $decoded = json_decode($raw, true);
    return (json_last_error() === JSON_ERROR_NONE) ? $decoded : $default;
}

/**
 * Verifica senha administrativa consultando a tabela admin_auth (com fallback seguro ao hash inicial).
 */
function db_verify_admin_password(PDO $pdo, string $typedPassword, string $defaultSha256): bool
{
    try {
        if (db_table_exists($pdo, 'admin_auth')) {
            $stmt = $pdo->query('SELECT password_hash FROM admin_auth WHERE id = 1 LIMIT 1');
            $row = $stmt ? $stmt->fetch() : false;
            if (is_array($row) && !empty($row['password_hash'])) {
                return password_verify($typedPassword, (string)$row['password_hash']);
            }
        }
    } catch (Throwable $e) {
        // Fallback para o hash inicial caso as migrations ainda não tenham sido executadas
    }

    return hash_equals($defaultSha256, hash('sha256', $typedPassword));
}

/**
 * Informa se existe senha personalizada gravada na tabela admin_auth.
 */
function db_has_custom_password(PDO $pdo): bool
{
    try {
        if (!db_table_exists($pdo, 'admin_auth')) {
            return false;
        }
        $stmt = $pdo->query('SELECT 1 FROM admin_auth WHERE id = 1 LIMIT 1');
        return (bool)($stmt && $stmt->fetchColumn());
    } catch (Throwable $e) {
        return false;
    }
}

/**
 * Salva nova senha administrativa com password_hash() na tabela admin_auth.
 */
function db_save_admin_password(PDO $pdo, string $newPassword): void
{
    $hash = password_hash($newPassword, PASSWORD_DEFAULT);
    if ($hash === false) {
        throw new RuntimeException('Falha ao gerar hash seguro da senha.');
    }
    $stmt = $pdo->prepare(
        'INSERT INTO admin_auth (id, password_hash) VALUES (1, :hash)
         ON DUPLICATE KEY UPDATE password_hash = VALUES(password_hash), updated_at = CURRENT_TIMESTAMP'
    );
    $stmt->execute([':hash' => $hash]);
}

/**
 * Remove a senha personalizada (volta ao padrão inicial).
 */
function db_reset_admin_password(PDO $pdo): void
{
    if (db_table_exists($pdo, 'admin_auth')) {
        $pdo->exec('DELETE FROM admin_auth WHERE id = 1');
    }
}

/**
 * Retorna metadados da versão ativa em site_versoes (se existir).
 *
 * @return array<string, mixed>|null
 */
function db_get_current_version_meta(PDO $pdo): ?array
{
    if (!db_table_exists($pdo, 'site_versoes')) {
        return null;
    }

    $stmt = $pdo->query(
        'SELECT version, filename, size_bytes, turmas_count, professores_count, note, is_current, created_at
         FROM site_versoes
         ORDER BY is_current DESC, version DESC
         LIMIT 1'
    );
    $row = $stmt ? $stmt->fetch() : false;
    if (!is_array($row)) {
        return null;
    }

    $ts = strtotime((string)$row['created_at']) ?: time();
    return [
        'version' => (int)$row['version'],
        'filename' => (string)$row['filename'],
        'file' => (string)$row['filename'],
        'updatedAt' => date('c', $ts),
        'size' => (int)$row['size_bytes'],
        'turmas' => (int)$row['turmas_count'],
        'professores' => (int)$row['professores_count'],
        'note' => (string)$row['note'],
    ];
}

/**
 * Lista todas as versões salvas em site_versoes (mais recente primeiro).
 *
 * @return array<int, array<string, mixed>>
 */
function db_list_versions(PDO $pdo): array
{
    if (!db_table_exists($pdo, 'site_versoes')) {
        return [];
    }

    $stmt = $pdo->query(
        'SELECT version, filename, size_bytes, turmas_count, professores_count, note, is_current, created_at
         FROM site_versoes
         ORDER BY version DESC'
    );
    $rows = $stmt ? $stmt->fetchAll() : [];
    $list = [];

    foreach ($rows as $row) {
        $ts = strtotime((string)$row['created_at']) ?: time();
        $list[] = [
            'version' => (int)$row['version'],
            'filename' => (string)$row['filename'],
            'file' => (string)$row['filename'],
            'createdAt' => date('c', $ts),
            'criadoEm' => date('d/m/Y H:i:s', $ts),
            'size' => (int)$row['size_bytes'],
            'turmas' => (int)$row['turmas_count'],
            'professores' => (int)$row['professores_count'],
            'note' => (string)$row['note'],
            'isCurrent' => ((int)$row['is_current']) === 1,
        ];
    }

    if (!empty($list)) {
        $hasCurrent = false;
        foreach ($list as $item) {
            if ($item['isCurrent']) {
                $hasCurrent = true;
                break;
            }
        }
        if (!$hasCurrent) {
            $list[0]['isCurrent'] = true;
        }
    }

    return $list;
}

/**
 * Busca uma versão específica em site_versoes pelo nome de arquivo ou número da versão.
 *
 * @return array<string, mixed>|null
 */
function db_get_version(PDO $pdo, string $filename = '', int $version = 0): ?array
{
    if (!db_table_exists($pdo, 'site_versoes')) {
        return null;
    }

    if ($version > 0) {
        $stmt = $pdo->prepare('SELECT * FROM site_versoes WHERE version = :v LIMIT 1');
        $stmt->execute([':v' => $version]);
    } elseif ($filename !== '') {
        $stmt = $pdo->prepare('SELECT * FROM site_versoes WHERE filename = :f LIMIT 1');
        $stmt->execute([':f' => $filename]);
    } else {
        return null;
    }

    $row = $stmt->fetch();
    return is_array($row) ? $row : null;
}

/**
 * Monta e retorna a estrutura completa dos dados do site diretamente a partir das tabelas relacionais do MySQL.
 *
 * @return array<string, mixed>
 */
function db_load_site_data(PDO $pdo): array
{
    if (!db_table_exists($pdo, 'site_configuracao') || !db_table_exists($pdo, 'professores') || !db_table_exists($pdo, 'turmas')) {
        throw new RuntimeException(
            'As tabelas do banco ainda não foram criadas. Execute as migrações (php database/migrate.php ou pelo painel admin).'
        );
    }

    // 1. Configurações gerais + cabeçalho do plano de valores
    $cfgRow = $pdo->query('SELECT * FROM site_configuracao WHERE id = 1 LIMIT 1')->fetch();
    if (!is_array($cfgRow)) {
        throw new RuntimeException(
            'Banco de dados conectado, mas ainda sem dados iniciais. Execute a migração inicial (002_seed_initial_data).'
        );
    }

    $data = [
        'schemaVersion' => (int)$cfgRow['schema_version'],
        'atualizadoEm' => (string)$cfgRow['atualizado_em'],
        'configuracao' => [
            'moeda' => (string)$cfgRow['moeda'],
            'idioma' => (string)$cfgRow['idioma'],
            'anoLetivo' => (int)$cfgRow['ano_letivo'],
            'pagamento' => [
                'pix' => [
                    'chave' => $cfgRow['pix_chave'] !== null ? (string)$cfgRow['pix_chave'] : '',
                    'qrCodeUrl' => $cfgRow['pix_qr_code_url'] !== null ? (string)$cfgRow['pix_qr_code_url'] : null,
                    'prazoConfirmacaoHoras' => (int)$cfgRow['pix_prazo_confirmacao_horas'],
                ],
            ],
        ],
    ];

    // 2. Professores
    $professores = [];
    $stmt = $pdo->query('SELECT * FROM professores ORDER BY ordem ASC, id ASC');
    foreach ($stmt->fetchAll() as $row) {
        $prof = [
            'id' => (string)$row['id'],
            'nome' => (string)$row['nome'],
            'tratamento' => (string)$row['tratamento'],
            'fotoUrl' => $row['foto_url'] !== null ? (string)$row['foto_url'] : null,
            'rota' => $row['rota'] !== null ? (string)$row['rota'] : null,
        ];
        if ($row['instagram'] !== null && $row['instagram'] !== '') {
            $prof['instagram'] = (string)$row['instagram'];
        }
        if ($row['versiculo'] !== null && $row['versiculo'] !== '') {
            $prof['versiculo'] = (string)$row['versiculo'];
        }
        if ($row['audio_url'] !== null && $row['audio_url'] !== '') {
            $prof['audio'] = [
                'url' => (string)$row['audio_url'],
                'descricao' => $row['audio_descricao'] !== null ? (string)$row['audio_descricao'] : '',
            ];
        }
        $bio = db_json_decode($row['biografia_json'], []);
        $prof['biografia'] = is_array($bio) ? array_values($bio) : [];

        $apresMat = db_json_decode($row['apresentacoes_por_materia_json'], null);
        if (is_array($apresMat) && !empty($apresMat)) {
            $prof['apresentacoesPorMateria'] = $apresMat;
        }
        $prof['ativo'] = ((int)$row['ativo']) === 1;
        $professores[] = $prof;
    }
    $data['professores'] = $professores;

    // 3. Depoimentos
    $depoimentos = [];
    $stmt = $pdo->query('SELECT * FROM depoimentos ORDER BY ordem ASC, id ASC');
    foreach ($stmt->fetchAll() as $row) {
        $dep = [];
        if ($row['professor_id'] !== null && $row['professor_id'] !== '') {
            $dep['professorId'] = (string)$row['professor_id'];
        }
        if ($row['materia'] !== null && $row['materia'] !== '') {
            $dep['materia'] = (string)$row['materia'];
        }
        $dep['tipo'] = (string)$row['tipo'];
        $dep['autor'] = (string)$row['autor'];
        if ($row['autor_desc'] !== null && $row['autor_desc'] !== '') {
            $dep['autorDesc'] = (string)$row['autor_desc'];
        }
        if ($row['estado'] !== null) {
            $dep['estado'] = (string)$row['estado'];
        }
        if ($row['audio_url'] !== null && $row['audio_url'] !== '') {
            $dep['audioUrl'] = (string)$row['audio_url'];
        }
        if ($row['audio_tipo'] !== null && $row['audio_tipo'] !== '') {
            $dep['audioTipo'] = (string)$row['audio_tipo'];
        }
        if ($row['texto'] !== null && $row['texto'] !== '') {
            $dep['texto'] = (string)$row['texto'];
        }
        $depoimentos[] = $dep;
    }
    $data['depoimentos'] = $depoimentos;

    // 4. Matérias
    $materias = [];
    $stmt = $pdo->query('SELECT * FROM materias ORDER BY ordem ASC, id ASC');
    foreach ($stmt->fetchAll() as $row) {
        $mat = [
            'id' => (string)$row['id'],
            'nome' => (string)$row['nome'],
        ];
        if ($row['carga_semanal_minutos'] !== null) {
            $mat['cargaSemanalMinutos'] = (int)$row['carga_semanal_minutos'];
        }
        if ($row['preco_centavos'] !== null) {
            $mat['precoCentavos'] = (int)$row['preco_centavos'];
        }
        if ($row['rotulo_preco'] !== null && $row['rotulo_preco'] !== '') {
            $mat['rotuloPreco'] = (string)$row['rotulo_preco'];
        }
        if ($row['rota'] !== null && $row['rota'] !== '') {
            $mat['rota'] = (string)$row['rota'];
        }
        $ofertaIds = db_json_decode($row['oferta_ids_json'], []);
        $mat['ofertaIds'] = is_array($ofertaIds) ? array_values($ofertaIds) : [];
        $materias[] = $mat;
    }
    $data['materias'] = $materias;

    // 5. Ofertas
    $ofertas = [];
    $stmt = $pdo->query('SELECT * FROM ofertas ORDER BY ordem ASC, id ASC');
    foreach ($stmt->fetchAll() as $row) {
        $ofe = [
            'id' => (string)$row['id'],
            'nome' => (string)$row['nome'],
            'materiaId' => $row['materia_id'] !== null ? (string)$row['materia_id'] : '',
            'rota' => $row['rota'] !== null ? (string)$row['rota'] : '',
            'ativo' => ((int)$row['ativo']) === 1,
        ];
        $ofertas[] = $ofe;
    }
    $data['ofertas'] = $ofertas;

    // 6. Turmas
    $turmas = [];
    $stmt = $pdo->query('SELECT * FROM turmas ORDER BY posicao ASC, ordem ASC, id ASC');
    foreach ($stmt->fetchAll() as $row) {
        $publico = [];
        if ($row['publico_nivel'] !== null && $row['publico_nivel'] !== '') {
            $publico['nivel'] = (string)$row['publico_nivel'];
        }
        if ($row['publico_idade_min'] !== null) {
            $publico['idadeMin'] = (int)$row['publico_idade_min'];
        }
        if ($row['publico_idade_max'] !== null) {
            $publico['idadeMax'] = (int)$row['publico_idade_max'];
        }
        if ($row['publico_rotulo'] !== null && $row['publico_rotulo'] !== '') {
            $publico['rotulo'] = (string)$row['publico_rotulo'];
        }

        $dias = db_json_decode($row['dias_json'], []);
        $diasInts = [];
        if (is_array($dias)) {
            foreach ($dias as $dVal) {
                $diasInts[] = (int)$dVal;
            }
        }

        $seriesIds = [];
        if (array_key_exists('series_json', $row) && $row['series_json'] !== null && $row['series_json'] !== '') {
            $decodedSeries = db_json_decode((string)$row['series_json'], []);
            if (is_array($decodedSeries)) {
                foreach ($decodedSeries as $sVal) {
                    $sTrim = trim((string)$sVal);
                    if ($sTrim !== '' && !in_array($sTrim, $seriesIds, true)) {
                        $seriesIds[] = $sTrim;
                    }
                }
            }
        }

        $turma = [
            'id' => (string)$row['id'],
            'ofertaId' => (string)$row['oferta_id'],
            'publico' => $publico,
            'horaInicio' => $row['hora_inicio'] !== null ? (string)$row['hora_inicio'] : '',
            'dias' => $diasInts,
            'series' => $seriesIds,
            'duracaoMinutos' => $row['duracao_minutos'] !== null ? (int)$row['duracao_minutos'] : 0,
            'professorId' => $row['professor_id'] !== null ? (string)$row['professor_id'] : '',
        ];

        if ($row['preco_centavos'] !== null) {
            $turma['precoCentavos'] = (int)$row['preco_centavos'];
        }

        $turma['ativo'] = ((int)$row['ativo']) === 1;
        $turma['ordem'] = (int)$row['ordem'];

        if ($row['audio_especifico_url'] !== null && $row['audio_especifico_url'] !== '') {
            $turma['audioEpecificoUrl'] = (string)$row['audio_especifico_url'];
        }
        if ($row['audio_especifico_titulo'] !== null && $row['audio_especifico_titulo'] !== '') {
            $turma['audioEpecificoTitulo'] = (string)$row['audio_especifico_titulo'];
        }
        if ($row['material_id'] !== null && $row['material_id'] !== '') {
            $turma['materialId'] = (string)$row['material_id'];
        }
        if ($row['material_url'] !== null && $row['material_url'] !== '') {
            $turma['materialUrl'] = (string)$row['material_url'];
        }
        if ($row['foto_especifica_url'] !== null && $row['foto_especifica_url'] !== '') {
            $turma['fotoEspecificaUrl'] = (string)$row['foto_especifica_url'];
        }
        $apresEsp = db_json_decode($row['apresentacao_especifica_json'], null);
        if (is_array($apresEsp) && !empty($apresEsp)) {
            $turma['apresentacaoEspecifica'] = array_values($apresEsp);
        }
        if ($row['versiculo_especifico'] !== null && $row['versiculo_especifico'] !== '') {
            $turma['versiculoEspecifico'] = (string)$row['versiculo_especifico'];
        }
        if ($row['audio_extra_url'] !== null && $row['audio_extra_url'] !== '') {
            $turma['audioExtraUrl'] = (string)$row['audio_extra_url'];
        }
        if ($row['audio_extra_titulo'] !== null && $row['audio_extra_titulo'] !== '') {
            $turma['audioExtraTitulo'] = (string)$row['audio_extra_titulo'];
        }
        if (array_key_exists('info_adicional_2_url', $row) && $row['info_adicional_2_url'] !== null && $row['info_adicional_2_url'] !== '') {
            $turma['infoAdicional2Url'] = (string)$row['info_adicional_2_url'];
        }
        if (array_key_exists('info_adicional_2_titulo', $row) && $row['info_adicional_2_titulo'] !== null && $row['info_adicional_2_titulo'] !== '') {
            $turma['infoAdicional2Titulo'] = (string)$row['info_adicional_2_titulo'];
        }
        if (array_key_exists('info_adicional_texto', $row) && $row['info_adicional_texto'] !== null && $row['info_adicional_texto'] !== '') {
            $turma['infoAdicionalTexto'] = (string)$row['info_adicional_texto'];
        }

        $turmas[] = $turma;
    }
    $data['turmas'] = $turmas;

    // 7. Séries
    $series = [];
    $stmt = $pdo->query('SELECT * FROM series ORDER BY ordem ASC, id ASC');
    foreach ($stmt->fetchAll() as $row) {
        $serie = [
            'id' => (string)$row['id'],
            'nome' => (string)$row['nome'],
        ];
        if ($row['idade_min'] !== null) {
            $serie['idadeMin'] = (int)$row['idade_min'];
        }
        if ($row['idade_max'] !== null) {
            $serie['idadeMax'] = (int)$row['idade_max'];
        }
        if ($row['observacao'] !== null && $row['observacao'] !== '') {
            $serie['observacao'] = (string)$row['observacao'];
        }
        if ($row['rota'] !== null && $row['rota'] !== '') {
            $serie['rota'] = (string)$row['rota'];
        }
        $encontros = db_json_decode($row['encontros_json'], []);
        $serie['encontros'] = is_array($encontros) ? array_values($encontros) : [];
        $series[] = $serie;
    }
    $data['series'] = $series;

    // 8. Materiais didáticos
    $materiais = [];
    $stmt = $pdo->query('SELECT * FROM materiais ORDER BY ordem ASC, id ASC');
    foreach ($stmt->fetchAll() as $row) {
        $mat = [
            'id' => (string)$row['id'],
            'nome' => (string)$row['nome'],
        ];
        if ($row['idade_min'] !== null) {
            $mat['idadeMin'] = (int)$row['idade_min'];
        }
        if ($row['idade_max'] !== null) {
            $mat['idadeMax'] = (int)$row['idade_max'];
        }
        $edicoes = db_json_decode($row['edicoes_json'], null);
        if (is_array($edicoes) && !empty($edicoes)) {
            $mat['edicoes'] = array_values($edicoes);
        }
        if ($row['preco_centavos'] !== null) {
            $mat['precoCentavos'] = (int)$row['preco_centavos'];
        }
        if (array_key_exists('preco_parcelado_centavos', $row) && $row['preco_parcelado_centavos'] !== null) {
            $mat['precoParceladoCentavos'] = (int)$row['preco_parcelado_centavos'];
        }
        if ($row['max_parcelas'] !== null) {
            $mat['maxParcelas'] = (int)$row['max_parcelas'];
        }
        $mat['frete'] = ((int)$row['frete']) === 1;
        $links = db_json_decode($row['links_json'], null);
        if (is_array($links) && !empty($links)) {
            $mat['links'] = $links;
        }
        $materiais[] = $mat;
    }
    $data['materiais'] = $materiais;

    // 9. Programas (tutoria, cursoPais, etc.)
    $programas = [];
    $stmt = $pdo->query('SELECT chave, dados_json FROM site_programas ORDER BY ordem ASC, chave ASC');
    foreach ($stmt->fetchAll() as $row) {
        $decoded = db_json_decode($row['dados_json'], null);
        if ($decoded !== null) {
            $programas[(string)$row['chave']] = $decoded;
        }
    }
    $data['programas'] = $programas;

    // 10. Plano de Valores
    $planoItens = [];
    $stmt = $pdo->query('SELECT materia, carga, com_alianca, sem_alianca FROM plano_valores_itens ORDER BY ordem ASC, id ASC');
    foreach ($stmt->fetchAll() as $row) {
        $planoItens[] = [
            'materia' => (string)$row['materia'],
            'carga' => (string)$row['carga'],
            'comAlianca' => (string)$row['com_alianca'],
            'semAlianca' => (string)$row['sem_alianca'],
        ];
    }

    $regras = db_json_decode($cfgRow['plano_promocao_regras_json'], []);
    $data['planoValores'] = [
        'titulo' => $cfgRow['plano_titulo'] !== null ? (string)$cfgRow['plano_titulo'] : '',
        'subtitulo' => $cfgRow['plano_subtitulo'] !== null ? (string)$cfgRow['plano_subtitulo'] : '',
        'itens' => $planoItens,
        'promocao' => [
            'titulo' => $cfgRow['plano_promocao_titulo'] !== null ? (string)$cfgRow['plano_promocao_titulo'] : '',
            'texto' => $cfgRow['plano_promocao_texto'] !== null ? (string)$cfgRow['plano_promocao_texto'] : '',
            'regras' => is_array($regras) ? array_values($regras) : [],
        ],
    ];

    // 11. Campos extras de topo preservados (se existirem)
    $extra = db_json_decode($cfgRow['extra_json'], null);
    if (is_array($extra)) {
        foreach ($extra as $k => $v) {
            if (!array_key_exists($k, $data)) {
                $data[$k] = $v;
            }
        }
    }

    return $data;
}

/**
 * Grava atomicamente toda a estrutura de dados nas tabelas relacionais
 * e registra um novo snapshot imutável na tabela site_versoes.
 *
 * @param array<string, mixed> $data
 * @return array<string, mixed>
 */
function db_save_site_data(PDO $pdo, array $data, string $note = '', bool $preserveDate = false): array
{
    if (!isset($data['professores']) || !is_array($data['professores'])) {
        throw new InvalidArgumentException('Estrutura inválida: campo "professores" ausente ou inválido.');
    }
    if (!isset($data['turmas']) || !is_array($data['turmas'])) {
        throw new InvalidArgumentException('Estrutura inválida: campo "turmas" ausente ou inválido.');
    }

    // Valida IDs únicos antes de abrir transação para evitar erro obscuro de chave duplicada
    $uniqueCollections = [
        'professores' => 'professores',
        'materias' => 'matérias',
        'ofertas' => 'ofertas',
        'materiais' => 'materiais',
        'turmas' => 'turmas',
        'series' => 'séries',
    ];
    foreach ($uniqueCollections as $key => $label) {
        if (!isset($data[$key]) || !is_array($data[$key])) {
            continue;
        }
        $seen = [];
        foreach ($data[$key] as $idx => $item) {
            if (!is_array($item)) {
                continue;
            }
            $id = isset($item['id']) ? trim((string)$item['id']) : '';
            if ($id === '') {
                throw new InvalidArgumentException("Item #{$idx} em {$label} está sem campo \"id\".");
            }
            if (isset($seen[$id])) {
                throw new InvalidArgumentException("ID duplicado em {$label}: \"{$id}\".");
            }
            $seen[$id] = true;
        }
    }

    $nowDate = ($preserveDate && !empty($data['atualizadoEm']) && preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)$data['atualizadoEm']))
        ? (string)$data['atualizadoEm']
        : date('Y-m-d');
    $nowSql = date('Y-m-d H:i:s');
    $nowIso = date('c');
    $timestamp = date('Ymd_His');

    $data['atualizadoEm'] = $nowDate;

    $knownTopKeys = [
        'schemaVersion',
        'atualizadoEm',
        'configuracao',
        'professores',
        'depoimentos',
        'materias',
        'ofertas',
        'turmas',
        'series',
        'materiais',
        'programas',
        'planoValores',
    ];
    $extraTop = [];
    foreach ($data as $k => $v) {
        if (!in_array($k, $knownTopKeys, true)) {
            $extraTop[$k] = $v;
        }
    }

    $config = isset($data['configuracao']) && is_array($data['configuracao']) ? $data['configuracao'] : [];
    $pix = (isset($config['pagamento']) && is_array($config['pagamento']) && isset($config['pagamento']['pix']) && is_array($config['pagamento']['pix']))
        ? $config['pagamento']['pix']
        : [];
    $plano = isset($data['planoValores']) && is_array($data['planoValores']) ? $data['planoValores'] : [];
    $promocao = isset($plano['promocao']) && is_array($plano['promocao']) ? $plano['promocao'] : [];

    // Garante colunas extras de turmas antes de abrir a transação (ALTER TABLE faz commit implícito)
    $turmasInfoCols = db_ensure_turmas_info_columns($pdo);
    $hasTurmasInfoCols = !empty($turmasInfoCols['info_adicional_2_url'])
        && !empty($turmasInfoCols['info_adicional_2_titulo'])
        && !empty($turmasInfoCols['info_adicional_texto']);
    $hasTurmasSeriesCol = db_ensure_turmas_series_column($pdo);
    $hasMateriaisPrecoParceladoCol = db_ensure_materiais_preco_parcelado_column($pdo);

    $startedTx = !$pdo->inTransaction();
    if ($startedTx) {
        $pdo->beginTransaction();
    }

    try {
        // 1. Configurações gerais
        $stmtCfg = $pdo->prepare(
            'INSERT INTO site_configuracao (
                id, schema_version, atualizado_em, moeda, idioma, ano_letivo,
                pix_chave, pix_qr_code_url, pix_prazo_confirmacao_horas,
                plano_titulo, plano_subtitulo, plano_promocao_titulo,
                plano_promocao_texto, plano_promocao_regras_json, extra_json
             ) VALUES (
                1, :schema_version, :atualizado_em, :moeda, :idioma, :ano_letivo,
                :pix_chave, :pix_qr_code_url, :pix_prazo,
                :plano_titulo, :plano_subtitulo, :promo_titulo,
                :promo_texto, :promo_regras, :extra_json
             )
             ON DUPLICATE KEY UPDATE
                schema_version = VALUES(schema_version),
                atualizado_em = VALUES(atualizado_em),
                moeda = VALUES(moeda),
                idioma = VALUES(idioma),
                ano_letivo = VALUES(ano_letivo),
                pix_chave = VALUES(pix_chave),
                pix_qr_code_url = VALUES(pix_qr_code_url),
                pix_prazo_confirmacao_horas = VALUES(pix_prazo_confirmacao_horas),
                plano_titulo = VALUES(plano_titulo),
                plano_subtitulo = VALUES(plano_subtitulo),
                plano_promocao_titulo = VALUES(plano_promocao_titulo),
                plano_promocao_texto = VALUES(plano_promocao_texto),
                plano_promocao_regras_json = VALUES(plano_promocao_regras_json),
                extra_json = VALUES(extra_json),
                updated_at = CURRENT_TIMESTAMP'
        );
        $stmtCfg->execute([
            ':schema_version' => isset($data['schemaVersion']) ? (int)$data['schemaVersion'] : 1,
            ':atualizado_em' => $nowDate,
            ':moeda' => isset($config['moeda']) && $config['moeda'] !== '' ? (string)$config['moeda'] : 'BRL',
            ':idioma' => isset($config['idioma']) && $config['idioma'] !== '' ? (string)$config['idioma'] : 'pt-BR',
            ':ano_letivo' => isset($config['anoLetivo']) ? (int)$config['anoLetivo'] : (int)date('Y'),
            ':pix_chave' => isset($pix['chave']) ? (string)$pix['chave'] : null,
            ':pix_qr_code_url' => (isset($pix['qrCodeUrl']) && $pix['qrCodeUrl'] !== '') ? (string)$pix['qrCodeUrl'] : null,
            ':pix_prazo' => isset($pix['prazoConfirmacaoHoras']) ? (int)$pix['prazoConfirmacaoHoras'] : 24,
            ':plano_titulo' => isset($plano['titulo']) ? (string)$plano['titulo'] : null,
            ':plano_subtitulo' => isset($plano['subtitulo']) ? (string)$plano['subtitulo'] : null,
            ':promo_titulo' => isset($promocao['titulo']) ? (string)$promocao['titulo'] : null,
            ':promo_texto' => isset($promocao['texto']) ? (string)$promocao['texto'] : null,
            ':promo_regras' => isset($promocao['regras']) && is_array($promocao['regras'])
                ? db_json_encode(array_values($promocao['regras']))
                : '[]',
            ':extra_json' => !empty($extraTop) ? db_json_encode($extraTop) : null,
        ]);

        // 2. Professores (usa DELETE dentro da transação — nunca TRUNCATE que dá commit implícito!)
        $pdo->exec('DELETE FROM professores');
        $stmtProf = $pdo->prepare(
            'INSERT INTO professores (
                id, nome, tratamento, foto_url, rota, instagram, versiculo,
                audio_url, audio_descricao, biografia_json, apresentacoes_por_materia_json,
                ativo, ordem
             ) VALUES (
                :id, :nome, :tratamento, :foto_url, :rota, :instagram, :versiculo,
                :audio_url, :audio_descricao, :biografia_json, :apres_json,
                :ativo, :ordem
             )'
        );
        foreach (array_values($data['professores']) as $idx => $p) {
            if (!is_array($p)) {
                continue;
            }
            $audio = isset($p['audio']) && is_array($p['audio']) ? $p['audio'] : [];
            $stmtProf->execute([
                ':id' => trim((string)$p['id']),
                ':nome' => isset($p['nome']) ? (string)$p['nome'] : '',
                ':tratamento' => isset($p['tratamento']) && $p['tratamento'] !== '' ? (string)$p['tratamento'] : 'Professor(a)',
                ':foto_url' => (isset($p['fotoUrl']) && $p['fotoUrl'] !== '') ? (string)$p['fotoUrl'] : null,
                ':rota' => (isset($p['rota']) && $p['rota'] !== '') ? (string)$p['rota'] : null,
                ':instagram' => (isset($p['instagram']) && $p['instagram'] !== '') ? (string)$p['instagram'] : null,
                ':versiculo' => (isset($p['versiculo']) && $p['versiculo'] !== '') ? (string)$p['versiculo'] : null,
                ':audio_url' => (isset($audio['url']) && $audio['url'] !== '') ? (string)$audio['url'] : null,
                ':audio_descricao' => (isset($audio['descricao']) && $audio['descricao'] !== '') ? (string)$audio['descricao'] : null,
                ':biografia_json' => isset($p['biografia']) && is_array($p['biografia'])
                    ? db_json_encode(array_values($p['biografia']))
                    : '[]',
                ':apres_json' => (isset($p['apresentacoesPorMateria']) && is_array($p['apresentacoesPorMateria']) && !empty($p['apresentacoesPorMateria']))
                    ? db_json_encode($p['apresentacoesPorMateria'])
                    : null,
                ':ativo' => (!isset($p['ativo']) || $p['ativo']) ? 1 : 0,
                ':ordem' => $idx,
            ]);
        }

        // 3. Matérias
        $pdo->exec('DELETE FROM materias');
        $materias = isset($data['materias']) && is_array($data['materias']) ? $data['materias'] : [];
        $stmtMat = $pdo->prepare(
            'INSERT INTO materias (
                id, nome, carga_semanal_minutos, preco_centavos, rotulo_preco, rota, oferta_ids_json, ordem
             ) VALUES (
                :id, :nome, :carga, :preco, :rotulo, :rota, :oferta_ids, :ordem
             )'
        );
        foreach (array_values($materias) as $idx => $m) {
            if (!is_array($m)) {
                continue;
            }
            $stmtMat->execute([
                ':id' => trim((string)$m['id']),
                ':nome' => isset($m['nome']) ? (string)$m['nome'] : '',
                ':carga' => isset($m['cargaSemanalMinutos']) && $m['cargaSemanalMinutos'] !== '' ? (int)$m['cargaSemanalMinutos'] : null,
                ':preco' => isset($m['precoCentavos']) && $m['precoCentavos'] !== '' ? (int)$m['precoCentavos'] : null,
                ':rotulo' => (isset($m['rotuloPreco']) && $m['rotuloPreco'] !== '') ? (string)$m['rotuloPreco'] : null,
                ':rota' => (isset($m['rota']) && $m['rota'] !== '') ? (string)$m['rota'] : null,
                ':oferta_ids' => isset($m['ofertaIds']) && is_array($m['ofertaIds'])
                    ? db_json_encode(array_values($m['ofertaIds']))
                    : '[]',
                ':ordem' => $idx,
            ]);
        }

        // 4. Ofertas
        $pdo->exec('DELETE FROM ofertas');
        $ofertas = isset($data['ofertas']) && is_array($data['ofertas']) ? $data['ofertas'] : [];
        $stmtOfe = $pdo->prepare(
            'INSERT INTO ofertas (id, nome, materia_id, rota, ativo, ordem)
             VALUES (:id, :nome, :materia_id, :rota, :ativo, :ordem)'
        );
        foreach (array_values($ofertas) as $idx => $o) {
            if (!is_array($o)) {
                continue;
            }
            $stmtOfe->execute([
                ':id' => trim((string)$o['id']),
                ':nome' => isset($o['nome']) ? (string)$o['nome'] : '',
                ':materia_id' => (isset($o['materiaId']) && $o['materiaId'] !== '') ? (string)$o['materiaId'] : null,
                ':rota' => (isset($o['rota']) && $o['rota'] !== '') ? (string)$o['rota'] : null,
                ':ativo' => (!isset($o['ativo']) || $o['ativo']) ? 1 : 0,
                ':ordem' => $idx,
            ]);
        }

        // 5. Materiais
        $pdo->exec('DELETE FROM materiais');
        $materiais = isset($data['materiais']) && is_array($data['materiais']) ? $data['materiais'] : [];
        $materialCols = ['id', 'nome', 'idade_min', 'idade_max', 'preco_centavos'];
        $materialPlaceholders = [':id', ':nome', ':idade_min', ':idade_max', ':preco'];
        if ($hasMateriaisPrecoParceladoCol) {
            $materialCols[] = 'preco_parcelado_centavos';
            $materialPlaceholders[] = ':preco_parcelado';
        }
        $materialCols = array_merge($materialCols, ['max_parcelas', 'frete', 'edicoes_json', 'links_json', 'ordem']);
        $materialPlaceholders = array_merge($materialPlaceholders, [':max_parcelas', ':frete', ':edicoes', ':links', ':ordem']);

        $stmtMaterial = $pdo->prepare(
            'INSERT INTO materiais (' . implode(', ', $materialCols) . ') VALUES (' . implode(', ', $materialPlaceholders) . ')'
        );
        foreach (array_values($materiais) as $idx => $mat) {
            if (!is_array($mat)) {
                continue;
            }
            $matParams = [
                ':id' => trim((string)$mat['id']),
                ':nome' => isset($mat['nome']) ? (string)$mat['nome'] : '',
                ':idade_min' => isset($mat['idadeMin']) && $mat['idadeMin'] !== '' ? (int)$mat['idadeMin'] : null,
                ':idade_max' => isset($mat['idadeMax']) && $mat['idadeMax'] !== '' ? (int)$mat['idadeMax'] : null,
                ':preco' => isset($mat['precoCentavos']) && $mat['precoCentavos'] !== '' ? (int)$mat['precoCentavos'] : null,
                ':max_parcelas' => isset($mat['maxParcelas']) && $mat['maxParcelas'] !== '' ? (int)$mat['maxParcelas'] : null,
                ':frete' => (!isset($mat['frete']) || $mat['frete']) ? 1 : 0,
                ':edicoes' => (isset($mat['edicoes']) && is_array($mat['edicoes']) && !empty($mat['edicoes']))
                    ? db_json_encode(array_values($mat['edicoes']))
                    : null,
                ':links' => (isset($mat['links']) && is_array($mat['links']) && !empty($mat['links']))
                    ? db_json_encode($mat['links'])
                    : null,
                ':ordem' => $idx,
            ];
            if ($hasMateriaisPrecoParceladoCol) {
                $matParams[':preco_parcelado'] = isset($mat['precoParceladoCentavos']) && $mat['precoParceladoCentavos'] !== ''
                    ? (int)$mat['precoParceladoCentavos']
                    : null;
            }
            $stmtMaterial->execute($matParams);
        }

        // 6. Turmas
        $pdo->exec('DELETE FROM turmas');
        $turmaCols = [
            'id', 'oferta_id', 'professor_id', 'material_id',
            'publico_nivel', 'publico_idade_min', 'publico_idade_max', 'publico_rotulo',
            'hora_inicio', 'dias_json',
        ];
        $turmaPlaceholders = [
            ':id', ':oferta_id', ':professor_id', ':material_id',
            ':pub_nivel', ':pub_min', ':pub_max', ':pub_rotulo',
            ':hora_inicio', ':dias_json',
        ];
        if ($hasTurmasSeriesCol) {
            $turmaCols[] = 'series_json';
            $turmaPlaceholders[] = ':series_json';
        }
        $turmaCols = array_merge($turmaCols, [
            'duracao_minutos', 'preco_centavos', 'ativo', 'ordem',
            'audio_especifico_url', 'audio_especifico_titulo', 'audio_extra_url', 'audio_extra_titulo',
        ]);
        $turmaPlaceholders = array_merge($turmaPlaceholders, [
            ':duracao', ':preco', ':ativo', ':ordem',
            ':audio_url', ':audio_titulo', ':audio_extra_url', ':audio_extra_titulo',
        ]);
        if ($hasTurmasInfoCols) {
            $turmaCols = array_merge($turmaCols, [
                'info_adicional_2_url', 'info_adicional_2_titulo', 'info_adicional_texto',
            ]);
            $turmaPlaceholders = array_merge($turmaPlaceholders, [
                ':info_adicional_2_url', ':info_adicional_2_titulo', ':info_adicional_texto',
            ]);
        }
        $turmaCols = array_merge($turmaCols, [
            'material_url', 'foto_especifica_url', 'apresentacao_especifica_json', 'versiculo_especifico',
            'posicao',
        ]);
        $turmaPlaceholders = array_merge($turmaPlaceholders, [
            ':material_url', ':foto_url', ':apres_json', ':versiculo',
            ':posicao',
        ]);
        $stmtTurma = $pdo->prepare(
            'INSERT INTO turmas (' . implode(', ', $turmaCols) . ') VALUES (' . implode(', ', $turmaPlaceholders) . ')'
        );
        foreach (array_values($data['turmas']) as $idx => $t) {
            if (!is_array($t)) {
                continue;
            }
            $pub = isset($t['publico']) && is_array($t['publico']) ? $t['publico'] : [];
            $diasRaw = isset($t['dias']) && is_array($t['dias']) ? $t['dias'] : [];
            $diasClean = [];
            foreach ($diasRaw as $dItem) {
                $diasClean[] = (int)$dItem;
            }
            $seriesRaw = isset($t['series']) && is_array($t['series']) ? $t['series'] : [];
            $seriesClean = [];
            foreach ($seriesRaw as $sItem) {
                $sStr = trim((string)$sItem);
                if ($sStr !== '' && !in_array($sStr, $seriesClean, true)) {
                    $seriesClean[] = $sStr;
                }
            }

            $audioUrl = null;
            if (!empty($t['audioEpecificoUrl'])) {
                $audioUrl = (string)$t['audioEpecificoUrl'];
            } elseif (!empty($t['audioEspecificoUrl'])) {
                $audioUrl = (string)$t['audioEspecificoUrl'];
            }

            $audioTitulo = null;
            if (!empty($t['audioEpecificoTitulo'])) {
                $audioTitulo = (string)$t['audioEpecificoTitulo'];
            } elseif (!empty($t['audioEspecificoTitulo'])) {
                $audioTitulo = (string)$t['audioEspecificoTitulo'];
            }

            $apresEsp = null;
            if (isset($t['apresentacaoEspecifica']) && is_array($t['apresentacaoEspecifica']) && !empty($t['apresentacaoEspecifica'])) {
                $apresEsp = db_json_encode(array_values($t['apresentacaoEspecifica']));
            }

            $turmaParams = [
                ':id' => trim((string)$t['id']),
                ':oferta_id' => isset($t['ofertaId']) ? (string)$t['ofertaId'] : '',
                ':professor_id' => (isset($t['professorId']) && $t['professorId'] !== '') ? (string)$t['professorId'] : null,
                ':material_id' => (isset($t['materialId']) && $t['materialId'] !== '') ? (string)$t['materialId'] : null,
                ':pub_nivel' => (isset($pub['nivel']) && $pub['nivel'] !== '') ? (string)$pub['nivel'] : null,
                ':pub_min' => isset($pub['idadeMin']) && $pub['idadeMin'] !== '' ? (int)$pub['idadeMin'] : null,
                ':pub_max' => isset($pub['idadeMax']) && $pub['idadeMax'] !== '' ? (int)$pub['idadeMax'] : null,
                ':pub_rotulo' => (isset($pub['rotulo']) && $pub['rotulo'] !== '') ? (string)$pub['rotulo'] : null,
                ':hora_inicio' => (isset($t['horaInicio']) && $t['horaInicio'] !== '') ? (string)$t['horaInicio'] : null,
                ':dias_json' => db_json_encode($diasClean),
                ':duracao' => isset($t['duracaoMinutos']) && $t['duracaoMinutos'] !== '' ? (int)$t['duracaoMinutos'] : null,
                ':preco' => isset($t['precoCentavos']) && $t['precoCentavos'] !== '' ? (int)$t['precoCentavos'] : null,
                ':ativo' => (!isset($t['ativo']) || $t['ativo']) ? 1 : 0,
                ':ordem' => isset($t['ordem']) ? (int)$t['ordem'] : ($idx + 1) * 10,
                ':audio_url' => $audioUrl,
                ':audio_titulo' => $audioTitulo,
                ':audio_extra_url' => !empty($t['audioExtraUrl']) ? (string)$t['audioExtraUrl'] : null,
                ':audio_extra_titulo' => !empty($t['audioExtraTitulo']) ? (string)$t['audioExtraTitulo'] : null,
                ':material_url' => !empty($t['materialUrl']) ? (string)$t['materialUrl'] : null,
                ':foto_url' => !empty($t['fotoEspecificaUrl']) ? (string)$t['fotoEspecificaUrl'] : null,
                ':apres_json' => $apresEsp,
                ':versiculo' => !empty($t['versiculoEspecifico']) ? (string)$t['versiculoEspecifico'] : null,
                ':posicao' => $idx,
            ];
            if ($hasTurmasSeriesCol) {
                $turmaParams[':series_json'] = db_json_encode($seriesClean);
            }
            if ($hasTurmasInfoCols) {
                $turmaParams[':info_adicional_2_url'] = !empty($t['infoAdicional2Url']) ? (string)$t['infoAdicional2Url'] : null;
                $turmaParams[':info_adicional_2_titulo'] = !empty($t['infoAdicional2Titulo']) ? (string)$t['infoAdicional2Titulo'] : null;
                $turmaParams[':info_adicional_texto'] = (isset($t['infoAdicionalTexto']) && trim((string)$t['infoAdicionalTexto']) !== '')
                    ? (string)$t['infoAdicionalTexto']
                    : null;
            }
            $stmtTurma->execute($turmaParams);
        }

        // 7. Depoimentos
        $pdo->exec('DELETE FROM depoimentos');
        $depoimentos = isset($data['depoimentos']) && is_array($data['depoimentos']) ? $data['depoimentos'] : [];
        $stmtDep = $pdo->prepare(
            'INSERT INTO depoimentos (
                professor_id, materia, tipo, autor, autor_desc, estado, texto, audio_url, audio_tipo, ordem
             ) VALUES (
                :professor_id, :materia, :tipo, :autor, :autor_desc, :estado, :texto, :audio_url, :audio_tipo, :ordem
             )'
        );
        foreach (array_values($depoimentos) as $idx => $dep) {
            if (!is_array($dep)) {
                continue;
            }
            $stmtDep->execute([
                ':professor_id' => (isset($dep['professorId']) && $dep['professorId'] !== '') ? (string)$dep['professorId'] : null,
                ':materia' => (isset($dep['materia']) && $dep['materia'] !== '') ? (string)$dep['materia'] : null,
                ':tipo' => isset($dep['tipo']) && $dep['tipo'] !== '' ? (string)$dep['tipo'] : 'texto',
                ':autor' => isset($dep['autor']) ? (string)$dep['autor'] : '',
                ':autor_desc' => (isset($dep['autorDesc']) && $dep['autorDesc'] !== '') ? (string)$dep['autorDesc'] : null,
                ':estado' => isset($dep['estado']) ? (string)$dep['estado'] : null,
                ':texto' => (isset($dep['texto']) && $dep['texto'] !== '') ? (string)$dep['texto'] : null,
                ':audio_url' => (isset($dep['audioUrl']) && $dep['audioUrl'] !== '') ? (string)$dep['audioUrl'] : null,
                ':audio_tipo' => (isset($dep['audioTipo']) && $dep['audioTipo'] !== '') ? (string)$dep['audioTipo'] : null,
                ':ordem' => $idx,
            ]);
        }

        // 8. Séries
        $pdo->exec('DELETE FROM series');
        $series = isset($data['series']) && is_array($data['series']) ? $data['series'] : [];
        $stmtSerie = $pdo->prepare(
            'INSERT INTO series (id, nome, idade_min, idade_max, observacao, rota, encontros_json, ordem)
             VALUES (:id, :nome, :idade_min, :idade_max, :obs, :rota, :encontros, :ordem)'
        );
        foreach (array_values($series) as $idx => $s) {
            if (!is_array($s)) {
                continue;
            }
            $stmtSerie->execute([
                ':id' => trim((string)$s['id']),
                ':nome' => isset($s['nome']) ? (string)$s['nome'] : '',
                ':idade_min' => isset($s['idadeMin']) && $s['idadeMin'] !== '' ? (int)$s['idadeMin'] : null,
                ':idade_max' => isset($s['idadeMax']) && $s['idadeMax'] !== '' ? (int)$s['idadeMax'] : null,
                ':obs' => (isset($s['observacao']) && $s['observacao'] !== '') ? (string)$s['observacao'] : null,
                ':rota' => (isset($s['rota']) && $s['rota'] !== '') ? (string)$s['rota'] : null,
                ':encontros' => isset($s['encontros']) && is_array($s['encontros'])
                    ? db_json_encode(array_values($s['encontros']))
                    : '[]',
                ':ordem' => $idx,
            ]);
        }

        // 9. Programas
        $pdo->exec('DELETE FROM site_programas');
        $programas = isset($data['programas']) && is_array($data['programas']) ? $data['programas'] : [];
        $stmtProg = $pdo->prepare(
            'INSERT INTO site_programas (chave, dados_json, ordem) VALUES (:chave, :dados, :ordem)'
        );
        $progOrder = 0;
        foreach ($programas as $chave => $dadosProg) {
            $stmtProg->execute([
                ':chave' => (string)$chave,
                ':dados' => db_json_encode($dadosProg),
                ':ordem' => $progOrder++,
            ]);
        }

        // 10. Itens do Plano de Valores
        $pdo->exec('DELETE FROM plano_valores_itens');
        $planoItens = isset($plano['itens']) && is_array($plano['itens']) ? $plano['itens'] : [];
        $stmtPlano = $pdo->prepare(
            'INSERT INTO plano_valores_itens (materia, carga, com_alianca, sem_alianca, ordem)
             VALUES (:materia, :carga, :com_alianca, :sem_alianca, :ordem)'
        );
        foreach (array_values($planoItens) as $idx => $it) {
            if (!is_array($it)) {
                continue;
            }
            $stmtPlano->execute([
                ':materia' => isset($it['materia']) ? (string)$it['materia'] : '',
                ':carga' => isset($it['carga']) ? (string)$it['carga'] : '',
                ':com_alianca' => isset($it['comAlianca']) ? (string)$it['comAlianca'] : '',
                ':sem_alianca' => isset($it['semAlianca']) ? (string)$it['semAlianca'] : '',
                ':ordem' => $idx,
            ]);
        }

        // 11. Registra snapshot versionado imutável em site_versoes
        $maxRow = $pdo->query('SELECT COALESCE(MAX(version), 0) AS max_v FROM site_versoes FOR UPDATE')->fetch();
        $nextVersion = (is_array($maxRow) ? (int)$maxRow['max_v'] : 0) + 1;
        $newFilename = sprintf('site-data.v%04d_%s.json', $nextVersion, $timestamp);
        $noteText = trim($note) !== '' ? trim($note) : 'Salvo pelo painel administrativo';
        if (strlen($noteText) > 250) {
            $noteText = substr($noteText, 0, 250);
        }

        $prettyPayload = db_json_encode($data, true) . "\n";

        $pdo->exec('UPDATE site_versoes SET is_current = 0 WHERE is_current = 1');

        $stmtVer = $pdo->prepare(
            'INSERT INTO site_versoes (
                version, filename, payload_json, size_bytes, turmas_count, professores_count, note, is_current, created_at
             ) VALUES (
                :version, :filename, :payload, :size_bytes, :turmas_count, :professores_count, :note, 1, :created_at
             )'
        );
        $stmtVer->execute([
            ':version' => $nextVersion,
            ':filename' => $newFilename,
            ':payload' => $prettyPayload,
            ':size_bytes' => strlen($prettyPayload),
            ':turmas_count' => count($data['turmas']),
            ':professores_count' => count($data['professores']),
            ':note' => $noteText,
            ':created_at' => $nowSql,
        ]);

        if ($startedTx) {
            $pdo->commit();
        }

        return [
            'sucesso' => true,
            'version' => $nextVersion,
            'filename' => $newFilename,
            'file' => $newFilename,
            'atualizadoEm' => $nowDate,
            'updatedAt' => $nowIso,
            'note' => $noteText,
            'mensagem' => "Versão v{$nextVersion} salva no banco de dados MySQL!",
        ];
    } catch (Throwable $e) {
        if ($startedTx && $pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $e;
    }
}
