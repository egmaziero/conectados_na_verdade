<?php
/**
 * API PHP de persistência em MySQL do site Conectados na Verdade.
 *
 * Responsável por:
 * - Autenticação administrativa baseada em sessão PHP + CSRF token + tabela admin_auth
 * - Leitura do estado publicado diretamente das tabelas relacionais do MySQL
 * - Salvamento transacional nas tabelas relacionais + histórico imutável em site_versoes
 * - Listagem, download e restauração de versões anteriores (sem perda de histórico)
 * - Consulta e execução autenticada de migrações pendentes (database/migrations/)
 *
 * Compatível com PHP 7.4+ sem dependências externas (requer extensão pdo_mysql).
 */

declare(strict_types=1);

date_default_timezone_set('America/Sao_Paulo');

$BASE_DIR = dirname(__DIR__);
require_once __DIR__ . DIRECTORY_SEPARATOR . 'db.php';
require_once $BASE_DIR . DIRECTORY_SEPARATOR . 'database' . DIRECTORY_SEPARATOR . 'migrate.php';

// Hash SHA-256 da senha inicial (usado apenas enquanto nenhuma senha personalizada foi salva em admin_auth)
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
// FUNÇÕES UTILITÁRIAS HTTP / AUTENTICAÇÃO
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
        send_json(['sucesso' => false, 'erro' => 'Requisição excede o tamanho máximo permitido (10 MB).'], 413);
    }
    $decoded = json_decode($raw, true);
    if (!is_array($decoded)) {
        send_json(['sucesso' => false, 'erro' => 'Corpo da requisição não contém um JSON válido.'], 400);
    }
    return $decoded;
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

function validate_site_data(array $data): void
{
    if (!isset($data['professores']) || !is_array($data['professores'])) {
        send_json(['sucesso' => false, 'erro' => 'Estrutura inválida: campo "professores" ausente ou inválido.'], 400);
    }
    if (!isset($data['turmas']) || !is_array($data['turmas'])) {
        send_json(['sucesso' => false, 'erro' => 'Estrutura inválida: campo "turmas" ausente ou inválido.'], 400);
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
            $authed = is_authenticated();
            $dbConnected = false;
            $dbError = null;
            $currentMeta = null;
            $hasCustomPwd = false;
            $migrationsPending = 0;

            try {
                $pdo = db_connect();
                $dbConnected = true;
                $migStatus = migrations_get_status($pdo, $BASE_DIR);
                $migrationsPending = (int)$migStatus['pending'];
                $currentMeta = db_get_current_version_meta($pdo);
                $hasCustomPwd = db_has_custom_password($pdo);
            } catch (Throwable $dbEx) {
                $dbError = $authed
                    ? $dbEx->getMessage()
                    : 'Não foi possível conectar ao banco de dados MySQL.';
            }

            send_json([
                'sucesso' => true,
                'serverMode' => 'php',
                'storage' => 'mysql',
                'dbConnected' => $dbConnected,
                'dbError' => $dbError,
                'migrationsPending' => $migrationsPending,
                'authenticated' => $authed,
                'csrfToken' => $authed ? ensure_csrf_token() : null,
                'currentVersion' => $currentMeta ? (int)$currentMeta['version'] : null,
                'latestFile' => $currentMeta ? (string)$currentMeta['filename'] : null,
                'updatedAt' => $currentMeta ? (string)$currentMeta['updatedAt'] : null,
                'writable' => $dbConnected && $migrationsPending === 0,
                'hasCustomPassword' => $hasCustomPwd,
            ]);
            break;

        case 'login':
            if ($method !== 'POST') {
                send_json(['sucesso' => false, 'erro' => 'Método não permitido.'], 405);
            }
            $body = read_json_body(65536);
            $password = isset($body['password']) && is_string($body['password']) ? $body['password'] : '';
            if ($password === '') {
                usleep(300000);
                send_json(['sucesso' => false, 'erro' => 'Informe a senha de acesso.'], 401);
            }

            $verified = false;
            try {
                $pdo = db_connect();
                $verified = db_verify_admin_password($pdo, $password, $DEFAULT_PASSWORD_SHA256);
            } catch (Throwable $e) {
                // Se o banco ainda não foi configurado, valida contra a senha inicial apenas para diagnóstico
                $verified = hash_equals($DEFAULT_PASSWORD_SHA256, hash('sha256', $password));
            }

            if (!$verified) {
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
            $pdo = db_connect();
            if (!db_table_exists($pdo, 'admin_auth')) {
                send_json(['sucesso' => false, 'erro' => 'Tabela admin_auth ainda não foi criada. Execute as migrações primeiro.'], 500);
            }

            $body = read_json_body(65536);
            $currentPassword = isset($body['currentPassword']) && is_string($body['currentPassword']) ? $body['currentPassword'] : '';
            $newPassword = isset($body['newPassword']) && is_string($body['newPassword']) ? $body['newPassword'] : '';

            if (!db_verify_admin_password($pdo, $currentPassword, $DEFAULT_PASSWORD_SHA256)) {
                usleep(300000);
                send_json(['sucesso' => false, 'erro' => 'A senha atual digitada está incorreta.'], 403);
            }
            if (strlen($newPassword) < 8) {
                send_json(['sucesso' => false, 'erro' => 'A nova senha deve ter no mínimo 8 caracteres.'], 400);
            }

            db_save_admin_password($pdo, $newPassword);
            send_json(['sucesso' => true, 'mensagem' => 'Senha de acesso atualizada no banco de dados com sucesso!']);
            break;

        case 'reset-password':
            if ($method !== 'POST') {
                send_json(['sucesso' => false, 'erro' => 'Método não permitido.'], 405);
            }
            require_auth(true);
            $pdo = db_connect();
            db_reset_admin_password($pdo);
            send_json(['sucesso' => true, 'mensagem' => 'Senha redefinida para o padrão inicial no banco de dados.']);
            break;

        case 'latest':
            $pdo = db_connect();
            $siteData = db_load_site_data($pdo);
            $meta = db_get_current_version_meta($pdo);

            send_json([
                'sucesso' => true,
                'source' => 'mysql',
                'version' => $meta ? (int)$meta['version'] : 1,
                'filename' => $meta ? (string)$meta['filename'] : 'mysql-live',
                'file' => $meta ? (string)$meta['file'] : 'mysql-live',
                'updatedAt' => $meta ? (string)$meta['updatedAt'] : date('c'),
                'data' => $siteData,
            ]);
            break;

        case 'versions':
            require_auth(false);
            $pdo = db_connect();
            $versions = db_list_versions($pdo);
            $active = null;
            foreach ($versions as $v) {
                if (!empty($v['isCurrent'])) {
                    $active = $v;
                    break;
                }
            }
            if ($active === null && !empty($versions)) {
                $active = $versions[0];
            }

            send_json([
                'sucesso' => true,
                'source' => 'mysql',
                'activeVersion' => $active ? (int)$active['version'] : null,
                'activeFile' => $active ? (string)$active['filename'] : null,
                'versions' => $versions,
            ]);
            break;

        case 'download':
            require_auth(false);
            $pdo = db_connect();
            $requestedFile = isset($_GET['file']) ? basename((string)$_GET['file']) : '';
            $requestedVersion = isset($_GET['version']) ? (int)$_GET['version'] : 0;

            if ($requestedVersion <= 0 && !is_valid_version_filename($requestedFile)) {
                send_json(['sucesso' => false, 'erro' => 'Parâmetro de versão inválido.'], 400);
            }

            $row = db_get_version($pdo, $requestedFile, $requestedVersion);
            if ($row === null) {
                send_json(['sucesso' => false, 'erro' => 'Versão não encontrada no banco de dados.'], 404);
            }

            $downloadName = (string)$row['filename'];
            $content = (string)$row['payload_json'];
            header('Content-Type: application/json; charset=utf-8');
            header('Content-Disposition: attachment; filename="' . $downloadName . '"');
            header('Content-Length: ' . strlen($content));
            echo $content;
            exit;

        case 'save':
            if ($method !== 'POST') {
                send_json(['sucesso' => false, 'erro' => 'Método não permitido.'], 405);
            }
            require_auth(true);
            $pdo = db_connect();

            $body = read_json_body($MAX_PAYLOAD_BYTES);
            $data = (isset($body['data']) && is_array($body['data'])) ? $body['data'] : $body;
            $note = isset($body['note']) && is_string($body['note']) ? trim($body['note']) : '';
            if (strlen($note) > 200) {
                $note = substr($note, 0, 200);
            }

            validate_site_data($data);

            $result = db_save_site_data($pdo, $data, $note);
            send_json($result);
            break;

        case 'restore':
            if ($method !== 'POST') {
                send_json(['sucesso' => false, 'erro' => 'Método não permitido.'], 405);
            }
            require_auth(true);
            $pdo = db_connect();

            $body = read_json_body(65536);
            $arquivo = isset($body['arquivo']) && is_string($body['arquivo']) ? basename($body['arquivo']) : '';
            $versionParam = isset($body['version']) ? (int)$body['version'] : 0;

            if ($versionParam <= 0 && !is_valid_version_filename($arquivo)) {
                send_json(['sucesso' => false, 'erro' => 'Identificador de versão inválido.'], 400);
            }

            $row = db_get_version($pdo, $arquivo, $versionParam);
            if ($row === null) {
                send_json(['sucesso' => false, 'erro' => 'Versão não encontrada no banco de dados.'], 404);
            }

            $restoredData = json_decode((string)$row['payload_json'], true);
            if (!is_array($restoredData)) {
                send_json(['sucesso' => false, 'erro' => 'Os dados armazenados nesta versão estão corrompidos.'], 500);
            }
            validate_site_data($restoredData);

            $sourceVersion = (int)$row['version'];
            $sourceFile = (string)$row['filename'];
            $note = "Restaurado da versão v{$sourceVersion} ({$sourceFile})";

            $saved = db_save_site_data($pdo, $restoredData, $note);

            $restoredData['atualizadoEm'] = $saved['atualizadoEm'];
            $saved['data'] = $restoredData;
            $saved['restoredFrom'] = $sourceFile;
            $saved['mensagem'] = "Versão v{$sourceVersion} restaurada e publicada no MySQL como versão v{$saved['version']}!";
            send_json($saved);
            break;

        case 'migrations-status':
            require_auth(false);
            $pdo = db_connect();
            send_json([
                'sucesso' => true,
                'status' => migrations_get_status($pdo, $BASE_DIR),
            ]);
            break;

        case 'migrate':
            if ($method !== 'POST') {
                send_json(['sucesso' => false, 'erro' => 'Método não permitido.'], 405);
            }
            require_auth(true);
            $pdo = db_connect();
            $result = migrations_run_pending($pdo, $BASE_DIR);
            $result['mensagem'] = $result['executedCount'] > 0
                ? sprintf('%d migração(ões) aplicada(s) no MySQL com sucesso!', $result['executedCount'])
                : 'O banco de dados já está atualizado (nenhuma migração pendente).';
            send_json($result);
            break;

        default:
            send_json(['sucesso' => false, 'erro' => 'Ação desconhecida.'], 404);
    }
} catch (InvalidArgumentException $e) {
    send_json([
        'sucesso' => false,
        'erro' => $e->getMessage(),
    ], 400);
} catch (Throwable $e) {
    send_json([
        'sucesso' => false,
        'erro' => $e->getMessage(),
    ], 500);
}
