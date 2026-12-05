<?php
/**
 * Modelo de configuração do banco de dados MySQL.
 *
 * INSTRUÇÕES NO SERVIDOR:
 * 1. Copie este arquivo para `api/db-config.php` diretamente no servidor.
 * 2. Preencha as credenciais reais do seu MySQL.
 * 3. O arquivo `api/db-config.php` está no .gitignore e bloqueado no api/.htaccess
 *    para nunca vazar no Git nem ficar acessível pela web.
 *
 * Alternativamente, você pode definir variáveis de ambiente no servidor:
 *   CNV_DB_HOST, CNV_DB_PORT, CNV_DB_NAME, CNV_DB_USER, CNV_DB_PASS
 */

declare(strict_types=1);

return [
    'host' => '127.0.0.1',
    'port' => 3306,
    'database' => 'conectados_na_verdade',
    'username' => 'SEU_USUARIO_MYSQL',
    'password' => 'SUA_SENHA_MYSQL',
    'charset' => 'utf8mb4',
    // Opcional: habilite SSL se o provedor MySQL exigir conexão criptografada
    // 'ssl_ca' => '/caminho/para/ca.pem',
];
