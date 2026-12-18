# Painel Administrativo — Conectados na Verdade (MySQL)

Este painel gerencia todas as informações do site **Conectados na Verdade** diretamente no banco de dados **MySQL**, com **salvamento transacional** em tabelas relacionais e **histórico completo de versões** para restauração.

---

## 🗄️ Arquitetura no Banco de Dados (MySQL)

- **Tabelas relacionais:** `site_configuracao`, `professores`, `materias`, `ofertas`, `materiais`, `turmas`, `depoimentos`, `series`, `plano_valores_itens`, `site_programas`
- **Histórico & Backups:** `site_versoes` (cada salvamento gera uma nova versão numerada imutável)
- **Autenticação do Painel:** `admin_auth` (hash seguro via `password_hash`)
- **Scripts SQL versionados no Git:** `database/migrations/` e `database/seed_initial_data.sql` (para importação direta via **phpMyAdmin**)
- **Leitura no Site Público:** todas as páginas leem diretamente do MySQL via `api/site-data.php?action=latest` (sem fallback para arquivos JSON).

---

## 🚀 Implantação no Servidor (PHP 7.4+ + MySQL)

### 1. Subir os arquivos do projeto
Envie os arquivos do site para a hospedagem, incluindo a pasta `api/` (a pasta `database/` fica no Git para rodar via phpMyAdmin e **não precisa** ser publicada no servidor web).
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

> **Segurança:** `api/db-config.php` está no `.gitignore` (nunca vai para o Git).

### 3. Aplicar schema e migrações via phpMyAdmin
1. No **phpMyAdmin**, importe `database/migrations/001_initial_schema.sql`.
2. Em seguida, importe `database/seed_initial_data.sql` (já inclui todas as correções de consistência).
3. Para futuras evoluções do schema, adicione novos scripts SQL em `database/migrations/` no Git e importe pelo phpMyAdmin.

---

## 🔄 Histórico, Backups e Restauração

Na aba **💾 Histórico & Backups**:
- Veja todas as versões gravadas na tabela `site_versoes` (`v1`, `v2`, ...), com data/hora, quantidades e observação.
- Clique em **🔄 Restaurar esta versão** para republicar uma versão anterior — todas as tabelas relacionais são atualizadas atomicamente e uma nova versão é registrada no topo do histórico sem apagar as anteriores.

---

## 🗂️ Gerenciador de Arquivos & Mídia (Áudios, Imagens e PDFs)

Na aba **🗂️ Arquivos & Mídia** (via `api/media.php`):
- **Pastas gerenciadas:** `assets/img`, `assets/icons`, `assets/audio` (incluindo `turmas/` e `depoimentos/`), `assets/depoimentos`, `assets/materiais` (PDFs de materiais didáticos) e os ícones da raiz do site (`favicon.ico`, `apple-touch-icon.png`, etc.).
- **Upload múltiplo (arrastar e soltar):** envie imagens (`PNG, JPG, WEBP, GIF, SVG, ICO`), áudios (`OGG, OPUS, MP3, M4A, WAV, AAC, WEBM, MP4`) e documentos (`PDF`) diretamente para qualquer pasta, ou crie novas subpastas.
- **Substituir arquivo no local:** atualize fotos, logos, áudios ou PDFs mantendo o mesmo caminho sem quebrar links no site.
- **Renomear / Mover com atualização automática:** ao renomear ou mover um arquivo, os vínculos em Professores, Turmas, Depoimentos e Materiais Didáticos no painel são atualizados automaticamente (basta clicar em **Salvar Alterações** para publicar no MySQL).
- **Seletor integrado:** os formulários de **Turmas**, **Professores**, **Depoimentos** e **Materiais Didáticos** (com suporte a **múltiplos PDFs e/ou links** por material, com título opcional e reordenação) possuem botões de envio/seleção com prévia ao vivo.
- **Permissão no servidor:** certifique-se de que a pasta `assets/` (e subpastas) tenha permissão de escrita pelo usuário do PHP/servidor web.

---

## 🔒 Proteção por Senha

- **Autenticação no Servidor:** `api/site-data.php` valida a senha no servidor contra a tabela `admin_auth`, cria sessão segura (`HttpOnly` / `SameSite=Lax`) e exige token CSRF para salvar, restaurar ou alterar a senha.
- **Alterar a Senha:** Na aba **⚙️ Configurações & PIX**, use o bloco **"Segurança & Senha de Acesso"**. A nova senha é salva com `password_hash()` no MySQL (`admin_auth`).
- **Bloqueio Manual:** Clique em **"🔒 Bloquear / Sair"** no menu lateral para encerrar a sessão imediatamente.
