# Painel Administrativo — Conectados na Verdade (MySQL)

Este painel gerencia todas as informações do site **Conectados na Verdade** diretamente no banco de dados **MySQL**, com **salvamento transacional** em tabelas relacionais e **histórico completo de versões** para restauração.

---

## 🗄️ Arquitetura no Banco de Dados (MySQL)

- **Tabelas relacionais:** `site_configuracao`, `professores`, `materias`, `ofertas`, `materiais`, `turmas`, `depoimentos`, `series`, `plano_valores_itens`, `site_programas`
- **Histórico & Backups:** `site_versoes` (cada salvamento gera uma nova versão numerada imutável)
- **Autenticação do Painel:** `admin_auth` (hash seguro via `password_hash`)
- **Controle de Migrações:** `schema_migrations` (gerenciado no Git em `database/migrations/`)
- **Leitura no Site Público:** todas as páginas leem diretamente do MySQL via `api/site-data.php?action=latest` (sem fallback para arquivos JSON).

---

## 🚀 Implantação no Servidor (PHP 7.4+ + MySQL)

### 1. Subir os arquivos do projeto
Envie o projeto para a hospedagem, incluindo as pastas `api/` e `database/`.
Verifique que a extensão PHP **`pdo_mysql`** está ativa.

### 2. Configurar as credenciais do MySQL diretamente no servidor
Na pasta `api/` do servidor, copie `api/db-config.example.php` para **`api/db-config.php`** e preencha suas credenciais reais:

```php
<?php
return [
    'host' => 'localhost',
    'port' => 3306,
    'database' => 'NOME_DO_BANCO',
    'username' => 'USUARIO_MYSQL',
    'password' => 'SENHA_MYSQL',
    'charset' => 'utf8mb4',
];
```

> **Segurança:** `api/db-config.php` está no `.gitignore` (nunca vai para o Git) e bloqueado para acesso externo via `api/.htaccess`. A pasta `database/` também está bloqueada para acesso web em `database/.htaccess`.
> Como alternativa ao arquivo, você também pode configurar as variáveis de ambiente `CNV_DB_HOST`, `CNV_DB_PORT`, `CNV_DB_NAME`, `CNV_DB_USER` e `CNV_DB_PASS`.

### 3. Executar as migrações iniciais (criação das tabelas + carga dos dados)

Escolha **uma** das três formas abaixo:

- **Opção A — Pelo próprio Painel Admin (sem precisar de SSH):**
  1. Acesse `https://seudominio.com.br/admin.html` e faça login.
  2. Um aviso de **Migrações pendentes no MySQL** aparecerá no topo do painel.
  3. Clique em **"🚀 Executar Migrações Agora"** — as tabelas serão criadas e os dados iniciais de `database/seed_initial_data.sql` serão importados automaticamente como `v1`.

- **Opção B — Via SSH / Terminal no servidor:**
  ```bash
  php database/migrate.php --status
  php database/migrate.php
  ```

- **Opção C — Via phpMyAdmin (importação SQL manual):**
  1. Importe `database/migrations/001_initial_schema.sql`.
  2. Importe `database/seed_initial_data.sql`.

---

## 🔄 Histórico, Backups e Restauração

Na aba **💾 Histórico & Backups**:
- Veja todas as versões gravadas na tabela `site_versoes` (`v1`, `v2`, ...), com data/hora, tamanho e observação.
- Clique em **📥 Baixar** para exportar o JSON de qualquer versão específica.
- Clique em **🔄 Restaurar esta versão** para republicar uma versão anterior — todas as tabelas relacionais são atualizadas atomicamente e uma nova versão é registrada no topo do histórico sem apagar as anteriores.

---

## 🔒 Proteção por Senha

- **Autenticação no Servidor:** `api/site-data.php` valida a senha no servidor contra a tabela `admin_auth`, cria sessão segura (`HttpOnly` / `SameSite=Lax`) e exige token CSRF para salvar, restaurar, rodar migrações ou alterar a senha.
- **Alterar a Senha:** Na aba **⚙️ Configurações & PIX**, use o bloco **"Segurança & Senha de Acesso"**. A nova senha é salva com `password_hash()` no MySQL (`admin_auth`).
- **Bloqueio Manual:** Clique em **"🔒 Bloquear / Sair"** no menu lateral para encerrar a sessão imediatamente.

---

## 🧩 Novas Migrações Futuras (via Git)

Para evoluir o schema no futuro:
1. Adicione um novo arquivo numerado em `database/migrations/` (ex.: `003_adicionar_matriculas.sql` ou `003_ajustar_dados.php`).
2. Faça commit/push no Git e publique no servidor.
3. Execute `php database/migrate.php` no servidor ou clique em **"Executar Migrações Agora"** no painel admin autenticado.
