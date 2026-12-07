<?php
/**
 * API PHP de gerenciamento de arquivos de mídia (imagens, áudios e PDFs)
 * do site Conectados na Verdade.
 *
 * Responsável por:
 * - Listar todos os áudios, imagens e PDFs do site (assets/img, assets/icons, assets/audio, assets/depoimentos, assets/materiais + favicons da raiz)
 * - Upload de novos arquivos (único ou múltiplo) com validação de extensão, MIME e segurança
 * - Substituição de arquivo existente (mantendo o caminho ou atualizando extensão)
 * - Renomear e mover arquivos entre pastas gerenciadas
 * - Criar e remover pastas vazias dentro das pastas gerenciadas
 * - Excluir e baixar arquivos com proteção contra path traversal
 *
 * Compartilha a mesma sessão PHP e token CSRF de api/site-data.php.
 * Compatível com PHP 7.4+ sem dependências externas.
 */

declare(strict_types=1);

date_default_timezone_set('America/Sao_Paulo');

// ============================================================================
// CONSTANTES E CONFIGURAÇÃO
// ============================================================================
$SITE_ROOT = realpath(dirname(__DIR__));
if ($SITE_ROOT === false) {
    http_response_code(500);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(['sucesso' => false, 'erro' => 'Não foi possível localizar a raiz do site.']);
    exit;
}

$MANAGED_ROOTS = [
    'assets/img',
    'assets/icons',
    'assets/audio',
    'assets/depoimentos',
    'assets/materiais',
];

$ROOT_ICON_FILES = [
    'favicon.ico',
    'favicon-16x16.png',
    'favicon-32x32.png',
    'apple-touch-icon.png',
    'android-chrome-192x192.png',
    'android-chrome-512x512.png',
];

$IMAGE_EXTS = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'ico'];
$AUDIO_EXTS = ['ogg', 'opus', 'mp3', 'm4a', 'wav', 'aac', 'webm', 'mp4'];
$PDF_EXTS = ['pdf'];
$MAX_APP_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB

// ============================================================================
// HEADERS E SESSÃO SEGURA (IDÊNTICA A api/site-data.php)
// ============================================================================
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
function media_send_json(array $payload, int $status = 200): void
{
    header('Content-Type: application/json; charset=utf-8');
    http_response_code($status);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT);
    exit;
}

function media_get_csrf_token(): string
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
    if (!empty($_POST['csrfToken']) && is_string($_POST['csrfToken'])) {
        return $_POST['csrfToken'];
    }
    return '';
}

function media_is_authenticated(): bool
{
    return !empty($_SESSION['cnv_admin_auth']) && $_SESSION['cnv_admin_auth'] === true;
}

function media_require_auth(bool $requireCsrf = true): void
{
    if (!media_is_authenticated()) {
        media_send_json([
            'sucesso' => false,
            'erro' => 'Sessão expirada ou não autenticada. Faça login novamente no painel.',
            'code' => 'UNAUTHORIZED',
        ], 401);
    }
    if ($requireCsrf) {
        $headerToken = media_get_csrf_token();
        $sessionToken = isset($_SESSION['cnv_csrf_token']) ? (string)$_SESSION['cnv_csrf_token'] : '';
        if ($headerToken === '' || $sessionToken === '' || !hash_equals($sessionToken, $headerToken)) {
            media_send_json([
                'sucesso' => false,
                'erro' => 'Token de segurança inválido. Recarregue a página e tente novamente.',
                'code' => 'INVALID_CSRF',
            ], 403);
        }
    }
}

function media_read_json_body(int $maxBytes = 1048576): array
{
    $raw = file_get_contents('php://input');
    if ($raw === false || $raw === '') {
        return [];
    }
    if (strlen($raw) > $maxBytes) {
        media_send_json(['sucesso' => false, 'erro' => 'Requisição excede o tamanho máximo permitido.'], 413);
    }
    $decoded = json_decode($raw, true);
    if (!is_array($decoded)) {
        media_send_json(['sucesso' => false, 'erro' => 'Corpo da requisição não contém um JSON válido.'], 400);
    }
    return $decoded;
}

// ============================================================================
// FUNÇÕES UTILITÁRIAS DE CAMINHOS, EXTENSÕES E SEGURANÇA DE ARQUIVOS
// ============================================================================
function media_ini_bytes(string $val): int
{
    $val = trim($val);
    if ($val === '') {
        return 0;
    }
    $last = strtolower(substr($val, -1));
    $num = (int)$val;
    switch ($last) {
        case 'g':
            $num *= 1024;
            // fallthrough
        case 'm':
            $num *= 1024;
            // fallthrough
        case 'k':
            $num *= 1024;
            break;
    }
    return $num;
}

function media_get_upload_limits(int $appMaxBytes): array
{
    $uploadMaxStr = (string)(ini_get('upload_max_filesize') ?: '8M');
    $postMaxStr = (string)(ini_get('post_max_size') ?: '8M');
    $uploadMaxBytes = media_ini_bytes($uploadMaxStr);
    $postMaxBytes = media_ini_bytes($postMaxStr);

    $effective = $appMaxBytes;
    if ($uploadMaxBytes > 0 && $uploadMaxBytes < $effective) {
        $effective = $uploadMaxBytes;
    }
    if ($postMaxBytes > 0 && $postMaxBytes < $effective) {
        $effective = $postMaxBytes;
    }

    return [
        'maxUploadBytes' => $effective,
        'appMaxBytes' => $appMaxBytes,
        'uploadMaxFilesize' => $uploadMaxStr,
        'postMaxSize' => $postMaxStr,
    ];
}

function media_normalize_rel_path(string $raw): ?string
{
    if (strpos($raw, "\0") !== false) {
        return null;
    }
    $clean = str_replace('\\', '/', trim($raw));
    $clean = trim($clean, '/');
    if ($clean === '') {
        return null;
    }
    $segments = explode('/', $clean);
    $safe = [];
    foreach ($segments as $seg) {
        if ($seg === '' || $seg === '.' || $seg === '..') {
            return null;
        }
        if ($seg[0] === '.') {
            return null;
        }
        $safe[] = $seg;
    }
    return implode('/', $safe);
}

function media_is_in_managed_roots(string $relPath, array $managedRoots): bool
{
    foreach ($managedRoots as $root) {
        if ($relPath === $root || strpos($relPath, $root . '/') === 0) {
            return true;
        }
    }
    return false;
}

function media_find_root_for_path(string $relPath, array $managedRoots, array $rootIconFiles): ?string
{
    if (in_array($relPath, $rootIconFiles, true)) {
        return '__root__';
    }
    foreach ($managedRoots as $root) {
        if ($relPath === $root || strpos($relPath, $root . '/') === 0) {
            return $root;
        }
    }
    return null;
}

function media_rel_to_abs(string $siteRoot, string $relPath): string
{
    return $siteRoot . DIRECTORY_SEPARATOR . str_replace('/', DIRECTORY_SEPARATOR, $relPath);
}

function media_verify_inside_root(string $siteRoot, string $absPath, bool $mustExist = true): bool
{
    $rootPrefix = rtrim($siteRoot, DIRECTORY_SEPARATOR) . DIRECTORY_SEPARATOR;
    if ($mustExist) {
        $real = realpath($absPath);
        return $real !== false && strpos($real, $rootPrefix) === 0;
    }
    $parentReal = realpath(dirname($absPath));
    if ($parentReal === false) {
        return false;
    }
    return $parentReal === rtrim($siteRoot, DIRECTORY_SEPARATOR)
        || strpos($parentReal . DIRECTORY_SEPARATOR, $rootPrefix) === 0;
}

function media_probe_dir_writable(string $dirAbs): array
{
    clearstatcache(true, $dirAbs);
    if (is_writable($dirAbs)) {
        return ['writable' => true, 'detail' => ''];
    }

    // Fallback: em sistemas com ACL, NFS ou containers, is_writable() pode retornar falso negativo.
    $probeFile = rtrim($dirAbs, DIRECTORY_SEPARATOR) . DIRECTORY_SEPARATOR . '.cnv_write_probe_' . bin2hex(random_bytes(4));
    $fp = @fopen($probeFile, 'wb');
    if ($fp !== false) {
        @fclose($fp);
        @unlink($probeFile);
        return ['writable' => true, 'detail' => ''];
    }

    $lastErr = error_get_last();
    $osErr = (is_array($lastErr) && !empty($lastErr['message'])) ? (string)$lastErr['message'] : '';

    $perms = @fileperms($dirAbs);
    $permsOct = $perms !== false ? substr(sprintf('%o', $perms), -4) : '?';

    $phpUser = '?';
    if (function_exists('posix_geteuid') && function_exists('posix_getpwuid')) {
        $pw = @posix_getpwuid(posix_geteuid());
        $phpUser = (is_array($pw) && !empty($pw['name'])) ? (string)$pw['name'] : (string)posix_geteuid();
    } elseif (function_exists('get_current_user')) {
        $phpUser = (string)get_current_user();
    }

    $ownerId = @fileowner($dirAbs);
    $dirOwner = '?';
    if ($ownerId !== false) {
        if (function_exists('posix_getpwuid')) {
            $opw = @posix_getpwuid($ownerId);
            $dirOwner = (is_array($opw) && !empty($opw['name'])) ? (string)$opw['name'] : (string)$ownerId;
        } else {
            $dirOwner = (string)$ownerId;
        }
    }

    $parts = [
        "caminho={$dirAbs}",
        "perms={$permsOct}",
        "dono={$dirOwner}",
        "phpUser={$phpUser}",
    ];
    if ($osErr !== '') {
        $parts[] = "sistema={$osErr}";
    }

    return [
        'writable' => false,
        'detail' => implode(' | ', $parts),
    ];
}

function media_get_category(string $ext, array $imageExts, array $audioExts, array $pdfExts = ['pdf']): ?string
{
    $ext = strtolower($ext);
    if (in_array($ext, $imageExts, true)) {
        return 'image';
    }
    if (in_array($ext, $audioExts, true)) {
        return 'audio';
    }
    if (in_array($ext, $pdfExts, true)) {
        return 'pdf';
    }
    return null;
}

function media_guess_mime(string $ext): string
{
    $map = [
        'png' => 'image/png',
        'jpg' => 'image/jpeg',
        'jpeg' => 'image/jpeg',
        'webp' => 'image/webp',
        'gif' => 'image/gif',
        'svg' => 'image/svg+xml',
        'ico' => 'image/x-icon',
        'ogg' => 'audio/ogg',
        'opus' => 'audio/ogg; codecs=opus',
        'mp3' => 'audio/mpeg',
        'm4a' => 'audio/mp4',
        'wav' => 'audio/wav',
        'aac' => 'audio/aac',
        'webm' => 'audio/webm',
        'mp4' => 'audio/mp4',
        'pdf' => 'application/pdf',
    ];
    return $map[strtolower($ext)] ?? 'application/octet-stream';
}

function media_transliterate_ascii(string $str): string
{
    $replace = [
        'Á' => 'A', 'À' => 'A', 'Â' => 'A', 'Ã' => 'A', 'Ä' => 'A', 'Å' => 'A',
        'á' => 'a', 'à' => 'a', 'â' => 'a', 'ã' => 'a', 'ä' => 'a', 'å' => 'a',
        'É' => 'E', 'È' => 'E', 'Ê' => 'E', 'Ë' => 'E',
        'é' => 'e', 'è' => 'e', 'ê' => 'e', 'ë' => 'e',
        'Í' => 'I', 'Ì' => 'I', 'Î' => 'I', 'Ï' => 'I',
        'í' => 'i', 'ì' => 'i', 'î' => 'i', 'ï' => 'i',
        'Ó' => 'O', 'Ò' => 'O', 'Ô' => 'O', 'Õ' => 'O', 'Ö' => 'O',
        'ó' => 'o', 'ò' => 'o', 'ô' => 'o', 'õ' => 'o', 'ö' => 'o',
        'Ú' => 'U', 'Ù' => 'U', 'Û' => 'U', 'Ü' => 'U',
        'ú' => 'u', 'ù' => 'u', 'û' => 'u', 'ü' => 'u',
        'Ç' => 'C', 'ç' => 'c', 'Ñ' => 'N', 'ñ' => 'n',
    ];
    return strtr($str, $replace);
}

function media_sanitize_filename(string $originalName, ?string $forcedExt = null): array
{
    $base = basename(str_replace('\\', '/', $originalName));
    if ($forcedExt !== null && $forcedExt !== '') {
        $extPart = strtolower($forcedExt);
        $suffix = '.' . $extPart;
        if (strlen($base) > strlen($suffix) && strtolower(substr($base, -strlen($suffix))) === $suffix) {
            $namePart = substr($base, 0, -strlen($suffix));
        } else {
            $namePart = $base;
        }
    } else {
        $dotPos = strrpos($base, '.');
        if ($dotPos !== false && $dotPos > 0) {
            $namePart = substr($base, 0, $dotPos);
            $extPart = strtolower(substr($base, $dotPos + 1));
        } else {
            $namePart = $base;
            $extPart = '';
        }
    }

    $namePart = media_transliterate_ascii($namePart);
    $namePart = preg_replace('/\s+/', '_', $namePart);
    $namePart = preg_replace('/[^A-Za-z0-9._-]/', '', (string)$namePart);
    $namePart = preg_replace('/_+/', '_', (string)$namePart);
    $namePart = trim((string)$namePart, '._-');

    if ($namePart === '') {
        $namePart = 'arquivo_' . date('Ymd_His');
    }
    if (strlen($namePart) > 120) {
        $namePart = substr($namePart, 0, 120);
    }

    return [
        'base' => $namePart,
        'ext' => $extPart,
        'filename' => $extPart !== '' ? ($namePart . '.' . $extPart) : $namePart,
    ];
}

function media_sanitize_folder_segment(string $name): string
{
    $clean = media_transliterate_ascii(trim($name));
    $clean = strtolower($clean);
    $clean = preg_replace('/[^a-z0-9_-]+/', '-', $clean);
    $clean = preg_replace('/-+/', '-', (string)$clean);
    $clean = trim((string)$clean, '.-_');
    if (strlen($clean) > 64) {
        $clean = substr($clean, 0, 64);
    }
    return $clean;
}

function media_upload_error_message(int $code): string
{
    switch ($code) {
        case UPLOAD_ERR_INI_SIZE:
            return 'Arquivo excede o limite upload_max_filesize configurado no servidor PHP (' . (ini_get('upload_max_filesize') ?: 'limite do servidor') . ').';
        case UPLOAD_ERR_FORM_SIZE:
            return 'Arquivo excede o tamanho máximo permitido pelo formulário.';
        case UPLOAD_ERR_PARTIAL:
            return 'O envio do arquivo foi interrompido antes de concluir.';
        case UPLOAD_ERR_NO_FILE:
            return 'Nenhum arquivo foi enviado.';
        case UPLOAD_ERR_NO_TMP_DIR:
            return 'Pasta temporária do PHP ausente no servidor.';
        case UPLOAD_ERR_CANT_WRITE:
            return 'O servidor não conseguiu gravar o arquivo temporário em disco.';
        case UPLOAD_ERR_EXTENSION:
            return 'O envio foi bloqueado por uma extensão do servidor PHP.';
        default:
            return 'Erro desconhecido ao receber o arquivo (código ' . $code . ').';
    }
}

function media_validate_uploaded_file(
    string $tmpPath,
    string $ext,
    string $category,
    int $sizeBytes,
    int $maxAppBytes
): ?string {
    if (!is_uploaded_file($tmpPath) && !is_file($tmpPath)) {
        return 'Arquivo temporário inválido.';
    }
    if ($sizeBytes <= 0) {
        return 'O arquivo enviado está vazio.';
    }
    if ($sizeBytes > $maxAppBytes) {
        $mb = round($maxAppBytes / (1024 * 1024));
        return "Arquivo excede o limite máximo permitido ({$mb} MB).";
    }

    // Bloqueia tags PHP em qualquer arquivo
    $head = @file_get_contents($tmpPath, false, null, 0, 512);
    if (is_string($head)) {
        if (stripos($head, '<?php') !== false || strpos($head, '<?=') !== false) {
            return 'Conteúdo não permitido detectado no arquivo.';
        }
    }

    // Validação específica de SVG contra scripts/PHP
    if ($ext === 'svg') {
        $svgContent = @file_get_contents($tmpPath);
        if (!is_string($svgContent) || stripos($svgContent, '<svg') === false) {
            return 'O arquivo SVG parece inválido.';
        }
        if (
            stripos($svgContent, '<script') !== false ||
            stripos($svgContent, '<?php') !== false ||
            strpos($svgContent, '<?=') !== false ||
            stripos($svgContent, 'javascript:') !== false ||
            preg_match('/\bon[a-z]+\s*=/i', $svgContent)
        ) {
            return 'Arquivo SVG bloqueado por conter scripts ou atributos inseguros.';
        }
    }

    // Validação específica de PDF (assinatura %PDF-)
    if ($category === 'pdf') {
        $pdfHead = @file_get_contents($tmpPath, false, null, 0, 1024);
        if (!is_string($pdfHead) || strpos($pdfHead, '%PDF-') === false) {
            return 'O arquivo enviado não é um documento PDF válido.';
        }
    }

    // Verifica MIME real quando finfo está disponível
    if (function_exists('finfo_open')) {
        $finfo = @finfo_open(FILEINFO_MIME_TYPE);
        if ($finfo) {
            $detected = @finfo_file($finfo, $tmpPath);
            @finfo_close($finfo);
            if (is_string($detected) && $detected !== '') {
                $detectedLower = strtolower($detected);
                $forbiddenMimes = [
                    'text/x-php',
                    'application/x-php',
                    'application/x-httpd-php',
                    'text/html',
                    'application/javascript',
                    'text/javascript',
                    'application/x-executable',
                    'application/x-sharedlib',
                    'application/x-sh',
                    'text/x-shellscript',
                ];
                if (in_array($detectedLower, $forbiddenMimes, true)) {
                    return "Tipo de arquivo bloqueado por segurança ({$detected}).";
                }

                if ($category === 'image') {
                    $allowedImageMimes = [
                        'image/png',
                        'image/jpeg',
                        'image/webp',
                        'image/gif',
                        'image/svg+xml',
                        'image/x-icon',
                        'image/vnd.microsoft.icon',
                        'image/ico',
                        'application/octet-stream', // alguns servidores retornam isso para .ico/.webp
                    ];
                    if ($ext === 'svg') {
                        $allowedImageMimes[] = 'text/xml';
                        $allowedImageMimes[] = 'application/xml';
                        $allowedImageMimes[] = 'text/plain';
                    }
                    if (!in_array($detectedLower, $allowedImageMimes, true)) {
                        return "O conteúdo do arquivo não corresponde a uma imagem válida ({$detected}).";
                    }
                } elseif ($category === 'audio') {
                    $allowedAudioMimes = [
                        'audio/ogg',
                        'application/ogg',
                        'audio/opus',
                        'audio/mpeg',
                        'audio/mp3',
                        'audio/mp4',
                        'video/mp4',
                        'audio/x-m4a',
                        'audio/wav',
                        'audio/x-wav',
                        'audio/vnd.wave',
                        'audio/aac',
                        'audio/x-aac',
                        'audio/webm',
                        'video/webm',
                        'application/octet-stream', // comum em .opus/.ogg em algumas hospedagens
                    ];
                    if (!in_array($detectedLower, $allowedAudioMimes, true)) {
                        return "O conteúdo do arquivo não corresponde a um áudio válido ({$detected}).";
                    }
                } elseif ($category === 'pdf') {
                    $allowedPdfMimes = [
                        'application/pdf',
                        'application/x-pdf',
                        'application/acrobat',
                        'application/vnd.pdf',
                        'text/pdf',
                        'text/x-pdf',
                        'application/octet-stream',
                    ];
                    if (!in_array($detectedLower, $allowedPdfMimes, true)) {
                        return "O conteúdo do arquivo não corresponde a um PDF válido ({$detected}).";
                    }
                }
            }
        }
    }

    return null;
}

function media_build_file_record(
    string $siteRoot,
    string $relPath,
    array $managedRoots,
    array $rootIconFiles,
    array $imageExts,
    array $audioExts,
    array $pdfExts = ['pdf']
): ?array {
    $absPath = media_rel_to_abs($siteRoot, $relPath);
    if (!is_file($absPath)) {
        return null;
    }

    $name = basename($relPath);
    $ext = strtolower(pathinfo($name, PATHINFO_EXTENSION));
    $category = media_get_category($ext, $imageExts, $audioExts, $pdfExts);
    if ($category === null) {
        return null;
    }

    $dir = dirname($relPath);
    if ($dir === '.' || $dir === DIRECTORY_SEPARATOR) {
        $dir = '';
    }
    $root = media_find_root_for_path($relPath, $managedRoots, $rootIconFiles) ?? '';
    $size = (int)(@filesize($absPath) ?: 0);
    $mtime = (int)(@filemtime($absPath) ?: time());

    $record = [
        'path' => $relPath,
        'name' => $name,
        'dir' => $dir,
        'root' => $root,
        'category' => $category,
        'ext' => $ext,
        'mime' => media_guess_mime($ext),
        'size' => $size,
        'modifiedTs' => $mtime,
        'modifiedAt' => date('c', $mtime),
        'modifiedLabel' => date('d/m/Y H:i', $mtime),
        'replaceableOnly' => in_array($relPath, $rootIconFiles, true),
    ];

    if ($category === 'image' && $ext !== 'svg' && $ext !== 'ico') {
        $dim = @getimagesize($absPath);
        if (is_array($dim) && !empty($dim[0]) && !empty($dim[1])) {
            $record['width'] = (int)$dim[0];
            $record['height'] = (int)$dim[1];
        }
    }

    return $record;
}

function media_scan_all(
    string $siteRoot,
    array $managedRoots,
    array $rootIconFiles,
    array $imageExts,
    array $audioExts,
    array $pdfExts = ['pdf']
): array {
    $files = [];
    $foldersSet = [];
    $totalImages = 0;
    $totalAudios = 0;
    $totalPdfs = 0;
    $totalSize = 0;
    $imagesSize = 0;
    $audiosSize = 0;
    $pdfsSize = 0;

    foreach ($managedRoots as $rootRel) {
        $foldersSet[$rootRel] = true;
        $rootAbs = media_rel_to_abs($siteRoot, $rootRel);
        if (!is_dir($rootAbs)) {
            continue;
        }

        $iterator = new RecursiveIteratorIterator(
            new RecursiveDirectoryIterator($rootAbs, FilesystemIterator::SKIP_DOTS),
            RecursiveIteratorIterator::SELF_FIRST
        );

        foreach ($iterator as $item) {
            /** @var SplFileInfo $item */
            $itemName = $item->getFilename();
            if ($itemName === '' || $itemName[0] === '.') {
                continue;
            }
            $abs = $item->getPathname();
            $rel = ltrim(str_replace('\\', '/', substr($abs, strlen($siteRoot))), '/');

            // Ignora qualquer caminho com segmento oculto (.DS_Store, etc.)
            $segments = explode('/', $rel);
            $hasHidden = false;
            foreach ($segments as $s) {
                if ($s !== '' && $s[0] === '.') {
                    $hasHidden = true;
                    break;
                }
            }
            if ($hasHidden) {
                continue;
            }

            if ($item->isDir()) {
                $foldersSet[$rel] = true;
                continue;
            }

            if ($item->isFile()) {
                $rec = media_build_file_record(
                    $siteRoot,
                    $rel,
                    $managedRoots,
                    $rootIconFiles,
                    $imageExts,
                    $audioExts,
                    $pdfExts
                );
                if ($rec !== null) {
                    $files[] = $rec;
                    $totalSize += $rec['size'];
                    if ($rec['category'] === 'image') {
                        $totalImages++;
                        $imagesSize += $rec['size'];
                    } elseif ($rec['category'] === 'pdf') {
                        $totalPdfs++;
                        $pdfsSize += $rec['size'];
                    } else {
                        $totalAudios++;
                        $audiosSize += $rec['size'];
                    }
                }
            }
        }
    }

    // Adiciona ícones/favicons da raiz do site (substituíveis, sem exclusão)
    foreach ($rootIconFiles as $rootFile) {
        $rec = media_build_file_record(
            $siteRoot,
            $rootFile,
            $managedRoots,
            $rootIconFiles,
            $imageExts,
            $audioExts,
            $pdfExts
        );
        if ($rec !== null) {
            $files[] = $rec;
            $totalSize += $rec['size'];
            if ($rec['category'] === 'image') {
                $totalImages++;
                $imagesSize += $rec['size'];
            } elseif ($rec['category'] === 'pdf') {
                $totalPdfs++;
                $pdfsSize += $rec['size'];
            } else {
                $totalAudios++;
                $audiosSize += $rec['size'];
            }
        }
    }

    usort($files, function (array $a, array $b): int {
        return strnatcasecmp($a['path'], $b['path']);
    });

    $folders = array_keys($foldersSet);
    usort($folders, function (string $a, string $b): int {
        return strnatcasecmp($a, $b);
    });

    $assetsAbs = media_rel_to_abs($siteRoot, 'assets');
    $writable = is_dir($assetsAbs) ? is_writable($assetsAbs) : is_writable($siteRoot);

    return [
        'files' => $files,
        'folders' => $folders,
        'roots' => $managedRoots,
        'writable' => $writable,
        'stats' => [
            'totalFiles' => count($files),
            'totalImages' => $totalImages,
            'totalAudios' => $totalAudios,
            'totalPdfs' => $totalPdfs,
            'totalSizeBytes' => $totalSize,
            'imagesSizeBytes' => $imagesSize,
            'audiosSizeBytes' => $audiosSize,
            'pdfsSizeBytes' => $pdfsSize,
        ],
    ];
}

function media_normalize_files_array(array $filesField): array
{
    $normalized = [];
    if (isset($filesField['name']) && is_array($filesField['name'])) {
        $count = count($filesField['name']);
        for ($i = 0; $i < $count; $i++) {
            $normalized[] = [
                'name' => (string)($filesField['name'][$i] ?? ''),
                'type' => (string)($filesField['type'][$i] ?? ''),
                'tmp_name' => (string)($filesField['tmp_name'][$i] ?? ''),
                'error' => (int)($filesField['error'][$i] ?? UPLOAD_ERR_NO_FILE),
                'size' => (int)($filesField['size'][$i] ?? 0),
            ];
        }
    } elseif (isset($filesField['name'])) {
        $normalized[] = [
            'name' => (string)($filesField['name'] ?? ''),
            'type' => (string)($filesField['type'] ?? ''),
            'tmp_name' => (string)($filesField['tmp_name'] ?? ''),
            'error' => (int)($filesField['error'] ?? UPLOAD_ERR_NO_FILE),
            'size' => (int)($filesField['size'] ?? 0),
        ];
    }
    return $normalized;
}

// ============================================================================
// ROTEAMENTO DAS AÇÕES
// ============================================================================
$method = isset($_SERVER['REQUEST_METHOD']) ? strtoupper((string)$_SERVER['REQUEST_METHOD']) : 'GET';
$action = isset($_GET['action']) ? trim((string)$_GET['action']) : 'list';

try {
    switch ($action) {
        case 'list':
            media_require_auth(false);
            $scan = media_scan_all($SITE_ROOT, $MANAGED_ROOTS, $ROOT_ICON_FILES, $IMAGE_EXTS, $AUDIO_EXTS, $PDF_EXTS);
            $limits = media_get_upload_limits($MAX_APP_UPLOAD_BYTES);

            media_send_json([
                'sucesso' => true,
                'files' => $scan['files'],
                'folders' => $scan['folders'],
                'roots' => $scan['roots'],
                'writable' => $scan['writable'],
                'stats' => $scan['stats'],
                'limits' => $limits,
                'allowedExtensions' => [
                    'image' => $IMAGE_EXTS,
                    'audio' => $AUDIO_EXTS,
                    'pdf' => $PDF_EXTS,
                ],
            ]);
            break;

        case 'download':
            media_require_auth(false);
            $rawPath = isset($_GET['path']) ? (string)$_GET['path'] : '';
            $relPath = media_normalize_rel_path($rawPath);
            if ($relPath === null) {
                media_send_json(['sucesso' => false, 'erro' => 'Caminho de arquivo inválido.'], 400);
            }
            $isAllowed = media_is_in_managed_roots($relPath, $MANAGED_ROOTS) || in_array($relPath, $ROOT_ICON_FILES, true);
            if (!$isAllowed) {
                media_send_json(['sucesso' => false, 'erro' => 'Acesso não permitido a este caminho.'], 403);
            }
            $absPath = media_rel_to_abs($SITE_ROOT, $relPath);
            if (!is_file($absPath) || !media_verify_inside_root($SITE_ROOT, $absPath, true)) {
                media_send_json(['sucesso' => false, 'erro' => 'Arquivo não encontrado.'], 404);
            }
            $ext = strtolower(pathinfo($absPath, PATHINFO_EXTENSION));
            if (media_get_category($ext, $IMAGE_EXTS, $AUDIO_EXTS, $PDF_EXTS) === null) {
                media_send_json(['sucesso' => false, 'erro' => 'Tipo de arquivo não suportado.'], 403);
            }
            $downloadName = str_replace(['"', "\r", "\n"], '', basename($absPath));
            header('Content-Type: ' . media_guess_mime($ext));
            header('Content-Disposition: attachment; filename="' . $downloadName . '"');
            header('Content-Length: ' . filesize($absPath));
            readfile($absPath);
            exit;

        case 'upload':
            if ($method !== 'POST') {
                media_send_json(['sucesso' => false, 'erro' => 'Método não permitido.'], 405);
            }
            media_require_auth(true);

            $rawFolder = isset($_POST['folder']) ? (string)$_POST['folder'] : 'assets/img';
            $folderRel = media_normalize_rel_path($rawFolder);
            if ($folderRel === null || !media_is_in_managed_roots($folderRel, $MANAGED_ROOTS)) {
                media_send_json(['sucesso' => false, 'erro' => 'Pasta de destino inválida ou não permitida.'], 400);
            }

            $folderAbs = media_rel_to_abs($SITE_ROOT, $folderRel);
            if (!is_dir($folderAbs)) {
                if (!@mkdir($folderAbs, 0755, true) && !is_dir($folderAbs)) {
                    media_send_json(['sucesso' => false, 'erro' => 'Não foi possível criar a pasta de destino no servidor. Verifique as permissões da pasta assets/.'], 500);
                }
            }
            if (!media_verify_inside_root($SITE_ROOT, $folderAbs, true)) {
                media_send_json(['sucesso' => false, 'erro' => 'Pasta de destino fora da raiz permitida.'], 403);
            }
            $writeCheck = media_probe_dir_writable($folderAbs);
            if (!$writeCheck['writable']) {
                $detailSuffix = $writeCheck['detail'] !== '' ? " ({$writeCheck['detail']})" : '';
                media_send_json(['sucesso' => false, 'erro' => "A pasta \"{$folderRel}\" não tem permissão de escrita no servidor.{$detailSuffix}"], 500);
            }

            $overwrite = !empty($_POST['overwrite']) && ($_POST['overwrite'] === '1' || $_POST['overwrite'] === 'true');
            $expectedCategory = isset($_POST['expectedCategory']) ? trim((string)$_POST['expectedCategory']) : '';

            $rawFiles = [];
            if (isset($_FILES['files'])) {
                $rawFiles = media_normalize_files_array($_FILES['files']);
            } elseif (isset($_FILES['file'])) {
                $rawFiles = media_normalize_files_array($_FILES['file']);
            }

            if (empty($rawFiles)) {
                media_send_json(['sucesso' => false, 'erro' => 'Nenhum arquivo recebido. Verifique também o limite post_max_size do servidor.'], 400);
            }

            $uploaded = [];
            $errors = [];

            foreach ($rawFiles as $f) {
                $origName = $f['name'];
                if ($f['error'] !== UPLOAD_ERR_OK) {
                    $errors[] = "{$origName}: " . media_upload_error_message($f['error']);
                    continue;
                }

                $sanitized = media_sanitize_filename($origName);
                $ext = $sanitized['ext'];
                $category = media_get_category($ext, $IMAGE_EXTS, $AUDIO_EXTS, $PDF_EXTS);
                if ($category === null) {
                    $errors[] = "{$origName}: formato \".{$ext}\" não permitido. Use imagens (PNG, JPG, WEBP, GIF, SVG, ICO), áudios (OGG, OPUS, MP3, M4A, WAV, AAC, WEBM, MP4) ou PDF.";
                    continue;
                }
                if ($expectedCategory !== '' && $category !== $expectedCategory) {
                    $expectedLabels = [
                        'image' => 'imagem',
                        'audio' => 'áudio',
                        'pdf' => 'PDF',
                    ];
                    $expectedLabel = $expectedLabels[$expectedCategory] ?? $expectedCategory;
                    $errors[] = "{$origName}: este campo espera um arquivo de {$expectedLabel}.";
                    continue;
                }

                $valErr = media_validate_uploaded_file($f['tmp_name'], $ext, $category, $f['size'], $MAX_APP_UPLOAD_BYTES);
                if ($valErr !== null) {
                    $errors[] = "{$origName}: {$valErr}";
                    continue;
                }

                $finalFilename = $sanitized['filename'];
                $destAbs = $folderAbs . DIRECTORY_SEPARATOR . $finalFilename;
                if (!$overwrite && file_exists($destAbs)) {
                    $suffix = 1;
                    do {
                        $finalFilename = $sanitized['base'] . '_' . $suffix . '.' . $ext;
                        $destAbs = $folderAbs . DIRECTORY_SEPARATOR . $finalFilename;
                        $suffix++;
                    } while (file_exists($destAbs) && $suffix < 1000);
                }

                if (!@move_uploaded_file($f['tmp_name'], $destAbs)) {
                    if (!@rename($f['tmp_name'], $destAbs)) {
                        $errors[] = "{$origName}: falha ao salvar o arquivo na pasta \"{$folderRel}\".";
                        continue;
                    }
                }
                @chmod($destAbs, 0644);

                $destRel = $folderRel . '/' . $finalFilename;
                $rec = media_build_file_record(
                    $SITE_ROOT,
                    $destRel,
                    $MANAGED_ROOTS,
                    $ROOT_ICON_FILES,
                    $IMAGE_EXTS,
                    $AUDIO_EXTS,
                    $PDF_EXTS
                );
                if ($rec !== null) {
                    $uploaded[] = $rec;
                }
            }

            if (empty($uploaded)) {
                media_send_json([
                    'sucesso' => false,
                    'erro' => !empty($errors) ? implode(' | ', $errors) : 'Nenhum arquivo pôde ser salvo.',
                    'erros' => $errors,
                ], 400);
            }

            $countOk = count($uploaded);
            $msg = $countOk === 1
                ? "Arquivo \"{$uploaded[0]['name']}\" enviado com sucesso para {$folderRel}!"
                : "{$countOk} arquivos enviados com sucesso para {$folderRel}!";

            media_send_json([
                'sucesso' => true,
                'mensagem' => $msg,
                'uploaded' => $uploaded,
                'erros' => $errors,
            ]);
            break;

        case 'replace':
            if ($method !== 'POST') {
                media_send_json(['sucesso' => false, 'erro' => 'Método não permitido.'], 405);
            }
            media_require_auth(true);

            $rawTarget = isset($_POST['targetPath']) ? (string)$_POST['targetPath'] : '';
            $targetRel = media_normalize_rel_path($rawTarget);
            if ($targetRel === null) {
                media_send_json(['sucesso' => false, 'erro' => 'Caminho do arquivo alvo inválido.'], 400);
            }

            $isRootIcon = in_array($targetRel, $ROOT_ICON_FILES, true);
            $isManaged = media_is_in_managed_roots($targetRel, $MANAGED_ROOTS);
            if (!$isManaged && !$isRootIcon) {
                media_send_json(['sucesso' => false, 'erro' => 'Não é permitido substituir este arquivo.'], 403);
            }

            $targetAbs = media_rel_to_abs($SITE_ROOT, $targetRel);
            if (!is_file($targetAbs) || !media_verify_inside_root($SITE_ROOT, $targetAbs, true)) {
                media_send_json(['sucesso' => false, 'erro' => 'Arquivo original não encontrado no servidor.'], 404);
            }

            $oldExt = strtolower(pathinfo($targetRel, PATHINFO_EXTENSION));
            $oldCategory = media_get_category($oldExt, $IMAGE_EXTS, $AUDIO_EXTS, $PDF_EXTS);
            if ($oldCategory === null) {
                media_send_json(['sucesso' => false, 'erro' => 'Arquivo alvo não é uma mídia suportada.'], 400);
            }

            if (!isset($_FILES['file'])) {
                media_send_json(['sucesso' => false, 'erro' => 'Nenhum arquivo substituto enviado.'], 400);
            }
            $filesList = media_normalize_files_array($_FILES['file']);
            $f = $filesList[0] ?? null;
            if (!$f || $f['error'] !== UPLOAD_ERR_OK) {
                $errCode = $f ? $f['error'] : UPLOAD_ERR_NO_FILE;
                media_send_json(['sucesso' => false, 'erro' => media_upload_error_message($errCode)], 400);
            }

            $newExt = strtolower(pathinfo($f['name'], PATHINFO_EXTENSION));
            $newCategory = media_get_category($newExt, $IMAGE_EXTS, $AUDIO_EXTS, $PDF_EXTS);
            if ($newCategory === null || $newCategory !== $oldCategory) {
                $catLabels = [
                    'image' => 'uma imagem',
                    'audio' => 'um áudio',
                    'pdf' => 'um PDF',
                ];
                $catLabel = $catLabels[$oldCategory] ?? 'um arquivo';
                media_send_json(['sucesso' => false, 'erro' => "Para substituir este arquivo, envie {$catLabel} compatível."], 400);
            }

            if ($isRootIcon && $newExt !== $oldExt) {
                media_send_json([
                    'sucesso' => false,
                    'erro' => "Para substituir \"{$targetRel}\", envie um arquivo com a mesma extensão (.{$oldExt}).",
                ], 400);
            }

            $valErr = media_validate_uploaded_file($f['tmp_name'], $newExt, $newCategory, $f['size'], $MAX_APP_UPLOAD_BYTES);
            if ($valErr !== null) {
                media_send_json(['sucesso' => false, 'erro' => $valErr], 400);
            }

            $parentDirAbs = dirname($targetAbs);
            if (!is_writable($parentDirAbs) && !is_writable($targetAbs)) {
                media_send_json(['sucesso' => false, 'erro' => 'Sem permissão de escrita no servidor para substituir este arquivo.'], 500);
            }

            $replacedInPlace = ($newExt === $oldExt);
            $newRel = $targetRel;
            $destAbs = $targetAbs;

            if (!$replacedInPlace) {
                $dirRel = dirname($targetRel);
                $baseNoExt = pathinfo($targetRel, PATHINFO_FILENAME);
                $candidateFilename = $baseNoExt . '.' . $newExt;
                $candidateRel = ($dirRel === '.' ? '' : $dirRel . '/') . $candidateFilename;
                $candidateAbs = media_rel_to_abs($SITE_ROOT, $candidateRel);
                if (file_exists($candidateAbs) && $candidateAbs !== $targetAbs) {
                    $suffix = 1;
                    do {
                        $candidateFilename = $baseNoExt . '_' . $suffix . '.' . $newExt;
                        $candidateRel = ($dirRel === '.' ? '' : $dirRel . '/') . $candidateFilename;
                        $candidateAbs = media_rel_to_abs($SITE_ROOT, $candidateRel);
                        $suffix++;
                    } while (file_exists($candidateAbs) && $suffix < 1000);
                }
                $newRel = $candidateRel;
                $destAbs = $candidateAbs;
            }

            if (!@move_uploaded_file($f['tmp_name'], $destAbs)) {
                if (!@rename($f['tmp_name'], $destAbs)) {
                    media_send_json(['sucesso' => false, 'erro' => 'Falha ao gravar o novo arquivo no servidor.'], 500);
                }
            }
            @chmod($destAbs, 0644);
            @touch($destAbs);

            if (!$replacedInPlace && is_file($targetAbs) && $destAbs !== $targetAbs) {
                @unlink($targetAbs);
            }

            $rec = media_build_file_record(
                $SITE_ROOT,
                $newRel,
                $MANAGED_ROOTS,
                $ROOT_ICON_FILES,
                $IMAGE_EXTS,
                $AUDIO_EXTS,
                $PDF_EXTS
            );

            media_send_json([
                'sucesso' => true,
                'oldPath' => $targetRel,
                'newPath' => $newRel,
                'replacedInPlace' => $replacedInPlace,
                'file' => $rec,
                'mensagem' => $replacedInPlace
                    ? "Arquivo \"{$targetRel}\" substituído com sucesso!"
                    : "Arquivo substituído e atualizado de \"{$targetRel}\" para \"{$newRel}\"!",
            ]);
            break;

        case 'rename':
            if ($method !== 'POST') {
                media_send_json(['sucesso' => false, 'erro' => 'Método não permitido.'], 405);
            }
            media_require_auth(true);

            $body = media_read_json_body();
            $oldRel = media_normalize_rel_path(isset($body['path']) ? (string)$body['path'] : '');
            if ($oldRel === null || !media_is_in_managed_roots($oldRel, $MANAGED_ROOTS)) {
                media_send_json(['sucesso' => false, 'erro' => 'Arquivo de origem inválido ou protegido contra renomeação.'], 400);
            }

            $oldAbs = media_rel_to_abs($SITE_ROOT, $oldRel);
            if (!is_file($oldAbs) || !media_verify_inside_root($SITE_ROOT, $oldAbs, true)) {
                media_send_json(['sucesso' => false, 'erro' => 'Arquivo original não encontrado.'], 404);
            }

            $oldExt = strtolower(pathinfo($oldRel, PATHINFO_EXTENSION));
            $oldCategory = media_get_category($oldExt, $IMAGE_EXTS, $AUDIO_EXTS, $PDF_EXTS);
            if ($oldCategory === null) {
                media_send_json(['sucesso' => false, 'erro' => 'Este tipo de arquivo não é gerenciado.'], 400);
            }

            $targetFolderRaw = isset($body['targetFolder']) && is_string($body['targetFolder']) && trim($body['targetFolder']) !== ''
                ? trim($body['targetFolder'])
                : dirname($oldRel);
            $targetFolderRel = media_normalize_rel_path($targetFolderRaw);
            if ($targetFolderRel === null || !media_is_in_managed_roots($targetFolderRel, $MANAGED_ROOTS)) {
                media_send_json(['sucesso' => false, 'erro' => 'Pasta de destino inválida.'], 400);
            }

            $newNameRaw = isset($body['newName']) && is_string($body['newName']) && trim($body['newName']) !== ''
                ? trim($body['newName'])
                : basename($oldRel);
            $sanitized = media_sanitize_filename($newNameRaw, $oldExt);
            $newFilename = $sanitized['filename'];

            $newRel = $targetFolderRel . '/' . $newFilename;
            if ($newRel === $oldRel) {
                $rec = media_build_file_record(
                    $SITE_ROOT,
                    $oldRel,
                    $MANAGED_ROOTS,
                    $ROOT_ICON_FILES,
                    $IMAGE_EXTS,
                    $AUDIO_EXTS,
                    $PDF_EXTS
                );
                media_send_json([
                    'sucesso' => true,
                    'oldPath' => $oldRel,
                    'newPath' => $newRel,
                    'file' => $rec,
                    'mensagem' => 'Nenhuma alteração no caminho do arquivo.',
                ]);
            }

            $targetFolderAbs = media_rel_to_abs($SITE_ROOT, $targetFolderRel);
            if (!is_dir($targetFolderAbs)) {
                if (!@mkdir($targetFolderAbs, 0755, true) && !is_dir($targetFolderAbs)) {
                    media_send_json(['sucesso' => false, 'erro' => 'Não foi possível criar a pasta de destino.'], 500);
                }
            }
            if (!media_verify_inside_root($SITE_ROOT, $targetFolderAbs, true)) {
                media_send_json(['sucesso' => false, 'erro' => 'Pasta de destino inválida.'], 403);
            }

            $newAbs = $targetFolderAbs . DIRECTORY_SEPARATOR . $newFilename;
            if (file_exists($newAbs)) {
                media_send_json(['sucesso' => false, 'erro' => "Já existe um arquivo em \"{$newRel}\". Escolha outro nome."], 409);
            }

            if (!@rename($oldAbs, $newAbs)) {
                media_send_json(['sucesso' => false, 'erro' => 'Não foi possível renomear/mover o arquivo. Verifique as permissões no servidor.'], 500);
            }

            $rec = media_build_file_record(
                $SITE_ROOT,
                $newRel,
                $MANAGED_ROOTS,
                $ROOT_ICON_FILES,
                $IMAGE_EXTS,
                $AUDIO_EXTS,
                $PDF_EXTS
            );

            media_send_json([
                'sucesso' => true,
                'oldPath' => $oldRel,
                'newPath' => $newRel,
                'file' => $rec,
                'mensagem' => "Arquivo movido/renomeado para \"{$newRel}\"!",
            ]);
            break;

        case 'delete':
            if ($method !== 'POST') {
                media_send_json(['sucesso' => false, 'erro' => 'Método não permitido.'], 405);
            }
            media_require_auth(true);

            $body = media_read_json_body();
            $relPath = media_normalize_rel_path(isset($body['path']) ? (string)$body['path'] : '');
            if ($relPath === null) {
                media_send_json(['sucesso' => false, 'erro' => 'Caminho de arquivo inválido.'], 400);
            }
            if (in_array($relPath, $ROOT_ICON_FILES, true)) {
                media_send_json(['sucesso' => false, 'erro' => 'Os ícones principais da raiz (favicon/app icons) não podem ser excluídos — use "Substituir" para alterá-los.'], 403);
            }
            if (!media_is_in_managed_roots($relPath, $MANAGED_ROOTS)) {
                media_send_json(['sucesso' => false, 'erro' => 'Exclusão não permitida para este caminho.'], 403);
            }

            $absPath = media_rel_to_abs($SITE_ROOT, $relPath);
            if (!is_file($absPath) || !media_verify_inside_root($SITE_ROOT, $absPath, true)) {
                media_send_json(['sucesso' => false, 'erro' => 'Arquivo não encontrado no servidor.'], 404);
            }

            $ext = strtolower(pathinfo($relPath, PATHINFO_EXTENSION));
            if (media_get_category($ext, $IMAGE_EXTS, $AUDIO_EXTS, $PDF_EXTS) === null) {
                media_send_json(['sucesso' => false, 'erro' => 'Este tipo de arquivo não pode ser excluído por esta API.'], 403);
            }

            if (!@unlink($absPath)) {
                media_send_json(['sucesso' => false, 'erro' => 'Não foi possível excluir o arquivo. Verifique as permissões no servidor.'], 500);
            }

            media_send_json([
                'sucesso' => true,
                'deletedPath' => $relPath,
                'mensagem' => "Arquivo \"{$relPath}\" excluído com sucesso!",
            ]);
            break;

        case 'mkdir':
            if ($method !== 'POST') {
                media_send_json(['sucesso' => false, 'erro' => 'Método não permitido.'], 405);
            }
            media_require_auth(true);

            $body = media_read_json_body();
            $parentRaw = isset($body['parentFolder']) ? (string)$body['parentFolder'] : '';
            $folderNameRaw = isset($body['folderName']) ? (string)$body['folderName'] : '';

            $parentRel = media_normalize_rel_path($parentRaw);
            if ($parentRel === null || !media_is_in_managed_roots($parentRel, $MANAGED_ROOTS)) {
                media_send_json(['sucesso' => false, 'erro' => 'Pasta pai inválida.'], 400);
            }

            $segment = media_sanitize_folder_segment($folderNameRaw);
            if ($segment === '') {
                media_send_json(['sucesso' => false, 'erro' => 'Informe um nome válido para a nova pasta (letras, números, hífen ou sublinhado).'], 400);
            }

            $newFolderRel = $parentRel . '/' . $segment;
            $parentAbs = media_rel_to_abs($SITE_ROOT, $parentRel);
            if (!is_dir($parentAbs) && in_array($parentRel, $MANAGED_ROOTS, true)) {
                @mkdir($parentAbs, 0755, true);
            }
            if (!is_dir($parentAbs) || !media_verify_inside_root($SITE_ROOT, $parentAbs, true)) {
                media_send_json(['sucesso' => false, 'erro' => 'Pasta pai não encontrada.'], 404);
            }

            $newFolderAbs = $parentAbs . DIRECTORY_SEPARATOR . $segment;
            if (file_exists($newFolderAbs)) {
                media_send_json(['sucesso' => false, 'erro' => "A pasta \"{$newFolderRel}\" já existe."], 409);
            }

            if (!@mkdir($newFolderAbs, 0755, false)) {
                media_send_json(['sucesso' => false, 'erro' => 'Não foi possível criar a pasta. Verifique as permissões no servidor.'], 500);
            }

            media_send_json([
                'sucesso' => true,
                'folder' => $newFolderRel,
                'mensagem' => "Pasta \"{$newFolderRel}\" criada com sucesso!",
            ]);
            break;

        case 'rmdir':
            if ($method !== 'POST') {
                media_send_json(['sucesso' => false, 'erro' => 'Método não permitido.'], 405);
            }
            media_require_auth(true);

            $body = media_read_json_body();
            $folderRel = media_normalize_rel_path(isset($body['folder']) ? (string)$body['folder'] : '');
            if ($folderRel === null || !media_is_in_managed_roots($folderRel, $MANAGED_ROOTS)) {
                media_send_json(['sucesso' => false, 'erro' => 'Pasta inválida.'], 400);
            }
            if (in_array($folderRel, $MANAGED_ROOTS, true)) {
                media_send_json(['sucesso' => false, 'erro' => 'Não é permitido excluir uma pasta raiz do site.'], 403);
            }

            $folderAbs = media_rel_to_abs($SITE_ROOT, $folderRel);
            if (!is_dir($folderAbs) || !media_verify_inside_root($SITE_ROOT, $folderAbs, true)) {
                media_send_json(['sucesso' => false, 'erro' => 'Pasta não encontrada.'], 404);
            }

            $entries = @scandir($folderAbs);
            if (is_array($entries)) {
                foreach ($entries as $entry) {
                    if ($entry === '.' || $entry === '..' || $entry === '.DS_Store') {
                        continue;
                    }
                    media_send_json(['sucesso' => false, 'erro' => 'A pasta precisa estar vazia antes de ser removida.'], 409);
                }
                if (is_file($folderAbs . DIRECTORY_SEPARATOR . '.DS_Store')) {
                    @unlink($folderAbs . DIRECTORY_SEPARATOR . '.DS_Store');
                }
            }

            if (!@rmdir($folderAbs)) {
                media_send_json(['sucesso' => false, 'erro' => 'Não foi possível remover a pasta no servidor.'], 500);
            }

            media_send_json([
                'sucesso' => true,
                'deletedFolder' => $folderRel,
                'mensagem' => "Pasta \"{$folderRel}\" removida com sucesso!",
            ]);
            break;

        default:
            media_send_json(['sucesso' => false, 'erro' => 'Ação desconhecida.'], 404);
    }
} catch (Throwable $e) {
    media_send_json([
        'sucesso' => false,
        'erro' => $e->getMessage(),
    ], 500);
}
