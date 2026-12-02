<?php
/**
 * API PHP de persistência versionada do site Conectados na Verdade.
 *
 * Responsável por:
 * - Autenticação administrativa baseada em sessão PHP + CSRF token
 * - Salvamento atômico de versões imutáveis em assets/data/versions/
 * - Atualização do ponteiro assets/data/latest.json (sempre aponta para a última versão)
 * - Sincronização automática de assets/data/site-data.json e assets/data/site-data.example.json
 * - Listagem, download e restauração de versões anteriores (gerando nova versão sem perda de histórico)
 *
 * Compatível com PHP 7.4+ sem dependências externas.
 */

declare(strict_types=1);

date_default_timezone_set('America/Sao_Paulo');

// ============================================================================
// CONFIGURAÇÕES E CAMINHOS
// ============================================================================
$BASE_DIR = dirname(__DIR__);
$API_DIR = __DIR__;
$DATA_DIR = $BASE_DIR . DIRECTORY_SEPARATOR . 'assets' . DIRECTORY_SEPARATOR . 'data';
$VERSIONS_DIR = $DATA_DIR . DIRECTORY_SEPARATOR . 'versions';
$LATEST_FILE = $DATA_DIR . DIRECTORY_SEPARATOR . 'latest.json';
$PRODUCTION_JSON = $DATA_DIR . DIRECTORY_SEPARATOR . 'site-data.json';
$PRIMARY_JSON = $DATA_DIR . DIRECTORY_SEPARATOR . 'site-data.example.json';
$LOCK_FILE = $DATA_DIR . DIRECTORY_SEPARATOR . '.save.lock';
$AUTH_STORE_FILE = $API_DIR . DIRECTORY_SEPARATOR . 'auth-store.php';

// Hash SHA-256 da senha inicial (mesmo padrão anterior do painel admin, permitindo transição sem quebra)
$DEFAULT_PASSWORD_SHA256 = '6c906a9e40cea00ff2e5fa3c81eb8bc371628edf2e70b499488ed2d6ab1fabf9';
$MAX_PAYLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

// ============================================================================
// HEADERS E SESSÃO SEGURA
// ============================================================================
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
header('Pragma: no-cache');
header('X-Content-Type-Options: nosniff');

$isHttps = (
    (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') ||
    (isset($_SERVER['SERVER_PORT']) && (int)$_SERVER['SERVER_PORT'] === 443) ||
    (!empty($_SERVER['HTTP_X_FORWARDED_PROTO']) && strtolower((string)$_SERVER['HTTP_X_FORWARDED_PROTO']) === 'https')
);

if (session_status() === PHP_SESSION_NONE) {
    ini_set('session.use_strict_mode', '1');
    ini_set('session.cookie_httponly', '1');
    if (PHP_VERSION_ID >= 70300) {
        session_set_cookie_params([
            'lifetime' => 0,
            'path' => '/',
            'secure' => $isHttps,
            'httponly' => true,
            'samesite' => 'Lax',
        ]);
    } else {
        session_set_cookie_params(0, '/; samesite=Lax', '', $isHttps, true);
    }
    session_start();
}

// ============================================================================
// FUNÇÕES UTILITÁRIAS
// ============================================================================
function send_json(array $payload, int $status = 200): void
{
    http_response_code($status);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT);
    exit;
}

function read_json_body(int $maxBytes): array
{
    $raw = file_get_contents('php://input');
    if ($raw === false || $raw === '') {
        return [];
    }
    if (strlen($raw) > $maxBytes) {
        send_json(['sucesso' => false, 'erro' => 'Arquivo JSON excede o tamanho máximo permitido (10 MB).'], 413);
    }
    $decoded = json_decode($raw, true);
    if (!is_array($decoded)) {
        send_json(['sucesso' => false, 'erro' => 'Corpo da requisição não contém um JSON válido.'], 400);
    }
    return $decoded;
}

function atomic_write_file(string $targetPath, string $content): void
{
    $dir = dirname($targetPath);
    if (!is_dir($dir)) {
        if (!@mkdir($dir, 0755, true) && !is_dir($dir)) {
            throw new RuntimeException("Não foi possível criar o diretório: {$dir}");
        }
    }
    $tmpPath = $dir . DIRECTORY_SEPARATOR . '.tmp_' . bin2hex(random_bytes(8));
    $bytes = @file_put_contents($tmpPath, $content, LOCK_EX);
    if ($bytes === false) {
        @unlink($tmpPath);
        throw new RuntimeException("Sem permissão de escrita em: {$dir}");
    }
    @chmod($tmpPath, 0644);
    if (!@rename($tmpPath, $targetPath)) {
        @unlink($tmpPath);
        throw new RuntimeException("Falha ao atualizar o arquivo: " . basename($targetPath));
    }
}

function verify_admin_password(string $typedPassword, string $authStoreFile, string $defaultSha256): bool
{
    if (is_file($authStoreFile)) {
        $store = @include $authStoreFile;
        if (is_array($store) && !empty($store['passwordHash']) && is_string($store['passwordHash'])) {
            return password_verify($typedPassword, $store['passwordHash']);
        }
    }
    return hash_equals($defaultSha256, hash('sha256', $typedPassword));
}

function save_admin_password(string $newPassword, string $authStoreFile): void
{
    $hash = password_hash($newPassword, PASSWORD_DEFAULT);
    if ($hash === false) {
        throw new RuntimeException('Falha ao gerar hash seguro da senha.');
    }
    $store = [
        'passwordHash' => $hash,
        'updatedAt' => date('c'),
    ];
    $phpCode = "<?php\n// Arquivo gerado automaticamente pelo painel administrativo.\nreturn "
        . var_export($store, true)
        . ";\n";
    atomic_write_file($authStoreFile, $phpCode);
    @chmod($authStoreFile, 0600);
    if (function_exists('opcache_invalidate')) {
        @opcache_invalidate($authStoreFile, true);
    }
}

function get_csrf_header(): string
{
    if (!empty($_SERVER['HTTP_X_CSRF_TOKEN'])) {
        return (string)$_SERVER['HTTP_X_CSRF_TOKEN'];
    }
    if (function_exists('getallheaders')) {
        $headers = @getallheaders();
        if (is_array($headers)) {
            foreach ($headers as $k => $v) {
                if (strtolower((string)$k) === 'x-csrf-token') {
                    return (string)$v;
                }
            }
        }
    }
    return '';
}

function is_authenticated(): bool
{
    return !empty($_SESSION['cnv_admin_auth']) && $_SESSION['cnv_admin_auth'] === true;
}

function ensure_csrf_token(): string
{
    if (empty($_SESSION['cnv_csrf_token']) || !is_string($_SESSION['cnv_csrf_token'])) {
        $_SESSION['cnv_csrf_token'] = bin2hex(random_bytes(32));
    }
    return $_SESSION['cnv_csrf_token'];
}

function require_auth(bool $requireCsrf = true): void
{
    if (!is_authenticated()) {
        send_json([
            'sucesso' => false,
            'erro' => 'Sessão expirada ou não autenticada. Faça login novamente no painel.',
            'code' => 'UNAUTHORIZED',
        ], 401);
    }
    if ($requireCsrf) {
        $headerToken = get_csrf_header();
        $sessionToken = isset($_SESSION['cnv_csrf_token']) ? (string)$_SESSION['cnv_csrf_token'] : '';
        if ($headerToken === '' || $sessionToken === '' || !hash_equals($sessionToken, $headerToken)) {
            send_json([
                'sucesso' => false,
                'erro' => 'Token de segurança inválido. Recarregue a página e tente novamente.',
                'code' => 'INVALID_CSRF',
            ], 403);
        }
    }
}

function is_valid_version_filename(string $filename): bool
{
    return (bool)preg_match('/^site-data\.v(\d{1,6})_(\d{8}_\d{6})\.json$/', $filename);
}

function parse_version_number(string $filename): int
{
    if (preg_match('/^site-data\.v(\d{1,6})_/', $filename, $m)) {
        return (int)$m[1];
    }
    return 0;
}

function ensure_directories(string $dataDir, string $versionsDir): void
{
    if (!is_dir($dataDir)) {
        @mkdir($dataDir, 0755, true);
    }
    if (!is_dir($versionsDir)) {
        @mkdir($versionsDir, 0755, true);
    }
}

function read_latest_manifest(string $latestFile): ?array
{
    if (!is_file($latestFile)) {
        return null;
    }
    $raw = @file_get_contents($latestFile);
    if ($raw === false) {
        return null;
    }
    $decoded = json_decode($raw, true);
    return is_array($decoded) ? $decoded : null;
}

function build_versions_list(string $versionsDir, ?array $manifest): array
{
    $metaByFile = [];
    if ($manifest && isset($manifest['versions']) && is_array($manifest['versions'])) {
        foreach ($manifest['versions'] as $entry) {
            if (is_array($entry) && !empty($entry['filename'])) {
                $metaByFile[$entry['filename']] = $entry;
            }
        }
    }

    $activeFile = ($manifest && !empty($manifest['file'])) ? basename((string)$manifest['file']) : '';
    $list = [];

    if (is_dir($versionsDir)) {
        $files = @scandir($versionsDir);
        if (is_array($files)) {
            foreach ($files as $fname) {
                if (!is_valid_version_filename($fname)) {
                    continue;
                }
                $fullPath = $versionsDir . DIRECTORY_SEPARATOR . $fname;
                if (!is_file($fullPath)) {
                    continue;
                }
                $versionNum = parse_version_number($fname);
                $meta = isset($metaByFile[$fname]) ? $metaByFile[$fname] : [];
                $mtime = @filemtime($fullPath) ?: time();
                $size = @filesize($fullPath) ?: 0;

                $list[] = [
                    'version' => $versionNum,
                    'filename' => $fname,
                    'file' => 'versions/' . $fname,
                    'createdAt' => !empty($meta['createdAt']) ? (string)$meta['createdAt'] : date('c', $mtime),
                    'criadoEm' => date('d/m/Y H:i:s', !empty($meta['createdAt']) ? (strtotime((string)$meta['createdAt']) ?: $mtime) : $mtime),
                    'size' => $size,
                    'turmas' => isset($meta['turmas']) ? (int)$meta['turmas'] : null,
                    'professores' => isset($meta['professores']) ? (int)$meta['professores'] : null,
                    'note' => isset($meta['note']) ? (string)$meta['note'] : '',
                    'isCurrent' => ($activeFile !== '' && $fname === $activeFile),
                ];
            }
        }
    }

    usort($list, function (array $a, array $b): int {
        if ($a['version'] !== $b['version']) {
            return $b['version'] <=> $a['version'];
        }
        return strcmp($b['filename'], $a['filename']);
    });

    // Se activeFile não bateu com nenhum item, marca o primeiro (maior versão) como atual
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

function get_latest_data(string $dataDir, string $versionsDir, string $latestFile, string $productionJson, string $primaryJson): array
{
    $manifest = read_latest_manifest($latestFile);
    $versions = build_versions_list($versionsDir, $manifest);

    // 1. Tenta o arquivo apontado em latest.json
    if ($manifest && !empty($manifest['file'])) {
        $fname = basename((string)$manifest['file']);
        if (is_valid_version_filename($fname)) {
            $vPath = $versionsDir . DIRECTORY_SEPARATOR . $fname;
            if (is_file($vPath)) {
                $decoded = json_decode((string)@file_get_contents($vPath), true);
                if (is_array($decoded)) {
                    return [
                        'version' => (int)($manifest['version'] ?? parse_version_number($fname)),
                        'filename' => $fname,
                        'file' => 'versions/' . $fname,
                        'updatedAt' => (string)($manifest['updatedAt'] ?? date('c', filemtime($vPath))),
                        'data' => $decoded,
                    ];
                }
            }
        }
    }

    // 2. Tenta a versão mais recente na pasta versions/
    if (!empty($versions)) {
        $newest = $versions[0];
        $vPath = $versionsDir . DIRECTORY_SEPARATOR . $newest['filename'];
        $decoded = json_decode((string)@file_get_contents($vPath), true);
        if (is_array($decoded)) {
            return [
                'version' => (int)$newest['version'],
                'filename' => $newest['filename'],
                'file' => $newest['file'],
                'updatedAt' => $newest['createdAt'],
                'data' => $decoded,
            ];
        }
    }

    // 3. Fallback para site-data.json ou site-data.example.json
    foreach ([$productionJson, $primaryJson] as $fallbackPath) {
        if (is_file($fallbackPath)) {
            $decoded = json_decode((string)@file_get_contents($fallbackPath), true);
            if (is_array($decoded)) {
                return [
                    'version' => 0,
                    'filename' => basename($fallbackPath),
                    'file' => basename($fallbackPath),
                    'updatedAt' => date('c', filemtime($fallbackPath)),
                    'data' => $decoded,
                ];
            }
        }
    }

    throw new RuntimeException('Nenhum arquivo de dados encontrado no servidor.');
}

function validate_site_data(array $data): void
{
    if (!isset($data['professores']) || !is_array($data['professores'])) {
        send_json(['sucesso' => false, 'erro' => 'Estrutura inválida: campo "professores" ausente ou inválido.'], 400);
    }
    if (!isset($data['turmas']) || !is_array($data['turmas'])) {
        send_json(['sucesso' => false, 'erro' => 'Estrutura inválida: campo "turmas" ausente ou inválido.'], 400);
    }
}

function save_new_version(
    array $data,
    string $note,
    string $dataDir,
    string $versionsDir,
    string $latestFile,
    string $productionJson,
    string $primaryJson,
    string $lockFile
): array {
    ensure_directories($dataDir, $versionsDir);

    $lockFp = @fopen($lockFile, 'c+');
    if ($lockFp === false) {
        throw new RuntimeException('Não foi possível criar arquivo de trava em assets/data/. Verifique as permissões da pasta.');
    }

    try {
        if (!flock($lockFp, LOCK_EX)) {
            throw new RuntimeException('Não foi possível obter trava exclusiva para salvar.');
        }

        $manifest = read_latest_manifest($latestFile);
        $existingVersions = build_versions_list($versionsDir, $manifest);

        // Se ainda não há nenhuma versão salva, preserva o estado atual como v1 antes de gravar a alteração como v2
        $maxVersion = 0;
        foreach ($existingVersions as $ev) {
            if ($ev['version'] > $maxVersion) {
                $maxVersion = $ev['version'];
            }
        }

        if ($maxVersion === 0) {
            foreach ([$primaryJson, $productionJson] as $seedSource) {
                if (is_file($seedSource)) {
                    $seedContent = @file_get_contents($seedSource);
                    $seedDecoded = $seedContent !== false ? json_decode($seedContent, true) : null;
                    if (is_array($seedDecoded)) {
                        $seedTs = date('Ymd_His', @filemtime($seedSource) ?: time());
                        $seedFilename = sprintf('site-data.v%04d_%s.json', 1, $seedTs);
                        $seedPath = $versionsDir . DIRECTORY_SEPARATOR . $seedFilename;
                        atomic_write_file($seedPath, $seedContent);
                        $existingVersions[] = [
                            'version' => 1,
                            'filename' => $seedFilename,
                            'file' => 'versions/' . $seedFilename,
                            'createdAt' => date('c', @filemtime($seedSource) ?: time()),
                            'size' => strlen($seedContent),
                            'turmas' => isset($seedDecoded['turmas']) && is_array($seedDecoded['turmas']) ? count($seedDecoded['turmas']) : 0,
                            'professores' => isset($seedDecoded['professores']) && is_array($seedDecoded['professores']) ? count($seedDecoded['professores']) : 0,
                            'note' => 'Versão anterior preservada automaticamente',
                        ];
                        $maxVersion = 1;
                        break;
                    }
                }
            }
        }

        $nextVersion = $maxVersion + 1;
        $nowIso = date('c');
        $nowDate = date('Y-m-d');
        $timestamp = date('Ymd_His');

        $data['atualizadoEm'] = $nowDate;

        $encoded = json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT);
        if ($encoded === false) {
            throw new RuntimeException('Erro ao serializar JSON: ' . json_last_error_msg());
        }
        $encoded .= "\n";

        $newFilename = sprintf('site-data.v%04d_%s.json', $nextVersion, $timestamp);
        $newRelativeFile = 'versions/' . $newFilename;
        $newFullPath = $versionsDir . DIRECTORY_SEPARATOR . $newFilename;

        // 1. Grava o novo arquivo versionado imutável
        atomic_write_file($newFullPath, $encoded);

        // 2. Monta o novo histórico ordenado (mais recente primeiro)
        $newEntry = [
            'version' => $nextVersion,
            'filename' => $newFilename,
            'file' => $newRelativeFile,
            'createdAt' => $nowIso,
            'size' => strlen($encoded),
            'turmas' => count($data['turmas']),
            'professores' => count($data['professores']),
            'note' => $note !== '' ? $note : 'Salvo pelo painel administrativo',
        ];

        $historyEntries = [$newEntry];
        foreach ($existingVersions as $ev) {
            if ($ev['filename'] === $newFilename) {
                continue;
            }
            $historyEntries[] = [
                'version' => (int)$ev['version'],
                'filename' => (string)$ev['filename'],
                'file' => 'versions/' . (string)$ev['filename'],
                'createdAt' => (string)$ev['createdAt'],
                'size' => (int)$ev['size'],
                'turmas' => $ev['turmas'],
                'professores' => $ev['professores'],
                'note' => (string)$ev['note'],
            ];
        }

        // 3. Atualiza o ponteiro latest.json atomicamente
        $newManifest = [
            'version' => $nextVersion,
            'filename' => $newFilename,
            'file' => $newRelativeFile,
            'updatedAt' => $nowIso,
            'atualizadoEm' => $nowDate,
            'note' => $newEntry['note'],
            'versions' => $historyEntries,
        ];
        $manifestJson = json_encode($newManifest, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT) . "\n";
        atomic_write_file($latestFile, $manifestJson);

        // 4. Mantém site-data.json e site-data.example.json sincronizados como fallback
        try {
            atomic_write_file($productionJson, $encoded);
        } catch (Throwable $e) {
            // Não impede o sucesso se o arquivo legado não puder ser sincronizado
        }
        try {
            atomic_write_file($primaryJson, $encoded);
        } catch (Throwable $e) {
            // Não impede o sucesso se o arquivo legado não puder ser sincronizado
        }

        return [
            'sucesso' => true,
            'version' => $nextVersion,
            'filename' => $newFilename,
            'file' => $newRelativeFile,
            'atualizadoEm' => $nowDate,
            'updatedAt' => $nowIso,
            'note' => $newEntry['note'],
            'mensagem' => "Versão v{$nextVersion} salva automaticamente no site!",
        ];
    } finally {
        @flock($lockFp, LOCK_UN);
        @fclose($lockFp);
    }
}

// ============================================================================
// ROTEAMENTO DAS AÇÕES
// ============================================================================
$method = isset($_SERVER['REQUEST_METHOD']) ? strtoupper((string)$_SERVER['REQUEST_METHOD']) : 'GET';
$action = isset($_GET['action']) ? trim((string)$_GET['action']) : 'latest';

try {
    switch ($action) {
        case 'session':
            ensure_directories($DATA_DIR, $VERSIONS_DIR);
            $manifest = read_latest_manifest($LATEST_FILE);
            $authed = is_authenticated();
            send_json([
                'sucesso' => true,
                'serverMode' => 'php',
                'authenticated' => $authed,
                'csrfToken' => $authed ? ensure_csrf_token() : null,
                'currentVersion' => $manifest && isset($manifest['version']) ? (int)$manifest['version'] : null,
                'latestFile' => $manifest && !empty($manifest['file']) ? (string)$manifest['file'] : null,
                'updatedAt' => $manifest && !empty($manifest['updatedAt']) ? (string)$manifest['updatedAt'] : null,
                'writable' => is_writable($DATA_DIR) && is_writable($VERSIONS_DIR),
                'hasCustomPassword' => is_file($AUTH_STORE_FILE),
            ]);
            break;

        case 'login':
            if ($method !== 'POST') {
                send_json(['sucesso' => false, 'erro' => 'Método não permitido.'], 405);
            }
            $body = read_json_body(65536);
            $password = isset($body['password']) && is_string($body['password']) ? $body['password'] : '';
            if ($password === '' || !verify_admin_password($password, $AUTH_STORE_FILE, $DEFAULT_PASSWORD_SHA256)) {
                usleep(300000); // Atraso leve para dificultar força bruta
                send_json(['sucesso' => false, 'erro' => 'Senha incorreta. Tente novamente.'], 401);
            }
            session_regenerate_id(true);
            $_SESSION['cnv_admin_auth'] = true;
            $csrf = bin2hex(random_bytes(32));
            $_SESSION['cnv_csrf_token'] = $csrf;
            send_json([
                'sucesso' => true,
                'authenticated' => true,
                'csrfToken' => $csrf,
                'mensagem' => 'Acesso autorizado!',
            ]);
            break;

        case 'logout':
            if ($method !== 'POST') {
                send_json(['sucesso' => false, 'erro' => 'Método não permitido.'], 405);
            }
            $_SESSION = [];
            if (ini_get('session.use_cookies')) {
                $params = session_get_cookie_params();
                if (PHP_VERSION_ID >= 70300) {
                    setcookie(session_name(), '', [
                        'expires' => time() - 42000,
                        'path' => $params['path'],
                        'domain' => $params['domain'],
                        'secure' => $params['secure'],
                        'httponly' => $params['httponly'],
                        'samesite' => 'Lax',
                    ]);
                } else {
                    setcookie(
                        session_name(),
                        '',
                        time() - 42000,
                        $params['path'],
                        $params['domain'],
                        $params['secure'],
                        $params['httponly']
                    );
                }
            }
            session_destroy();
            send_json(['sucesso' => true, 'mensagem' => 'Sessão encerrada com sucesso.']);
            break;

        case 'change-password':
            if ($method !== 'POST') {
                send_json(['sucesso' => false, 'erro' => 'Método não permitido.'], 405);
            }
            require_auth(true);
            $body = read_json_body(65536);
            $currentPassword = isset($body['currentPassword']) && is_string($body['currentPassword']) ? $body['currentPassword'] : '';
            $newPassword = isset($body['newPassword']) && is_string($body['newPassword']) ? $body['newPassword'] : '';

            if (!verify_admin_password($currentPassword, $AUTH_STORE_FILE, $DEFAULT_PASSWORD_SHA256)) {
                usleep(300000);
                send_json(['sucesso' => false, 'erro' => 'A senha atual digitada está incorreta.'], 403);
            }
            if (strlen($newPassword) < 8) {
                send_json(['sucesso' => false, 'erro' => 'A nova senha deve ter no mínimo 8 caracteres.'], 400);
            }
            save_admin_password($newPassword, $AUTH_STORE_FILE);
            send_json(['sucesso' => true, 'mensagem' => 'Senha de acesso atualizada no servidor com sucesso!']);
            break;

        case 'reset-password':
            if ($method !== 'POST') {
                send_json(['sucesso' => false, 'erro' => 'Método não permitido.'], 405);
            }
            require_auth(true);
            if (is_file($AUTH_STORE_FILE)) {
                if (function_exists('opcache_invalidate')) {
                    @opcache_invalidate($AUTH_STORE_FILE, true);
                }
                @unlink($AUTH_STORE_FILE);
            }
            send_json(['sucesso' => true, 'mensagem' => 'Senha redefinida para o padrão inicial no servidor.']);
            break;

        case 'latest':
            $latest = get_latest_data($DATA_DIR, $VERSIONS_DIR, $LATEST_FILE, $PRODUCTION_JSON, $PRIMARY_JSON);
            send_json([
                'sucesso' => true,
                'version' => $latest['version'],
                'filename' => $latest['filename'],
                'file' => $latest['file'],
                'updatedAt' => $latest['updatedAt'],
                'data' => $latest['data'],
            ]);
            break;

        case 'versions':
            require_auth(false);
            $manifest = read_latest_manifest($LATEST_FILE);
            $versions = build_versions_list($VERSIONS_DIR, $manifest);
            send_json([
                'sucesso' => true,
                'activeVersion' => $manifest && isset($manifest['version']) ? (int)$manifest['version'] : (!empty($versions) ? $versions[0]['version'] : null),
                'activeFile' => $manifest && !empty($manifest['file']) ? (string)$manifest['file'] : (!empty($versions) ? $versions[0]['file'] : null),
                'versions' => $versions,
            ]);
            break;

        case 'download':
            require_auth(false);
            $requested = isset($_GET['file']) ? basename((string)$_GET['file']) : '';
            if (!is_valid_version_filename($requested)) {
                send_json(['sucesso' => false, 'erro' => 'Nome de arquivo de versão inválido.'], 400);
            }
            $filePath = $VERSIONS_DIR . DIRECTORY_SEPARATOR . $requested;
            if (!is_file($filePath)) {
                send_json(['sucesso' => false, 'erro' => 'Versão não encontrada.'], 404);
            }
            header('Content-Type: application/json; charset=utf-8');
            header('Content-Disposition: attachment; filename="' . $requested . '"');
            header('Content-Length: ' . filesize($filePath));
            readfile($filePath);
            exit;

        case 'save':
            if ($method !== 'POST') {
                send_json(['sucesso' => false, 'erro' => 'Método não permitido.'], 405);
            }
            require_auth(true);
            $body = read_json_body($MAX_PAYLOAD_BYTES);
            $data = (isset($body['data']) && is_array($body['data'])) ? $body['data'] : $body;
            $note = isset($body['note']) && is_string($body['note']) ? trim($body['note']) : '';
            if (strlen($note) > 200) {
                $note = substr($note, 0, 200);
            }

            validate_site_data($data);

            $result = save_new_version(
                $data,
                $note,
                $DATA_DIR,
                $VERSIONS_DIR,
                $LATEST_FILE,
                $PRODUCTION_JSON,
                $PRIMARY_JSON,
                $LOCK_FILE
            );
            send_json($result);
            break;

        case 'restore':
            if ($method !== 'POST') {
                send_json(['sucesso' => false, 'erro' => 'Método não permitido.'], 405);
            }
            require_auth(true);
            $body = read_json_body(65536);
            $arquivo = isset($body['arquivo']) && is_string($body['arquivo']) ? basename($body['arquivo']) : '';
            if (!is_valid_version_filename($arquivo)) {
                send_json(['sucesso' => false, 'erro' => 'Arquivo de versão inválido.'], 400);
            }
            $targetPath = $VERSIONS_DIR . DIRECTORY_SEPARATOR . $arquivo;
            if (!is_file($targetPath)) {
                send_json(['sucesso' => false, 'erro' => 'Versão não encontrada no servidor.'], 404);
            }
            $restoredRaw = @file_get_contents($targetPath);
            $restoredData = $restoredRaw !== false ? json_decode($restoredRaw, true) : null;
            if (!is_array($restoredData)) {
                send_json(['sucesso' => false, 'erro' => 'O arquivo desta versão está corrompido.'], 500);
            }
            validate_site_data($restoredData);

            $sourceVersion = parse_version_number($arquivo);
            $note = "Restaurado da versão v{$sourceVersion} ({$arquivo})";

            $saved = save_new_version(
                $restoredData,
                $note,
                $DATA_DIR,
                $VERSIONS_DIR,
                $LATEST_FILE,
                $PRODUCTION_JSON,
                $PRIMARY_JSON,
                $LOCK_FILE
            );

            $restoredData['atualizadoEm'] = $saved['atualizadoEm'];
            $saved['data'] = $restoredData;
            $saved['restoredFrom'] = $arquivo;
            $saved['mensagem'] = "Versão v{$sourceVersion} restaurada e publicada como nova versão v{$saved['version']}!";
            send_json($saved);
            break;

        default:
            send_json(['sucesso' => false, 'erro' => 'Ação desconhecida.'], 404);
    }
} catch (Throwable $e) {
    send_json([
        'sucesso' => false,
        'erro' => $e->getMessage(),
    ], 500);
}
