# Painel Administrativo — Conectados na Verdade

Este painel permite gerenciar e atualizar todas as informações do site **Conectados na Verdade** de forma visual, com **salvamento automático no servidor** e **versionamento completo** dos arquivos JSON.

---

## 🌐 Como Funciona no Site Hospedado (PHP)

1. Publique os arquivos do projeto na hospedagem (incluindo as pastas `api/` e `assets/data/versions/`).
2. Garanta que o PHP (7.4+) tenha permissão de escrita nas pastas:
   - `assets/data/`
   - `assets/data/versions/`
   - `api/` *(para salvar a senha personalizada quando alterada pelo painel)*
3. Acesse `https://seudominio.com.br/admin.html` (ou `https://seudominio.com.br/admin/`).
4. Digite a senha do administrador (a validação acontece no servidor via sessão PHP).
5. Faça as edições desejadas e clique em **"💾 Salvar Alterações"**:
   - Uma nova versão imutável é gravada automaticamente em `assets/data/versions/site-data.vXXXX_AAAAMMDD_HHMMSS.json`.
   - O ponteiro `assets/data/latest.json` é atualizado automaticamente para apontar para essa nova versão.
   - Todas as páginas do site passam a ler a última versão imediatamente (sem problemas de cache antigo).
   - Nenhuma versão anterior é apagada.

---

## 🔄 Histórico e Restauração de Versões

Na aba **💾 Histórico & Backups**:
- Veja todas as versões salvas no servidor, com número (`v1`, `v2`, ...), data/hora, tamanho e observação.
- A versão em uso aparece marcada como **● Versão Atual no Site**.
- Clique em **📥 Baixar** para baixar o JSON de qualquer versão específica.
- Clique em **🔄 Restaurar esta versão** para reativar uma versão anterior — o sistema cria uma nova versão no topo do histórico com os dados restaurados, preservando todo o histórico sem perdas.

---

## 🔒 Proteção por Senha

- **Autenticação no Servidor:** No site hospedado em PHP, o login valida a senha no servidor (`api/site-data.php`), cria uma sessão segura (`HttpOnly` / `SameSite=Lax`) e exige token CSRF para salvar, restaurar ou alterar a senha.
- **Como Alterar a Senha:** Na aba **⚙️ Configurações & PIX**, use o bloco **"Segurança & Senha de Acesso"**. A nova senha é salva com hash seguro (`password_hash`) em `api/auth-store.php` (bloqueado para acesso externo via `.htaccess`).
- **Bloqueio Manual:** Clique em **"🔒 Bloquear / Sair"** no menu lateral para encerrar a sessão imediatamente.

---

## 🖥️ Uso Local (Desenvolvimento)

- **Servidor Local (Python):** Execute `./iniciar_admin.sh` ou dê duplo-clique em [`iniciar_admin.command`](file:///Users/erickmaziero/Documents/conectados_na_verdade/iniciar_admin.command). O servidor local usa o mesmo esquema de versões (`assets/data/versions/` e `assets/data/latest.json`).
- **Modo Offline (sem servidor):** Caso abra `admin.html` diretamente pelo arquivo (`file://`), o painel continua funcionando com abertura/gravação direta no disco ou download do JSON.
