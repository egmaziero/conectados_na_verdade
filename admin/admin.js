/**
 * CONECTADOS NA VERDADE - PAINEL ADMINISTRATIVO (100% PURO JS / STANDALONE & API)
 * Funciona diretamente no navegador (sem necessidade de Python) e também com o servidor local.
 */

(() => {
  // Descobre a raiz do site a partir do caminho de admin/admin.js (funciona em /admin.html, /admin/ ou subpastas)
  const adminScriptEl =
    document.currentScript ||
    document.querySelector('script[src*="admin.js"]');
  let SITE_ROOT_URL = '';
  if (adminScriptEl && adminScriptEl.src) {
    try {
      SITE_ROOT_URL = new URL('../', adminScriptEl.src).href;
    } catch (e) {
      SITE_ROOT_URL = '';
    }
  }
  const PHP_API_URL = `${SITE_ROOT_URL}api/site-data.php`;
  const DATA_DIR_URL = `${SITE_ROOT_URL}assets/data/`;

  // Estado global da aplicação
  const state = {
    data: null,
    fileHandle: null,
    loadedFileName: 'site-data.json',
    serverMode: 'local', // 'php' | 'python' | 'local'
    storage: 'local', // 'mysql' | 'json' | 'local'
    dbConnected: false,
    dbError: null,
    migrationsPending: 0,
    serverAuthenticated: false,
    serverWritable: true,
    csrfToken: null,
    currentVersion: null,
    hasUnsavedChanges: false,
    activeTab: 'dashboard',
    filterTurmas: { search: '', oferta: '', professor: '', status: '' },
    filterProfessores: { search: '', status: '' },
    filterDepoimentos: { search: '', professor: '', tipo: '' },
    editingTurmaIndex: null,
    editingProfIndex: null,
    editingDepoimentoIndex: null,
    editingMateriaIndex: null,
    editingOfertaIndex: null,
    editingMaterialIndex: null,
    editingPlanoItemIndex: null
  };

  // Nomes dos dias da semana (ISO: 1=Segunda, 7/0=Domingo)
  const DIAS_MAP = {
    1: 'Seg',
    2: 'Ter',
    3: 'Qua',
    4: 'Qui',
    5: 'Sex',
    6: 'Sáb',
    0: 'Dom',
    7: 'Dom'
  };

  // Utilitários de Formatação
  const utils = {
    formatMoney(cents) {
      if (cents == null || isNaN(cents)) return 'R$ 0,00';
      return (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    },

    parseMoney(str) {
      if (typeof str === 'number') return Math.round(str * 100);
      if (!str) return 0;
      const clean = str.toString().replace(/[R$\s.]/g, '').replace(',', '.');
      const val = parseFloat(clean);
      return isNaN(val) ? 0 : Math.round(val * 100);
    },

    formatDias(dias) {
      if (!dias || !dias.length) return 'A combinar';
      const sorted = [...dias].sort();
      if (sorted.length === 4 && sorted[0] === 1 && sorted[1] === 2 && sorted[2] === 3 && sorted[3] === 4) {
        return 'Seg a Qui';
      }
      return sorted.map(d => DIAS_MAP[d] || d).join(', ');
    },

    slugify(text) {
      return text
        .toString()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)+/g, '');
    },

    escapeHtml(str) {
      if (!str) return '';
      return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
    },

    showToast(message, type = 'success') {
      const container = document.getElementById('toast-container');
      if (!container) return;
      const toast = document.createElement('div');
      toast.className = `toast toast-${type}`;
      
      const icons = {
        success: '✓',
        danger: '✕',
        warning: '⚠'
      };

      toast.innerHTML = `
        <span style="font-weight: bold; font-size: 16px;">${icons[type] || 'ℹ'}</span>
        <span>${message}</span>
      `;

      container.appendChild(toast);
      setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transition = 'opacity 0.3s ease';
        setTimeout(() => toast.remove(), 300);
      }, 4000);
    },

    markUnsaved() {
      state.hasUnsavedChanges = true;
      const unsavedBar = document.getElementById('unsaved-bar');
      if (unsavedBar) unsavedBar.classList.add('visible');
      const saveBtn = document.getElementById('btn-save-global');
      if (saveBtn) {
        saveBtn.classList.remove('btn-secondary');
        saveBtn.classList.add('btn-success');
      }
      // Auto-salva rascunho temporário no localStorage
      try {
        if (state.data) {
          localStorage.setItem('conectados_site_data_draft', JSON.stringify(state.data));
        }
      } catch (e) {}
    },

    markSaved() {
      state.hasUnsavedChanges = false;
      const unsavedBar = document.getElementById('unsaved-bar');
      if (unsavedBar) unsavedBar.classList.remove('visible');
      const saveBtn = document.getElementById('btn-save-global');
      if (saveBtn) {
        saveBtn.classList.remove('btn-success');
        saveBtn.classList.add('btn-secondary');
      }
      try {
        localStorage.removeItem('conectados_site_data_draft');
      } catch (e) {}
    }
  };

  // Hash SHA-256 da senha padrão de acesso
  const DEFAULT_PASSWORD_HASH = '6c906a9e40cea00ff2e5fa3c81eb8bc371628edf2e70b499488ed2d6ab1fabf9';
  const LEGACY_WEAK_PASSWORD_HASH = '094e49f9271ae260488daec0774f964dd23f4f31b090dcc8f213e07d561d6c1f';

  async function sha256(message) {
    const msgBuffer = new TextEncoder().encode(message);
    const hashBuffer = await crypto.subtle.digest('SHA-256', msgBuffer);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
  }

  function getStoredPasswordHash() {
    const stored = localStorage.getItem('conectados_admin_pwd_hash');
    if (!stored || stored === LEGACY_WEAK_PASSWORD_HASH) {
      return DEFAULT_PASSWORD_HASH;
    }
    return stored;
  }

  function showLockScreen() {
    const lockScreen = document.getElementById('lock-screen');
    const lockInput = document.getElementById('lock-password');
    if (lockScreen) {
      lockScreen.classList.remove('hidden');
      if (lockInput) {
        lockInput.value = '';
        setTimeout(() => lockInput.focus(), 100);
      }
    }
  }

  function hideLockScreen() {
    const lockScreen = document.getElementById('lock-screen');
    const lockError = document.getElementById('lock-error');
    const lockInput = document.getElementById('lock-password');
    if (lockError) lockError.classList.remove('visible');
    if (lockScreen) lockScreen.classList.add('hidden');
    if (lockInput) lockInput.value = '';
  }

  // Detecta se o painel está rodando em hospedagem PHP, servidor Python local ou modo offline
  async function detectBackend() {
    if (window.location.protocol !== 'file:') {
      // 1. Tenta API PHP (hospedagem)
      try {
        const res = await fetch(`${PHP_API_URL}?action=session&t=${Date.now()}`, {
          credentials: 'same-origin',
          cache: 'no-store'
        });
        const contentType = (res.headers.get('content-type') || '').toLowerCase();
        if (res.ok && contentType.includes('application/json')) {
          const info = await res.json();
          if (info && info.serverMode === 'php') {
            state.serverMode = 'php';
            state.storage = info.storage || 'mysql';
            state.dbConnected = Boolean(info.dbConnected);
            state.dbError = info.dbError || null;
            state.migrationsPending = Number(info.migrationsPending || 0);
            state.serverAuthenticated = Boolean(info.authenticated);
            state.csrfToken = info.csrfToken || null;
            state.currentVersion = info.currentVersion || null;
            state.serverWritable = info.writable !== false;
            return;
          }
        }
      } catch (e) {}

      // 2. Tenta servidor Python local (admin/server.py)
      try {
        const res = await fetch('/api/latest', { cache: 'no-store' });
        const contentType = (res.headers.get('content-type') || '').toLowerCase();
        if (res.ok && contentType.includes('application/json')) {
          const info = await res.json();
          if (info && info.sucesso && info.data) {
            state.serverMode = 'python';
            state.currentVersion = info.version || null;
            state.serverWritable = true;
            return;
          }
        }
      } catch (e) {}
    }

    state.serverMode = 'local';
  }

  // Configuração da Tela de Bloqueio (Autenticação)
  function setupAuth() {
    const lockToggle = document.getElementById('lock-toggle-pwd');
    const lockInput = document.getElementById('lock-password');

    if (state.serverMode === 'php') {
      if (state.serverAuthenticated) {
        hideLockScreen();
      } else {
        showLockScreen();
      }
    } else {
      const isAuthed = sessionStorage.getItem('conectados_auth_session') === 'true';
      if (isAuthed) {
        hideLockScreen();
      } else {
        showLockScreen();
      }
    }

    if (lockToggle && lockInput && !lockToggle.dataset.bound) {
      lockToggle.dataset.bound = '1';
      lockToggle.addEventListener('click', () => {
        if (lockInput.type === 'password') {
          lockInput.type = 'text';
          lockToggle.textContent = '🙈';
        } else {
          lockInput.type = 'password';
          lockToggle.textContent = '👁️';
        }
      });
    }
  }

  async function handleLogin() {
    const lockInput = document.getElementById('lock-password');
    const lockError = document.getElementById('lock-error');
    const lockCard = document.querySelector('.lock-card');
    if (!lockInput) return;

    const typed = lockInput.value;

    // Login autenticado no servidor PHP (hospedagem)
    if (state.serverMode === 'php') {
      try {
        const res = await fetch(`${PHP_API_URL}?action=login`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password: typed })
        });
        const resJson = await res.json().catch(() => ({}));
        if (res.ok && resJson.sucesso) {
          state.serverAuthenticated = true;
          state.csrfToken = resJson.csrfToken || null;
          hideLockScreen();
          utils.showToast('Acesso autorizado no servidor! Bem-vindo(a).', 'success');
          if (state.migrationsPending > 0 && state.dbConnected) {
            renderMigrationBanner();
            utils.showToast(`Existem ${state.migrationsPending} migração(ões) pendente(s) no MySQL.`, 'warning');
          } else if (!state.dbConnected) {
            utils.showToast(
              state.dbError || 'Configure api/db-config.php no servidor para conectar ao MySQL.',
              'warning'
            );
          }
          if (!state.data && state.dbConnected && state.migrationsPending === 0) {
            await loadInitialData();
          } else if (state.activeTab === 'backups') {
            renderBackups();
          }
        } else {
          if (lockError) {
            lockError.textContent = resJson.erro || 'Senha incorreta. Tente novamente.';
            lockError.classList.add('visible');
          }
          if (lockCard) {
            lockCard.classList.add('shake');
            setTimeout(() => lockCard.classList.remove('shake'), 450);
          }
          lockInput.select();
        }
      } catch (err) {
        if (lockError) {
          lockError.textContent = 'Erro de conexão com o servidor ao validar a senha.';
          lockError.classList.add('visible');
        }
      }
      return;
    }

    // Fallback local (Python / file://)
    const hash = await sha256(typed);

    if (hash === getStoredPasswordHash()) {
      sessionStorage.setItem('conectados_auth_session', 'true');
      hideLockScreen();
      utils.showToast('Acesso autorizado! Bem-vindo(a).', 'success');
    } else {
      if (lockError) {
        lockError.textContent = 'Senha incorreta. Tente novamente.';
        lockError.classList.add('visible');
      }
      if (lockCard) {
        lockCard.classList.add('shake');
        setTimeout(() => lockCard.classList.remove('shake'), 450);
      }
      lockInput.select();
    }
  }

  async function handleLogout() {
    if (state.serverMode === 'php') {
      try {
        await fetch(`${PHP_API_URL}?action=logout`, {
          method: 'POST',
          credentials: 'same-origin'
        });
      } catch (e) {}
      state.serverAuthenticated = false;
      state.csrfToken = null;
    }
    sessionStorage.removeItem('conectados_auth_session');
    showLockScreen();
    utils.showToast('Painel bloqueado com sucesso.', 'warning');
  }

  async function handleChangePassword() {
    const currentInput = document.getElementById('pwd-current');
    const newInput = document.getElementById('pwd-new');
    const confirmInput = document.getElementById('pwd-confirm');
    if (!currentInput || !newInput || !confirmInput) return;

    const currentVal = currentInput.value;
    const newVal = newInput.value;
    const confirmVal = confirmInput.value;

    if (!newVal || newVal.length < 8) {
      alert('A nova senha deve ter no mínimo 8 caracteres.');
      newInput.focus();
      return;
    }

    if (newVal !== confirmVal) {
      alert('A nova senha e a confirmação não coincidem.');
      confirmInput.focus();
      return;
    }

    if (state.serverMode === 'php') {
      try {
        const res = await fetch(`${PHP_API_URL}?action=change-password`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            'X-CSRF-Token': state.csrfToken || ''
          },
          body: JSON.stringify({ currentPassword: currentVal, newPassword: newVal })
        });
        const resJson = await res.json().catch(() => ({}));
        if (res.status === 401) {
          state.serverAuthenticated = false;
          showLockScreen();
          utils.showToast('Sessão expirada. Faça login novamente.', 'warning');
          return;
        }
        if (!res.ok || !resJson.sucesso) {
          alert(resJson.erro || 'Não foi possível alterar a senha no servidor.');
          currentInput.focus();
          return;
        }
        currentInput.value = '';
        newInput.value = '';
        confirmInput.value = '';
        utils.showToast(`✅ ${resJson.mensagem || 'Senha atualizada no servidor!'}`, 'success');
      } catch (err) {
        alert(`Erro ao comunicar com o servidor: ${err.message}`);
      }
      return;
    }

    const currentHash = await sha256(currentVal);
    if (currentHash !== getStoredPasswordHash()) {
      alert('A "Senha Atual" digitada está incorreta.');
      currentInput.focus();
      return;
    }

    const newHash = await sha256(newVal);
    localStorage.setItem('conectados_admin_pwd_hash', newHash);

    currentInput.value = '';
    newInput.value = '';
    confirmInput.value = '';

    utils.showToast('✅ Senha de acesso alterada com sucesso!', 'success');
  }

  async function handleResetPassword() {
    if (!confirm('Deseja realmente redefinir a senha de acesso para o padrão inicial?')) {
      return;
    }

    if (state.serverMode === 'php') {
      try {
        const res = await fetch(`${PHP_API_URL}?action=reset-password`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            'X-CSRF-Token': state.csrfToken || ''
          },
          body: JSON.stringify({})
        });
        const resJson = await res.json().catch(() => ({}));
        if (!res.ok || !resJson.sucesso) {
          alert(resJson.erro || 'Não foi possível redefinir a senha no servidor.');
          return;
        }
        const currentInput = document.getElementById('pwd-current');
        const newInput = document.getElementById('pwd-new');
        const confirmInput = document.getElementById('pwd-confirm');
        if (currentInput) currentInput.value = '';
        if (newInput) newInput.value = '';
        if (confirmInput) confirmInput.value = '';
        utils.showToast(resJson.mensagem || 'Senha redefinida para o padrão inicial.', 'success');
      } catch (err) {
        alert(`Erro ao comunicar com o servidor: ${err.message}`);
      }
      return;
    }

    localStorage.removeItem('conectados_admin_pwd_hash');
    const currentInput = document.getElementById('pwd-current');
    const newInput = document.getElementById('pwd-new');
    const confirmInput = document.getElementById('pwd-confirm');
    if (currentInput) currentInput.value = '';
    if (newInput) newInput.value = '';
    if (confirmInput) confirmInput.value = '';
    utils.showToast('Senha redefinida para o padrão inicial.', 'success');
  }

  // Prevenir saída com alterações pendentes
  window.addEventListener('beforeunload', (e) => {
    if (state.hasUnsavedChanges) {
      e.preventDefault();
      e.returnValue = 'Você tem alterações não salvas. Deseja realmente sair?';
    }
  });

  // Inicialização
  async function init() {
    await detectBackend();
    setupAuth();
    setupNavigation();
    setupModals();
    setupGlobalActions();
    setupDragAndDrop();
    await loadInitialData();
  }

  // Exibe banner no topo do painel quando há migrações pendentes ou erro de conexão MySQL
  function renderMigrationBanner() {
    let banner = document.getElementById('mysql-status-banner');
    const main = document.querySelector('.main-content') || document.body;

    if (state.serverMode !== 'php' || (state.dbConnected && state.migrationsPending === 0)) {
      if (banner) banner.remove();
      return;
    }

    if (!banner) {
      banner = document.createElement('div');
      banner.id = 'mysql-status-banner';
      banner.style.cssText =
        'margin: 0 0 16px 0; padding: 14px 18px; border-radius: 10px; border: 1px solid #f59e0b; background: #fffbeb; color: #78350f; display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; font-size: 13.5px;';
      const topbar = main.querySelector('.topbar');
      if (topbar && topbar.nextSibling) {
        main.insertBefore(banner, topbar.nextSibling);
      } else {
        main.prepend(banner);
      }
    }

    if (!state.dbConnected) {
      banner.innerHTML = `
        <div>
          <strong>⚠️ Banco MySQL não conectado:</strong>
          <span>${utils.escapeHtml(state.dbError || 'Configure o arquivo api/db-config.php no servidor com as credenciais do MySQL.')}</span>
        </div>
        <button class="btn btn-secondary btn-sm" onclick="window.location.reload()">🔄 Tentar novamente</button>
      `;
    } else if (state.migrationsPending > 0) {
      banner.innerHTML = `
        <div>
          <strong>🗄️ Migrações pendentes no MySQL (${state.migrationsPending}):</strong>
          <span>Clique para criar/atualizar as tabelas e importar os dados iniciais no banco.</span>
        </div>
        <button class="btn btn-primary btn-sm" id="btn-run-migrations" onclick="app.runMigrations()">🚀 Executar Migrações Agora</button>
      `;
    }
  }

  async function runPendingMigrations() {
    if (state.serverMode !== 'php') return;
    if (!state.serverAuthenticated) {
      showLockScreen();
      return;
    }

    const btn = document.getElementById('btn-run-migrations');
    if (btn) {
      btn.disabled = true;
      btn.textContent = '⏳ Executando migrações...';
    }

    try {
      const res = await fetch(`${PHP_API_URL}?action=migrate`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': state.csrfToken || ''
        },
        body: JSON.stringify({})
      });
      const resJson = await res.json().catch(() => ({}));
      if (res.status === 401) {
        state.serverAuthenticated = false;
        showLockScreen();
        utils.showToast('Sessão expirada. Faça login novamente.', 'warning');
        return;
      }
      if (!res.ok || !resJson.sucesso) {
        throw new Error(resJson.erro || 'Falha ao executar migrações no MySQL.');
      }

      state.migrationsPending = Number(resJson.status?.pending || 0);
      state.serverWritable = state.dbConnected && state.migrationsPending === 0;
      renderMigrationBanner();
      utils.showToast(`✅ ${resJson.mensagem || 'Migrações aplicadas com sucesso!'}`, 'success');
      await loadInitialData();
      if (state.activeTab === 'backups') {
        renderBackups();
      }
    } catch (err) {
      utils.showToast(`Erro ao migrar: ${err.message}`, 'danger');
      if (btn) {
        btn.disabled = false;
        btn.textContent = '🚀 Executar Migrações Agora';
      }
    }
  }

  // Carregamento inicial de dados
  async function loadInitialData() {
    // 1. Hospedagem PHP: carrega exclusivamente do banco de dados MySQL (sem fallback para JSON)
    if (state.serverMode === 'php') {
      renderMigrationBanner();
      if (!state.dbConnected) {
        updateFileStatusUI(null, state.dbError || 'Configure api/db-config.php no servidor para conectar ao MySQL');
        return;
      }
      if (state.migrationsPending > 0) {
        updateFileStatusUI(null, `${state.migrationsPending} migração(ões) pendente(s) no MySQL`);
        return;
      }
      try {
        const res = await fetch(`${PHP_API_URL}?action=latest&t=${Date.now()}`, {
          credentials: 'same-origin',
          cache: 'no-store'
        });
        const payload = await res.json().catch(() => ({}));
        if (res.ok && payload && payload.sucesso && payload.data) {
          state.currentVersion = payload.version || null;
          const label = payload.version
            ? `MySQL • Versão v${payload.version}`
            : 'Banco de Dados MySQL';
          loadJsonData(payload.data, label, null, { silent: !state.serverAuthenticated });
          return;
        }
        const errMsg = (payload && payload.erro) || `Erro HTTP ${res.status} ao carregar dados do MySQL.`;
        updateFileStatusUI(null, errMsg);
        if (state.serverAuthenticated) {
          utils.showToast(errMsg, 'danger');
        }
      } catch (e) {
        const errMsg = `Erro ao consultar o banco de dados MySQL: ${e.message}`;
        updateFileStatusUI(null, errMsg);
        if (state.serverAuthenticated) {
          utils.showToast(errMsg, 'danger');
        }
      }
      return;
    }

    // 2. Servidor local Python (admin/server.py)
    if (state.serverMode === 'python') {
      try {
        const res = await fetch(`/api/latest?t=${Date.now()}`, { cache: 'no-store' });
        if (res.ok) {
          const payload = await res.json();
          if (payload && payload.sucesso && payload.data) {
            state.currentVersion = payload.version || null;
            const label = payload.version
              ? `Versão v${payload.version} (${payload.filename})`
              : (payload.filename || 'site-data.json');
            loadJsonData(payload.data, label);
            return;
          }
        }
      } catch (e) {}

      try {
        const res = await fetch('/api/data', { cache: 'no-store' });
        if (res.ok) {
          const json = await res.json();
          loadJsonData(json, 'site-data.json (Servidor Local)');
          return;
        }
      } catch (e) {}
    }

    // 3. Tenta ler latest.json estático e abrir a última versão
    try {
      const manifestRes = await fetch(`${DATA_DIR_URL}latest.json?t=${Date.now()}`, { cache: 'no-store' });
      if (manifestRes.ok) {
        const manifest = await manifestRes.json();
        if (manifest && manifest.file) {
          const dataRes = await fetch(`${DATA_DIR_URL}${manifest.file}`);
          if (dataRes.ok) {
            const json = await dataRes.json();
            state.currentVersion = manifest.version || null;
            const label = manifest.version
              ? `Versão v${manifest.version} (${manifest.filename || manifest.file})`
              : manifest.file;
            loadJsonData(json, label);
            return;
          }
        }
      }
    } catch (e) {}

    // 4. Fallback: fetch direto do JSON padrão
    for (const candidate of ['site-data.json', 'site-data.example.json']) {
      try {
        const res = await fetch(`${DATA_DIR_URL}${candidate}?t=${Date.now()}`, { cache: 'no-store' });
        if (res.ok) {
          const json = await res.json();
          loadJsonData(json, `assets/data/${candidate}`);
          return;
        }
      } catch (e) {}
    }

    // 5. Tenta verificar rascunho anterior no localStorage
    try {
      const saved = localStorage.getItem('conectados_site_data_draft') || localStorage.getItem('conectados_last_saved_data');
      if (saved) {
        const json = JSON.parse(saved);
        loadJsonData(json, 'Rascunho recuperado do navegador');
        utils.showToast('Rascunho anterior recuperado do seu navegador!', 'warning');
        return;
      }
    } catch (e) {}

    // 6. Se não carregou automaticamente (ex: file:// sem permissão de fetch), orienta o usuário
    updateFileStatusUI(null, 'Nenhum arquivo carregado ainda. Abra ou arraste o arquivo JSON');
  }

  function loadJsonData(json, fileName = 'site-data.json', handle = null, options = {}) {
    if (!json || (!json.professores && !json.turmas)) {
      utils.showToast('Arquivo JSON inválido ou incompatível com o site.', 'danger');
      return;
    }

    state.data = json;
    state.loadedFileName = fileName;
    if (handle) state.fileHandle = handle;

    utils.markSaved();
    updateFileStatusUI(fileName);
    renderAll();
    if (!options.silent) {
      utils.showToast(`Dados de "${fileName}" carregados com sucesso!`, 'success');
    }

    // Guarda cópia de segurança no localStorage
    try {
      localStorage.setItem('conectados_last_saved_data', JSON.stringify(json));
    } catch (e) {}
  }

  function updateFileStatusUI(fileName, customMsg = null) {
    const label = document.getElementById('active-file-label');
    const badge = document.getElementById('active-file-badge');
    if (!label) return;

    if (fileName) {
      label.textContent = fileName;
      if (badge) {
        if (state.serverMode === 'php') {
          if (!state.dbConnected) {
            badge.className = 'status-badge inactive';
            badge.textContent = 'MySQL não conectado';
          } else if (state.migrationsPending > 0) {
            badge.className = 'status-badge inactive';
            badge.textContent = `MySQL (${state.migrationsPending} migração pendente)`;
          } else {
            badge.className = 'status-badge active';
            badge.textContent = state.currentVersion
              ? `MySQL conectado (v${state.currentVersion})`
              : 'MySQL conectado';
          }
        } else if (state.serverMode === 'python') {
          badge.className = 'status-badge active';
          badge.textContent = state.currentVersion
            ? `Servidor Local (v${state.currentVersion})`
            : 'Servidor Local';
        } else {
          badge.className = 'status-badge active';
          badge.textContent = state.fileHandle ? 'Conectado direto ao arquivo (Disco)' : 'Carregado no Navegador';
        }
      }
    } else {
      label.textContent = customMsg || 'Selecione o arquivo JSON do site';
      if (badge) {
        badge.className = 'status-badge inactive';
        if (state.serverMode === 'php') {
          badge.textContent = !state.dbConnected
            ? 'MySQL não conectado'
            : (state.migrationsPending > 0 ? 'Migração pendente' : 'Aguardando dados do MySQL');
        } else {
          badge.textContent = 'Aguardando arquivo';
        }
      }
    }
  }

  // --- ARRASTAR E SOLTAR (DRAG & DROP) ---
  function setupDragAndDrop() {
    const overlay = document.getElementById('drag-overlay');

    window.addEventListener('dragover', (e) => {
      e.preventDefault();
      if (overlay) overlay.classList.add('active');
    });

    window.addEventListener('dragleave', (e) => {
      if (e.relatedTarget === null && overlay) {
        overlay.classList.remove('active');
      }
    });

    window.addEventListener('drop', async (e) => {
      e.preventDefault();
      if (overlay) overlay.classList.remove('active');

      const items = e.dataTransfer.items;
      if (items && items[0]) {
        // Tenta obter o FileSystemHandle se suportado
        if ('getAsFileSystemHandle' in items[0]) {
          try {
            const handle = await items[0].getAsFileSystemHandle();
            if (handle && handle.kind === 'file') {
              const file = await handle.getFile();
              const text = await file.text();
              const json = JSON.parse(text);
              loadJsonData(json, file.name, handle);
              return;
            }
          } catch (err) {
            console.warn('Fallback para File padrão:', err);
          }
        }
      }

      const files = e.dataTransfer.files;
      if (files && files[0]) {
        const file = files[0];
        const reader = new FileReader();
        reader.onload = () => {
          try {
            const json = JSON.parse(reader.result);
            loadJsonData(json, file.name);
          } catch (err) {
            alert(`Falha ao ler o arquivo JSON: ${err.message}`);
          }
        };
        reader.readAsText(file);
      }
    });
  }

  // --- SELECIONAR ARQUIVO COM FILE PICKER NATIVO ---
  async function pickJsonFile() {
    // 1. Tenta API moderna File System Access (Chrome/Edge/Brave)
    if ('showOpenFilePicker' in window) {
      try {
        const [handle] = await window.showOpenFilePicker({
          types: [{
            description: 'Arquivos de Dados JSON',
            accept: { 'application/json': ['.json'] }
          }],
          multiple: false
        });
        const file = await handle.getFile();
        const text = await file.text();
        const json = JSON.parse(text);
        loadJsonData(json, file.name, handle);
        return;
      } catch (err) {
        if (err.name === 'AbortError') return; // Usuário cancelou
        console.warn('showOpenFilePicker falhou, usando input clássico:', err);
      }
    }

    // 2. Fallback: clica no input file invisível
    const input = document.getElementById('input-open-json');
    if (input) input.click();
  }

  // --- GRAVAR ALTERAÇÕES (SERVIDOR VERSIONADO, DISCO OU DOWNLOAD) ---
  async function saveAllData() {
    if (!state.data) {
      alert('Nenhum dado carregado para salvar. Abra o arquivo JSON primeiro.');
      return;
    }

    const saveBtn = document.getElementById('btn-save-global');
    const originalText = saveBtn ? saveBtn.innerHTML : '';
    if (saveBtn) {
      saveBtn.innerHTML = '⏳ Salvando...';
      saveBtn.disabled = true;
    }

    try {
      // 1. Atualiza data
      state.data.atualizadoEm = new Date().toISOString().split('T')[0];
      const jsonString = JSON.stringify(state.data, null, 2) + '\n';

      // 2. Salva backup no navegador (localStorage) como segurança extra
      saveLocalBrowserBackup(state.data);

      // 3. MODO HOSPEDAGEM PHP: grava nova versão automaticamente no site
      if (state.serverMode === 'php') {
        const res = await fetch(`${PHP_API_URL}?action=save`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            'X-CSRF-Token': state.csrfToken || ''
          },
          body: JSON.stringify({
            data: state.data,
            note: 'Salvo pelo painel administrativo'
          })
        });
        const resJson = await res.json().catch(() => ({}));

        if (res.status === 401) {
          state.serverAuthenticated = false;
          showLockScreen();
          utils.showToast('Sessão expirada. Faça login novamente e clique em Salvar (suas alterações foram mantidas na tela).', 'warning');
          return;
        }

        if (!res.ok || !resJson.sucesso) {
          throw new Error(resJson.erro || `Falha ao salvar no servidor (HTTP ${res.status}).`);
        }

        state.currentVersion = resJson.version || state.currentVersion;
        state.loadedFileName = resJson.version
          ? `MySQL • Versão v${resJson.version}`
          : 'Banco de Dados MySQL';
        if (resJson.atualizadoEm) {
          state.data.atualizadoEm = resJson.atualizadoEm;
        }

        updateFileStatusUI(state.loadedFileName);
        utils.markSaved();
        updateCounters();
        if (state.activeTab === 'backups') {
          renderBackups();
        }
        utils.showToast(`✅ ${resJson.mensagem || 'Nova versão salva automaticamente no site!'}`, 'success');
        return;
      }

      let savedDirectly = false;

      // 4. MODO SERVIDOR PYTHON LOCAL: salva versão em assets/data/versions/
      if (state.serverMode === 'python') {
        const res = await fetch('/api/save', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            data: state.data,
            note: 'Salvo pelo painel administrativo (local)'
          })
        });
        const resJson = await res.json().catch(() => ({}));
        if (res.ok && resJson.sucesso) {
          savedDirectly = true;
          state.currentVersion = resJson.version || state.currentVersion;
          if (resJson.filename) {
            state.loadedFileName = resJson.version
              ? `Versão v${resJson.version} (${resJson.filename})`
              : resJson.filename;
            updateFileStatusUI(state.loadedFileName);
          }
          if (state.activeTab === 'backups') {
            renderBackups();
          }
          utils.showToast(`✅ ${resJson.mensagem || 'Salvo com sucesso no servidor local!'}`, 'success');
        }
      }

      // 5. Fallback offline: tenta salvar via File System Access API direto no arquivo do disco
      if (!savedDirectly && state.fileHandle && 'createWritable' in state.fileHandle) {
        try {
          const writable = await state.fileHandle.createWritable();
          await writable.write(jsonString);
          await writable.close();
          savedDirectly = true;
          utils.showToast(`✅ Arquivo "${state.loadedFileName}" salvo diretamente no disco com sucesso!`, 'success');
        } catch (err) {
          console.warn('createWritable falhou:', err);
        }
      }

      // 6. Último recurso (offline sem servidor e sem FileSystem API): baixa o JSON
      if (!savedDirectly) {
        downloadJsonFile(jsonString, 'site-data.json');
        utils.showToast('📥 Modo offline: arquivo atualizado baixado!', 'success');
      }

      utils.markSaved();
      updateCounters();
    } catch (err) {
      console.error(err);
      utils.showToast(`Erro ao salvar: ${err.message}`, 'danger');
    } finally {
      if (saveBtn) {
        saveBtn.innerHTML = originalText;
        saveBtn.disabled = false;
      }
    }
  }

  function downloadJsonFile(content = null, fileName = null) {
    if (!state.data) return;
    const text = content || (JSON.stringify(state.data, null, 2) + '\n');
    const cleanName = fileName || (state.currentVersion ? `site-data.v${String(state.currentVersion).padStart(4, '0')}.json` : 'site-data.json');
    const blob = new Blob([text], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = cleanName;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 100);
  }

  function saveLocalBrowserBackup(data) {
    try {
      const backupsKey = 'conectados_backups_history';
      const history = JSON.parse(localStorage.getItem(backupsKey) || '[]');
      const now = new Date();
      const timeStr = now.toLocaleDateString('pt-BR') + ' ' + now.toLocaleTimeString('pt-BR');

      history.unshift({
        id: 'backup_' + now.getTime(),
        timestamp: timeStr,
        fileName: state.loadedFileName,
        turmasCount: (data.turmas || []).length,
        profsCount: (data.professores || []).length,
        data: data
      });

      // Guarda os últimos 15 backups no navegador
      if (history.length > 15) history.pop();
      localStorage.setItem(backupsKey, JSON.stringify(history));
    } catch (e) {
      console.warn('Erro ao gravar backup no localStorage:', e);
    }
  }

  // --- RENDERIZAÇÃO GERAL ---
  function renderAll() {
    if (!state.data) return;

    updateCounters();

    switch (state.activeTab) {
      case 'dashboard':
        renderDashboard();
        break;
      case 'turmas':
        renderTurmas();
        break;
      case 'professores':
        renderProfessores();
        break;
      case 'materias':
        renderMateriasEOfertas();
        break;
      case 'depoimentos':
        renderDepoimentos();
        break;
      case 'materiais':
        renderMateriais();
        break;
      case 'plano-valores':
        renderPlanoValores();
        break;
      case 'configuracao':
        renderConfiguracao();
        break;
      case 'backups':
        renderBackups();
        break;
    }
  }

  function updateCounters() {
    const data = state.data;
    if (!data) return;
    document.getElementById('badge-turmas').textContent = (data.turmas || []).length;
    document.getElementById('badge-professores').textContent = (data.professores || []).length;
    document.getElementById('badge-materias').textContent = (data.materias || []).length;
    document.getElementById('badge-depoimentos').textContent = (data.depoimentos || []).length;
    document.getElementById('badge-materiais').textContent = (data.materiais || []).length;
    const badgePlano = document.getElementById('badge-plano-valores');
    if (badgePlano) badgePlano.textContent = (data.planoValores?.itens || []).length;
    
    const atualizadoEl = document.getElementById('topbar-atualizado');
    if (atualizadoEl && data.atualizadoEm) {
      const [ano, mes, dia] = data.atualizadoEm.split('-');
      const vTag = state.currentVersion ? ` • Versão ativa: v${state.currentVersion}` : '';
      atualizadoEl.textContent = `Atualizado em: ${dia}/${mes}/${ano}${vTag}`;
    }
  }

  // Navegação de Abas
  function setupNavigation() {
    document.querySelectorAll('[data-nav]').forEach(item => {
      item.addEventListener('click', (e) => {
        e.preventDefault();
        const tab = item.getAttribute('data-nav');
        switchTab(tab);
      });
    });
  }

  function switchTab(tabId) {
    state.activeTab = tabId;
    document.querySelectorAll('.nav-item').forEach(el => el.classList.remove('active'));
    const activeNav = document.querySelector(`[data-nav="${tabId}"]`);
    if (activeNav) activeNav.classList.add('active');

    document.querySelectorAll('.view-section').forEach(sec => sec.classList.remove('active'));
    const activeSec = document.getElementById(`view-${tabId}`);
    if (activeSec) activeSec.classList.add('active');

    const titles = {
      dashboard: 'Visão Geral',
      turmas: 'Gerenciamento de Turmas',
      professores: 'Corpo Docente (Professores)',
      materias: 'Matérias & Ofertas',
      depoimentos: 'Depoimentos de Famílias e Alunos',
      materiais: 'Materiais Didáticos',
      'plano-valores': 'Plano de Valores & Promoção',
      configuracao: 'Configurações do Site & PIX',
      backups: 'Histórico & Cópias de Segurança'
    };
    const titleEl = document.getElementById('topbar-view-title');
    if (titleEl) titleEl.textContent = titles[tabId] || 'Administração';

    renderAll();
  }

  // =========================================================================
  // ABA 1: DASHBOARD
  // =========================================================================
  function renderDashboard() {
    const data = state.data;
    if (!data) return;
    const turmasAtivas = (data.turmas || []).filter(t => t.ativo).length;
    const profsAtivos = (data.professores || []).filter(p => p.ativo).length;

    document.getElementById('stat-total-turmas').textContent = (data.turmas || []).length;
    document.getElementById('stat-turmas-ativas').textContent = `${turmasAtivas} ativas`;
    document.getElementById('stat-total-professores').textContent = (data.professores || []).length;
    document.getElementById('stat-profs-ativos').textContent = `${profsAtivos} ativos`;
    document.getElementById('stat-total-materias').textContent = (data.materias || []).length;
    document.getElementById('stat-total-depoimentos').textContent = (data.depoimentos || []).length;

    const summaryList = document.getElementById('dashboard-summary-list');
    if (summaryList) {
      summaryList.innerHTML = '';
      (data.professores || []).forEach(prof => {
        const count = (data.turmas || []).filter(t => t.professorId === prof.id).length;
        const row = document.createElement('div');
        row.style.display = 'flex';
        row.style.justifyContent = 'space-between';
        row.style.padding = '8px 0';
        row.style.borderBottom = '1px solid var(--border-subtle)';
        row.innerHTML = `
          <span><strong>${prof.tratamento} ${prof.nome}</strong></span>
          <span class="tag-badge">${count} turma(s)</span>
        `;
        summaryList.appendChild(row);
      });
    }
  }

  // =========================================================================
  // ABA 2: TURMAS
  // =========================================================================
  function renderTurmas() {
    const data = state.data;
    if (!data) return;
    const tbody = document.getElementById('turmas-table-body');
    if (!tbody) return;

    populateTurmaFilterSelects();

    const { search, oferta, professor, status } = state.filterTurmas;
    const searchLower = search.toLowerCase();

    const filtered = (data.turmas || []).map((t, idx) => ({ ...t, originalIndex: idx })).filter(t => {
      if (oferta && t.ofertaId !== oferta) return false;
      if (professor && t.professorId !== professor) return false;
      if (status === 'ativo' && !t.ativo) return false;
      if (status === 'inativo' && t.ativo) return false;
      if (search) {
        const prof = (data.professores || []).find(p => p.id === t.professorId);
        const profName = prof ? prof.nome.toLowerCase() : '';
        const nivel = t.publico?.nivel?.toLowerCase() || '';
        const id = t.id.toLowerCase();
        if (!profName.includes(searchLower) && !nivel.includes(searchLower) && !id.includes(searchLower)) {
          return false;
        }
      }
      return true;
    });

    document.getElementById('turmas-count-label').textContent = `${filtered.length} turma(s) listada(s)`;

    if (filtered.length === 0) {
      tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:32px; color:var(--text-dim);">Nenhuma turma encontrada com os filtros selecionados.</td></tr>`;
      return;
    }

    tbody.innerHTML = filtered.map(t => {
      const prof = (data.professores || []).find(p => p.id === t.professorId);
      const profName = prof ? `${prof.tratamento} ${prof.nome}` : t.professorId;
      const of = (data.ofertas || []).find(o => o.id === t.ofertaId);
      const ofName = of ? of.nome : t.ofertaId;
      
      const preco = t.precoCentavos ?? data.precoCentavos;
      const precoStr = utils.formatMoney(preco);

      let publicoStr = t.publico?.nivel || 'Geral';
      if (t.publico?.idadeMin || t.publico?.idadeMax) {
        publicoStr += ` (${t.publico.idadeMin || 0} a ${t.publico.idadeMax || '+'} anos)`;
      } else if (t.publico?.rotulo) {
        publicoStr += ` (${t.publico.rotulo})`;
      }

      let audioBadges = '';
      if (t.audioEpecificoUrl || t.audioEspecificoUrl) {
        audioBadges += ' <span title="Áudio de apresentação configurado">🎙️</span>';
      }
      if (t.fotoEspecificaUrl || t.fotoEpecificaUrl || t.fotoProfessorUrl) {
        audioBadges += ' <span title="Foto específica do professor configurada">🖼️</span>';
      }
      if (t.audioExtraUrl || t.audioTrilhaCurricularUrl || t.audioCurriculoUrl) {
        audioBadges += ' <span title="Áudio extra / trilha curricular configurado">🎧</span>';
      }

      return `
        <tr>
          <td>
            <strong>${ofName}</strong>${audioBadges}<br>
            <span style="font-size: 11px; color: var(--text-dim); font-family: monospace;">${t.id}</span>
          </td>
          <td>${profName}</td>
          <td><span class="tag-badge">${publicoStr}</span></td>
          <td>
            <strong>${t.horaInicio}</strong> (${t.duracaoMinutos || 30} min)<br>
            <span style="font-size: 12px; color: var(--text-muted);">${utils.formatDias(t.dias)}</span>
          </td>
          <td><strong>${precoStr}</strong></td>
          <td>
            <span class="status-badge ${t.ativo ? 'active' : 'inactive'}">
              ${t.ativo ? 'Ativa' : 'Inativa'}
            </span>
          </td>
          <td class="actions-cell">
            <button class="btn btn-secondary btn-sm" onclick="app.editTurma(${t.originalIndex})" title="Editar turma">✏️ Editar</button>
            <button class="btn btn-secondary btn-sm" onclick="app.duplicateTurma(${t.originalIndex})" title="Duplicar esta turma">📑 Duplicar</button>
            <button class="btn btn-ghost btn-sm" style="color:var(--danger);" onclick="app.deleteTurma(${t.originalIndex})" title="Excluir turma">🗑️</button>
          </td>
        </tr>
      `;
    }).join('');
  }

  function populateTurmaFilterSelects() {
    const selOferta = document.getElementById('filter-turma-oferta');
    const selProf = document.getElementById('filter-turma-professor');
    if (!selOferta || !selProf || !state.data) return;

    if (selOferta.children.length <= 1) {
      selOferta.innerHTML = '<option value="">Todas as ofertas</option>' + 
        (state.data.ofertas || []).map(o => `<option value="${o.id}">${o.nome}</option>`).join('');
    }
    if (selProf.children.length <= 1) {
      selProf.innerHTML = '<option value="">Todos os professores</option>' + 
        (state.data.professores || []).map(p => `<option value="${p.id}">${p.tratamento} ${p.nome}</option>`).join('');
    }
  }

  // =========================================================================
  // ABA 3: PROFESSORES
  // =========================================================================
  function renderProfessores() {
    const data = state.data;
    if (!data) return;
    const container = document.getElementById('professores-grid');
    if (!container) return;

    const { search, status } = state.filterProfessores;
    const searchLower = search.toLowerCase();

    const filtered = (data.professores || []).map((p, idx) => ({ ...p, originalIndex: idx })).filter(p => {
      if (status === 'ativo' && !p.ativo) return false;
      if (status === 'inativo' && p.ativo) return false;
      if (search) {
        const full = `${p.tratamento} ${p.nome} ${p.id}`.toLowerCase();
        if (!full.includes(searchLower)) return false;
      }
      return true;
    });

    document.getElementById('profs-count-label').textContent = `${filtered.length} professor(es) listado(s)`;

    if (filtered.length === 0) {
      container.innerHTML = `<p style="grid-column: 1/-1; text-align: center; color: var(--text-dim); padding: 40px;">Nenhum professor encontrado com esses filtros.</p>`;
      return;
    }

    container.innerHTML = filtered.map(p => {
      const profTurmas = (data.turmas || []).filter(t => t.professorId === p.id);
      const turmasCount = profTurmas.length;
      const avatarHtml = p.fotoUrl 
        ? `<img class="teacher-avatar" src="${p.fotoUrl}" alt="${p.nome}" onerror="this.onerror=null; this.src='assets/icons/teacher-1.png';">`
        : `<div class="teacher-avatar-placeholder">${p.nome.charAt(0)}</div>`;

      const audioHtml = p.audio?.url ? `
        <div class="mini-player" style="margin-top: 8px;">
          <audio controls preload="none" src="${p.audio.url}"></audio>
        </div>
      ` : '';

      const bioSnippet = (p.biografia && p.biografia.length) ? p.biografia[0] : 'Sem biografia cadastrada.';

      // Matérias lecionadas + matérias com apresentação exclusiva
      const materiaMap = new Map();
      profTurmas.forEach(t => {
        if (!t.ofertaId) return;
        const of = (data.ofertas || []).find(o => o.id === t.ofertaId);
        const hasTurmaExclusiva = Boolean(
          (t.fotoEspecificaUrl && t.fotoEspecificaUrl !== p.fotoUrl) ||
          (t.fotoEpecificaUrl && t.fotoEpecificaUrl !== p.fotoUrl) ||
          (t.fotoProfessorUrl && t.fotoProfessorUrl !== p.fotoUrl) ||
          (t.versiculoEspecifico && t.versiculoEspecifico !== (p.versiculo || '')) ||
          (t.versiculoEpecifico && t.versiculoEpecifico !== (p.versiculo || '')) ||
          (t.versiculoProfessor && t.versiculoProfessor !== (p.versiculo || '')) ||
          (Array.isArray(t.apresentacaoEspecifica) && t.apresentacaoEspecifica.length > 0 && JSON.stringify(t.apresentacaoEspecifica) !== JSON.stringify(p.biografia || [])) ||
          (typeof t.apresentacaoEspecifica === 'string' && t.apresentacaoEspecifica.trim() && t.apresentacaoEspecifica.trim() !== (p.biografia || []).join('\n\n')) ||
          (Array.isArray(t.biografiaProfessor) && t.biografiaProfessor.length > 0 && JSON.stringify(t.biografiaProfessor) !== JSON.stringify(p.biografia || []))
        );
        const prev = materiaMap.get(t.ofertaId);
        materiaMap.set(t.ofertaId, {
          id: t.ofertaId,
          nome: of ? of.nome : t.ofertaId,
          exclusiva: Boolean(
            (prev && prev.exclusiva) ||
            hasTurmaExclusiva ||
            (p.apresentacoesPorMateria && p.apresentacoesPorMateria[t.ofertaId])
          )
        });
      });

      if (p.apresentacoesPorMateria && typeof p.apresentacoesPorMateria === 'object') {
        Object.keys(p.apresentacoesPorMateria).forEach(matKey => {
          const of = (data.ofertas || []).find(o => o.id === matKey);
          const mat = (data.materias || []).find(m => m.id === matKey);
          const label = of ? of.nome : (mat ? mat.nome : matKey);
          materiaMap.set(matKey, {
            id: matKey,
            nome: label,
            exclusiva: true
          });
        });
      }

      const materiasLinksHtml = materiaMap.size > 0 ? `
        <div style="margin-top: 10px; display: flex; flex-wrap: wrap; gap: 6px;">
          ${Array.from(materiaMap.values()).map(m => `
            <a href="professor.html?professor=${encodeURIComponent(p.id)}&materia=${encodeURIComponent(m.id)}"
               target="_blank"
               class="tag-badge"
               style="text-decoration: none; display: inline-flex; align-items: center; gap: 4px; ${m.exclusiva ? 'background: rgba(179, 84, 30, 0.14); color: #b3541e; border: 1px solid rgba(179, 84, 30, 0.35); font-weight: 600;' : ''}"
               title="${m.exclusiva ? 'Abrir apresentação exclusiva desta matéria no site' : 'Abrir apresentação do professor para esta matéria'}">
              ${m.exclusiva ? '✨' : '👁️'} ${utils.escapeHtml(m.nome)}
            </a>
          `).join('')}
        </div>
      ` : '';

      return `
        <div class="teacher-card">
          <div class="teacher-card-top">
            ${avatarHtml}
            <div class="teacher-info">
              <span>${p.tratamento}</span>
              <h4>${p.nome}</h4>
              <span class="status-badge ${p.ativo ? 'active' : 'inactive'}" style="margin-top: 4px;">
                ${p.ativo ? 'Ativo' : 'Inativo'}
              </span>
            </div>
          </div>
          <div class="teacher-body">
            <p class="teacher-bio-snippet">${bioSnippet}</p>
            ${p.versiculo ? `<div class="teacher-verse-box">📖 "${p.versiculo}"</div>` : ''}
            ${audioHtml}
            <div style="margin-top: 10px; font-size: 12px; color: var(--text-dim);">
              Turmas atreladas: <strong>${turmasCount}</strong>
            </div>
            ${materiasLinksHtml}
          </div>
          <div class="teacher-card-footer">
            <a href="professor.html?professor=${encodeURIComponent(p.id)}" target="_blank" class="btn btn-ghost btn-sm" title="Abrir perfil padrão no site">👁️ Ver no Site</a>
            <div style="display: flex; gap: 6px;">
              <button class="btn btn-secondary btn-sm" onclick="app.editProfessor(${p.originalIndex})">✏️ Editar</button>
              <button class="btn btn-ghost btn-sm" style="color:var(--danger);" onclick="app.deleteProfessor(${p.originalIndex})" title="Excluir professor">🗑️</button>
            </div>
          </div>
        </div>
      `;
    }).join('');
  }

  // =========================================================================
  // ABA 4: MATÉRIAS & OFERTAS
  // =========================================================================
  function renderMateriasEOfertas() {
    const data = state.data;
    if (!data) return;
    const matTbody = document.getElementById('materias-table-body');
    const ofTbody = document.getElementById('ofertas-table-body');

    if (matTbody) {
      matTbody.innerHTML = (data.materias || []).map((m, idx) => `
        <tr>
          <td><strong>${m.nome}</strong></td>
          <td><code>${m.id}</code></td>
          <td>${m.cargaSemanalMinutos ? m.cargaSemanalMinutos + ' min/sem' : '-'}</td>
          <td>${utils.formatMoney(m.precoCentavos)}</td>
          <td class="actions-cell">
            <button class="btn btn-secondary btn-sm" onclick="app.editMateria(${idx})">✏️ Editar</button>
            <button class="btn btn-ghost btn-sm" style="color:var(--danger);" onclick="app.deleteMateria(${idx})">🗑️</button>
          </td>
        </tr>
      `).join('');
    }

    if (ofTbody) {
      ofTbody.innerHTML = (data.ofertas || []).map((o, idx) => {
        const mat = (data.materias || []).find(m => m.id === o.materiaId);
        return `
          <tr>
            <td><strong>${o.nome}</strong></td>
            <td><code>${o.id}</code></td>
            <td>${mat ? mat.nome : o.materiaId}</td>
            <td>
              <span class="status-badge ${o.ativo ? 'active' : 'inactive'}">
                ${o.ativo ? 'Ativa' : 'Inativa'}
              </span>
            </td>
            <td class="actions-cell">
              <button class="btn btn-secondary btn-sm" onclick="app.editOferta(${idx})">✏️ Editar</button>
              <button class="btn btn-ghost btn-sm" style="color:var(--danger);" onclick="app.deleteOferta(${idx})">🗑️</button>
            </td>
          </tr>
        `;
      }).join('');
    }
  }

  // =========================================================================
  // ABA 5: DEPOIMENTOS
  // =========================================================================
  function renderDepoimentos() {
    const data = state.data;
    if (!data) return;
    const tbody = document.getElementById('depoimentos-table-body');
    if (!tbody) return;

    const selProf = document.getElementById('filter-depo-professor');
    if (selProf && selProf.children.length <= 1) {
      selProf.innerHTML = '<option value="">Todos os professores</option>' + 
        (data.professores || []).map(p => `<option value="${p.id}">${p.tratamento} ${p.nome}</option>`).join('');
    }

    const { search, professor, tipo } = state.filterDepoimentos;
    const searchLower = search.toLowerCase();

    const filtered = (data.depoimentos || []).map((d, idx) => ({ ...d, originalIndex: idx })).filter(d => {
      if (professor && d.professorId !== professor) return false;
      if (tipo && d.tipo !== tipo) return false;
      if (search) {
        const str = `${d.autor} ${d.estado} ${d.texto || ''} ${d.materia || ''}`.toLowerCase();
        if (!str.includes(searchLower)) return false;
      }
      return true;
    });

    document.getElementById('depo-count-label').textContent = `${filtered.length} depoimento(s) listado(s)`;

    if (filtered.length === 0) {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; padding:32px; color:var(--text-dim);">Nenhum depoimento encontrado.</td></tr>`;
      return;
    }

    tbody.innerHTML = filtered.map(d => {
      const prof = (data.professores || []).find(p => p.id === d.professorId);
      const profName = prof ? `${prof.tratamento} ${prof.nome}` : (d.professorId || 'Geral');

      let conteudoHtml = '';
      if (d.tipo === 'audio') {
        conteudoHtml = `
          <div class="mini-player">
            <audio controls preload="none" src="${d.audioUrl}"></audio>
          </div>
          <span style="font-size:11px; color:var(--text-dim); font-family:monospace;">${d.audioUrl || ''}</span>
        `;
      } else {
        const preview = (d.texto && d.texto.length > 120) ? d.texto.substring(0, 120) + '…' : (d.texto || '');
        conteudoHtml = `<span style="font-style: italic; color: var(--text-main);">"${preview}"</span>`;
      }

      return `
        <tr>
          <td><strong>${d.autor}</strong> (${d.estado || 'BR'})<br><span style="font-size: 11px; color: var(--text-dim);">${d.autorDesc || ''}</span></td>
          <td>${profName}</td>
          <td><span class="tag-badge">${d.materia || 'Geral'}</span></td>
          <td>
            <span class="status-badge ${d.tipo === 'audio' ? 'active' : 'inactive'}">
              ${d.tipo === 'audio' ? '🎙️ Áudio' : '📝 Texto'}
            </span>
          </td>
          <td style="max-width: 320px;">${conteudoHtml}</td>
          <td class="actions-cell">
            <button class="btn btn-secondary btn-sm" onclick="app.editDepoimento(${d.originalIndex})">✏️ Editar</button>
            <button class="btn btn-ghost btn-sm" style="color:var(--danger);" onclick="app.deleteDepoimento(${d.originalIndex})">🗑️</button>
          </td>
        </tr>
      `;
    }).join('');
  }

  // =========================================================================
  // ABA 6: MATERIAIS DIDÁTICOS
  // =========================================================================
  function renderMateriais() {
    const data = state.data;
    if (!data) return;
    const tbody = document.getElementById('materiais-table-body');
    if (!tbody) return;

    tbody.innerHTML = (data.materiais || []).map((m, idx) => `
      <tr>
        <td><strong>${m.nome}</strong></td>
        <td><code>${m.id}</code></td>
        <td>${m.idadeMin || 0} a ${m.idadeMax || '+'} anos</td>
        <td><strong>${utils.formatMoney(m.precoCentavos)}</strong></td>
        <td>${m.maxParcelas ? m.maxParcelas + 'x' : 'À vista'}</td>
        <td>${m.frete ? '✅ Incluso / Sim' : '❌ Não'}</td>
        <td class="actions-cell">
          <button class="btn btn-secondary btn-sm" onclick="app.editMaterial(${idx})">✏️ Editar</button>
          <button class="btn btn-ghost btn-sm" style="color:var(--danger);" onclick="app.deleteMaterial(${idx})">🗑️</button>
        </td>
      </tr>
    `).join('');
  }

  // =========================================================================
  // ABA PLANO DE VALORES
  // =========================================================================
  function renderPlanoValores() {
    const data = state.data;
    if (!data) return;

    if (!data.planoValores) {
      data.planoValores = {
        titulo: "Conheça o Plano de Valores",
        subtitulo: "Confira abaixo a relação de matérias, carga horária, valores e promoções:",
        itens: [],
        promocao: {
          titulo: "PROMOÇÃO COM ALIANÇA",
          texto: "",
          regras: []
        }
      };
    }

    const pv = data.planoValores;
    const itens = pv.itens || [];

    const labelCount = document.getElementById('plano-count-label');
    if (labelCount) labelCount.textContent = `${itens.length} matéria${itens.length === 1 ? '' : 's'}`;

    // Popula campos da Promoção e Textos se não estiverem com foco
    const activeEl = document.activeElement;
    const inpTituloModal = document.getElementById('plano-titulo-modal');
    const inpSubtituloModal = document.getElementById('plano-subtitulo-modal');
    const inpTituloPromo = document.getElementById('plano-promo-titulo');
    const txtTextoPromo = document.getElementById('plano-promo-texto');
    const inpRegra1 = document.getElementById('plano-promo-regra1');
    const inpRegra2 = document.getElementById('plano-promo-regra2');

    if (inpTituloModal && activeEl !== inpTituloModal) inpTituloModal.value = pv.titulo || '';
    if (inpSubtituloModal && activeEl !== inpSubtituloModal) inpSubtituloModal.value = pv.subtitulo || '';
    if (inpTituloPromo && activeEl !== inpTituloPromo) inpTituloPromo.value = pv.promocao?.titulo || '';
    if (txtTextoPromo && activeEl !== txtTextoPromo) txtTextoPromo.value = pv.promocao?.texto || '';
    if (inpRegra1 && activeEl !== inpRegra1) inpRegra1.value = (pv.promocao?.regras && pv.promocao.regras[0]) || '';
    if (inpRegra2 && activeEl !== inpRegra2) inpRegra2.value = (pv.promocao?.regras && pv.promocao.regras[1]) || '';

    // Renderiza itens na tabela
    const tbody = document.getElementById('plano-valores-table-body');
    if (!tbody) return;

    const searchInput = document.getElementById('search-plano-valores');
    const term = (searchInput ? searchInput.value : '').toLowerCase().trim();

    if (!itens.length) {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align: center; color: var(--text-dim); padding: 24px;">Nenhuma matéria cadastrada no plano de valores.</td></tr>`;
      return;
    }

    let rowsHtml = '';
    itens.forEach((it, idx) => {
      if (term && !it.materia.toLowerCase().includes(term) && !it.carga.toLowerCase().includes(term)) {
        return;
      }

      const isFirst = idx === 0;
      const isLast = idx === itens.length - 1;

      rowsHtml += `
        <tr>
          <td style="color: var(--text-dim); font-size: 12px; font-weight: bold;">${idx + 1}</td>
          <td><strong>${utils.escapeHtml(it.materia)}</strong></td>
          <td style="color: var(--text-dim);">${utils.escapeHtml(it.carga)}</td>
          <td>
            <span style="display: inline-block; padding: 2px 8px; border-radius: 6px; background: rgba(39, 86, 32, 0.1); color: #275620; font-weight: 700; font-size: 13px;">
              ${utils.escapeHtml(it.comAlianca)}
            </span>
          </td>
          <td style="color: var(--text-dim);">${utils.escapeHtml(it.semAlianca)}</td>
          <td class="actions-cell" style="text-align: right; white-space: nowrap;">
            <button class="btn btn-sm btn-ghost" onclick="app.movePlanoItem(${idx}, -1)" title="Mover para cima" ${isFirst ? 'disabled style="opacity: 0.3;"' : ''}>▲</button>
            <button class="btn btn-sm btn-ghost" onclick="app.movePlanoItem(${idx}, 1)" title="Mover para baixo" ${isLast ? 'disabled style="opacity: 0.3;"' : ''}>▼</button>
            <button class="btn btn-sm btn-secondary" onclick="app.editPlanoItem(${idx})" title="Editar matéria">✏️</button>
            <button class="btn btn-sm btn-ghost" style="color:var(--danger);" onclick="app.deletePlanoItem(${idx})" title="Excluir matéria">🗑️</button>
          </td>
        </tr>
      `;
    });

    tbody.innerHTML = rowsHtml || `<tr><td colspan="6" style="text-align: center; color: var(--text-dim); padding: 20px;">Nenhum item encontrado para a busca "${utils.escapeHtml(term)}".</td></tr>`;
  }

  // =========================================================================
  // ABA 7: CONFIGURAÇÕES & PIX
  // =========================================================================
  function renderConfiguracao() {
    const data = state.data;
    if (!data) return;
    const cfg = data.configuracao || {};
    const pix = cfg.pagamento?.pix || {};
    const tutoria = data.programas?.tutoria || {};
    const cursoPais = data.programas?.cursoPais || {};

    document.getElementById('cfg-ano-letivo').value = cfg.anoLetivo || 2026;
    document.getElementById('cfg-preco-global').value = (data.precoCentavos ? data.precoCentavos / 100 : 100).toFixed(2);
    document.getElementById('cfg-pix-chave').value = pix.chave || '';
    document.getElementById('cfg-pix-prazo').value = pix.prazoConfirmacaoHoras || 24;

    const selTutoria = document.getElementById('cfg-tutoria-resp');
    if (selTutoria) {
      selTutoria.innerHTML = (data.professores || []).map(p => 
        `<option value="${p.id}" ${tutoria.responsavelId === p.id ? 'selected' : ''}>${p.tratamento} ${p.nome}</option>`
      ).join('');
    }
    document.getElementById('cfg-tutoria-preco').value = (tutoria.precoCentavos ? tutoria.precoCentavos / 100 : 50).toFixed(2);
    document.getElementById('cfg-tutoria-hora-inicio').value = tutoria.horaInicio || '19:00';
    document.getElementById('cfg-tutoria-hora-fim').value = tutoria.horaFim || '20:00';
    document.getElementById('cfg-tutoria-plataforma').value = tutoria.plataforma || 'Google Meet';

    document.getElementById('cfg-curso-nome').value = cursoPais.nome || '';
    document.getElementById('cfg-curso-plataforma').value = cursoPais.plataforma || 'AECEP';
    document.getElementById('cfg-curso-preco').value = (cursoPais.precoCentavos ? cursoPais.precoCentavos / 100 : 300).toFixed(2);
    document.getElementById('cfg-curso-parcelas').value = cursoPais.maxParcelas || 12;
  }

  function saveConfiguracaoForm() {
    const data = state.data;
    if (!data) return;
    if (!data.configuracao) data.configuracao = {};
    if (!data.configuracao.pagamento) data.configuracao.pagamento = { pix: {} };
    if (!data.programas) data.programas = { tutoria: {}, cursoPais: {} };

    data.configuracao.anoLetivo = parseInt(document.getElementById('cfg-ano-letivo').value) || 2026;
    data.precoCentavos = utils.parseMoney(document.getElementById('cfg-preco-global').value);
    
    data.configuracao.pagamento.pix.chave = document.getElementById('cfg-pix-chave').value;
    data.configuracao.pagamento.pix.prazoConfirmacaoHoras = parseInt(document.getElementById('cfg-pix-prazo').value) || 24;

    data.programas.tutoria.responsavelId = document.getElementById('cfg-tutoria-resp').value;
    data.programas.tutoria.precoCentavos = utils.parseMoney(document.getElementById('cfg-tutoria-preco').value);
    data.programas.tutoria.horaInicio = document.getElementById('cfg-tutoria-hora-inicio').value;
    data.programas.tutoria.horaFim = document.getElementById('cfg-tutoria-hora-fim').value;
    data.programas.tutoria.plataforma = document.getElementById('cfg-tutoria-plataforma').value;

    data.programas.cursoPais.nome = document.getElementById('cfg-curso-nome').value;
    data.programas.cursoPais.plataforma = document.getElementById('cfg-curso-plataforma').value;
    data.programas.cursoPais.precoCentavos = utils.parseMoney(document.getElementById('cfg-curso-preco').value);
    data.programas.cursoPais.maxParcelas = parseInt(document.getElementById('cfg-curso-parcelas').value) || 12;

    utils.markUnsaved();
    utils.showToast('Configurações salvas no formulário! Clique em "Salvar Alterações" para gravar.', 'success');
  }

  // =========================================================================
  // ABA 8: HISTÓRICO & BACKUPS (VERSÕES NO SERVIDOR + RASCUNHOS LOCAIS)
  // =========================================================================
  async function renderBackups() {
    const container = document.getElementById('backups-list');
    if (!container) return;

    let serverVersions = [];
    let localItems = [];

    // 1. Busca versões salvas no servidor (PHP ou Python local)
    if (state.serverMode === 'php') {
      try {
        const res = await fetch(`${PHP_API_URL}?action=versions&t=${Date.now()}`, {
          credentials: 'same-origin',
          cache: 'no-store'
        });
        if (res.ok) {
          const json = await res.json();
          if (json && json.sucesso && Array.isArray(json.versions)) {
            serverVersions = json.versions;
          }
        }
      } catch (e) {}
    } else if (state.serverMode === 'python') {
      try {
        const res = await fetch(`/api/versions?t=${Date.now()}`, { cache: 'no-store' });
        if (res.ok) {
          const json = await res.json();
          const list = json.versions || json.backups || [];
          if (Array.isArray(list)) {
            serverVersions = list;
          }
        }
      } catch (e) {}
    }

    // 2. Rascunhos locais do navegador (localStorage)
    try {
      const localBackups = JSON.parse(localStorage.getItem('conectados_backups_history') || '[]');
      localBackups.forEach(lb => {
        localItems.push({
          tipo: 'local',
          id: lb.id,
          nome: `Rascunho Local (${lb.fileName || 'site-data.json'})`,
          dataHora: lb.timestamp,
          detalhe: `${lb.turmasCount} turmas, ${lb.profsCount} professores`,
          data: lb.data
        });
      });
    } catch (e) {}

    window._cachedBackups = localItems;

    if (serverVersions.length === 0 && localItems.length === 0) {
      container.innerHTML = '<p style="color:var(--text-dim); padding:20px; text-align:center;">Nenhuma versão registrada ainda. Uma nova versão é criada automaticamente sempre que você clica em "Salvar Alterações".</p>';
      return;
    }

    let html = '';

    if (serverVersions.length > 0) {
      const serverHeading = state.storage === 'mysql'
        ? `🗄️ Versões Salvas no MySQL (${serverVersions.length})`
        : `☁️ Versões Salvas no Site (${serverVersions.length})`;
      html += `
        <div style="margin-bottom: 20px;">
          <h4 style="margin: 0 0 10px 0; color: var(--primary); font-size: 14px;">
            ${serverHeading}
          </h4>
          ${serverVersions.map((v) => {
            const fname = v.filename || v.arquivo;
            const safeFname = utils.escapeHtml(fname);
            const vNum = v.version ? `v${v.version}` : 'Backup';
            const sizeKb = v.size != null ? `${(v.size / 1024).toFixed(1)} KB` : (v.tamanho != null ? `${(v.tamanho / 1024).toFixed(1)} KB` : '');
            const counts = (v.turmas != null && v.professores != null)
              ? `${v.turmas} turmas, ${v.professores} professores`
              : '';
            const details = [v.criadoEm || v.createdAt || '', sizeKb, counts].filter(Boolean).join(' • ');
            const noteHtml = v.note
              ? `<div style="font-size:12px; color:var(--text-muted); margin-top:2px;">${utils.escapeHtml(v.note)}</div>`
              : '';
            const currentBadge = v.isCurrent
              ? '<span style="display:inline-block; background:#e6f6ec; color:#137333; font-size:11px; font-weight:700; padding:2px 8px; border-radius:999px; margin-left:8px;">● Versão Atual no Site</span>'
              : '';
            const restoreBtn = v.isCurrent
              ? ''
              : `<button class="btn btn-primary btn-sm" onclick="app.restoreServerBackup('${safeFname}')">🔄 Restaurar esta versão</button>`;

            return `
              <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; padding:12px 16px; border:1px solid ${v.isCurrent ? '#81c995' : 'var(--border-subtle)'}; background:${v.isCurrent ? '#f7fdf9' : 'white'}; border-radius:var(--radius-md); margin-bottom:8px;">
                <div>
                  <div style="display:flex; align-items:center; flex-wrap:wrap; gap:4px;">
                    <span style="display:inline-block; background:var(--bg-sidebar); color:var(--primary); font-weight:700; font-size:12px; padding:2px 8px; border-radius:6px;">${utils.escapeHtml(vNum)}</span>
                    <strong style="font-size:13.5px;">${safeFname}</strong>
                    ${currentBadge}
                  </div>
                  <div style="font-size:12px; color:var(--text-dim); margin-top:4px;">${utils.escapeHtml(details)}</div>
                  ${noteHtml}
                </div>
                <div style="display:flex; gap:8px; align-items:center;">
                  <button class="btn btn-secondary btn-sm" onclick="app.downloadServerVersion('${safeFname}')">📥 Baixar</button>
                  ${restoreBtn}
                </div>
              </div>
            `;
          }).join('')}
        </div>
      `;
    }

    if (localItems.length > 0) {
      html += `
        <div>
          <h4 style="margin: 0 0 10px 0; color: var(--text-muted); font-size: 13px;">
            💻 Rascunhos Locais deste Navegador (${localItems.length})
          </h4>
          ${localItems.map((b, idx) => `
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; padding:10px 14px; border:1px solid var(--border-subtle); background:white; border-radius:var(--radius-md); margin-bottom:8px;">
              <div>
                <strong style="font-size:13px;">${utils.escapeHtml(b.nome)}</strong><br>
                <span style="font-size:12px; color:var(--text-dim);">${utils.escapeHtml(b.dataHora)} • ${utils.escapeHtml(b.detalhe)}</span>
              </div>
              <div>
                <button class="btn btn-secondary btn-sm" onclick="app.restoreLocalBackup(${idx})">🔄 Carregar Rascunho</button>
              </div>
            </div>
          `).join('')}
        </div>
      `;
    }

    container.innerHTML = html;
  }

  // =========================================================================
  // MODAIS E FORMULÁRIOS DE EDIÇÃO (CRUD)
  // =========================================================================

  function setupModals() {
    document.querySelectorAll('.modal-close, [data-modal-close]').forEach(btn => {
      btn.addEventListener('click', closeAllModals);
    });

    document.querySelectorAll('.modal-backdrop').forEach(bd => {
      bd.addEventListener('click', (e) => {
        if (e.target === bd) closeAllModals();
      });
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeAllModals();
    });

    const bindFilter = (id, stateProp, filterProp) => {
      const el = document.getElementById(id);
      if (el) {
        el.addEventListener('input', (e) => {
          state[stateProp][filterProp] = e.target.value;
          renderAll();
        });
      }
    };

    bindFilter('search-turmas', 'filterTurmas', 'search');
    bindFilter('filter-turma-oferta', 'filterTurmas', 'oferta');
    bindFilter('filter-turma-professor', 'filterTurmas', 'professor');
    bindFilter('filter-turma-status', 'filterTurmas', 'status');

    bindFilter('search-professores', 'filterProfessores', 'search');
    bindFilter('filter-prof-status', 'filterProfessores', 'status');

    bindFilter('search-depoimentos', 'filterDepoimentos', 'search');
    bindFilter('filter-depo-professor', 'filterDepoimentos', 'professor');
    bindFilter('filter-depo-tipo', 'filterDepoimentos', 'tipo');

    document.getElementById('btn-save-config')?.addEventListener('click', saveConfiguracaoForm);
  }

  function openModal(modalId) {
    closeAllModals();
    const modal = document.getElementById(modalId);
    if (modal) modal.classList.add('active');
  }

  function closeAllModals() {
    document.querySelectorAll('.modal-backdrop').forEach(m => m.classList.remove('active'));
  }

  function setupDaysPicker(containerId, initialDays = []) {
    const container = document.getElementById(containerId);
    if (!container) return;
    const daysConfig = [
      { id: 1, label: 'Seg' },
      { id: 2, label: 'Ter' },
      { id: 3, label: 'Qua' },
      { id: 4, label: 'Qui' },
      { id: 5, label: 'Sex' },
      { id: 6, label: 'Sáb' },
      { id: 0, label: 'Dom' }
    ];

    container.innerHTML = daysConfig.map(d => `
      <div class="day-chip ${initialDays.includes(d.id) ? 'selected' : ''}" data-day="${d.id}">
        ${d.label}
      </div>
    `).join('');

    container.querySelectorAll('.day-chip').forEach(chip => {
      chip.addEventListener('click', () => {
        chip.classList.toggle('selected');
      });
    });
  }

  function getSelectedDays(containerId) {
    const container = document.getElementById(containerId);
    if (!container) return [];
    const selected = [];
    container.querySelectorAll('.day-chip.selected').forEach(chip => {
      selected.push(parseInt(chip.getAttribute('data-day')));
    });
    return selected;
  }

  // --- TURMAS ---
  function openTurmaModal(index = null, duplicate = false) {
    if (!state.data) return;
    state.editingTurmaIndex = duplicate ? null : index;
    const isNew = index === null || duplicate;
    const turma = (!isNew && state.data.turmas[index]) 
      ? state.data.turmas[index] 
      : (duplicate && state.data.turmas[index] ? { ...state.data.turmas[index], id: state.data.turmas[index].id + '_COPIA' } : null);

    document.getElementById('modal-turma-title').textContent = isNew ? (duplicate ? 'Duplicar Turma' : 'Nova Turma') : 'Editar Turma';

    const selOferta = document.getElementById('turma-form-oferta');
    selOferta.innerHTML = (state.data.ofertas || []).map(o => `<option value="${o.id}">${o.nome}</option>`).join('');

    const selProf = document.getElementById('turma-form-professor');
    selProf.innerHTML = (state.data.professores || []).map(p => `<option value="${p.id}">${p.tratamento} ${p.nome}</option>`).join('');

    const selMat = document.getElementById('turma-form-material');
    selMat.innerHTML = '<option value="">Nenhum / Não especificado</option>' + 
      (state.data.materiais || []).map(m => `<option value="${m.id}">${m.nome}</option>`).join('');

    if (turma) {
      document.getElementById('turma-form-id').value = turma.id || '';
      selOferta.value = turma.ofertaId || (state.data.ofertas[0]?.id || '');
      selProf.value = turma.professorId || (state.data.professores[0]?.id || '');
      document.getElementById('turma-form-hora').value = turma.horaInicio || '10:00';
      document.getElementById('turma-form-duracao').value = turma.duracaoMinutos || 30;
      const defaultPreco = state.data?.precoCentavos ? (state.data.precoCentavos / 100) : 102;
      document.getElementById('turma-form-preco').value = (turma.precoCentavos ? turma.precoCentavos / 100 : defaultPreco).toFixed(2);
      document.getElementById('turma-form-nivel').value = turma.publico?.nivel || 'iniciante';
      document.getElementById('turma-form-id-min').value = turma.publico?.idadeMin || '';
      document.getElementById('turma-form-id-max').value = turma.publico?.idadeMax || '';
      document.getElementById('turma-form-rotulo').value = turma.publico?.rotulo || '';
      document.getElementById('turma-form-audio').value = turma.audioEpecificoUrl || turma.audioEspecificoUrl || '';
      document.getElementById('turma-form-audio-titulo').value = turma.audioEpecificoTitulo || turma.audioEspecificoTitulo || turma.audioTitulo || '';
      const fotoProfInput = document.getElementById('turma-form-foto-prof');
      if (fotoProfInput) {
        fotoProfInput.value = turma.fotoEspecificaUrl || turma.fotoEpecificaUrl || turma.fotoProfessorUrl || '';
      }
      const bioProfInput = document.getElementById('turma-form-bio-prof');
      if (bioProfInput) {
        const rawBio =
          turma.apresentacaoEspecifica ??
          turma.apresentacaoEpecifica ??
          turma.textoEspecifico ??
          turma.textoEpecifico ??
          turma.mensagemEspecifica ??
          turma.biografiaEspecifica ??
          turma.biografiaProfessor ??
          '';
        bioProfInput.value = Array.isArray(rawBio) ? rawBio.join('\n\n') : (rawBio || '');
      }
      const versiculoProfInput = document.getElementById('turma-form-versiculo-prof');
      if (versiculoProfInput) {
        versiculoProfInput.value = turma.versiculoEspecifico || turma.versiculoEpecifico || turma.versiculoProfessor || '';
      }
      document.getElementById('turma-form-audio-extra').value = turma.audioExtraUrl || turma.audioTrilhaCurricularUrl || turma.audioCurriculoUrl || '';
      document.getElementById('turma-form-audio-extra-titulo').value = turma.audioExtraTitulo || turma.audioTrilhaCurricularTitulo || turma.audioCurriculoTitulo || '';
      selMat.value = turma.materialId || '';
      document.getElementById('turma-form-ordem').value = turma.ordem || 10;
      document.getElementById('turma-form-ativo').checked = turma.ativo !== false;
      setupDaysPicker('turma-days-picker', turma.dias || [1, 2, 3, 4]);
    } else {
      document.getElementById('turma-form-id').value = '';
      selOferta.selectedIndex = 0;
      selProf.selectedIndex = 0;
      document.getElementById('turma-form-hora').value = '10:00';
      document.getElementById('turma-form-duracao').value = 30;
      const defaultPreco = state.data?.precoCentavos ? (state.data.precoCentavos / 100) : 102;
      document.getElementById('turma-form-preco').value = defaultPreco.toFixed(2);
      document.getElementById('turma-form-nivel').value = 'iniciante';
      document.getElementById('turma-form-id-min').value = '6';
      document.getElementById('turma-form-id-max').value = '8';
      document.getElementById('turma-form-rotulo').value = '';
      document.getElementById('turma-form-audio').value = '';
      document.getElementById('turma-form-audio-titulo').value = '';
      if (document.getElementById('turma-form-foto-prof')) document.getElementById('turma-form-foto-prof').value = '';
      if (document.getElementById('turma-form-bio-prof')) document.getElementById('turma-form-bio-prof').value = '';
      if (document.getElementById('turma-form-versiculo-prof')) document.getElementById('turma-form-versiculo-prof').value = '';
      document.getElementById('turma-form-audio-extra').value = '';
      document.getElementById('turma-form-audio-extra-titulo').value = '';
      selMat.value = '';
      document.getElementById('turma-form-ordem').value = ((state.data.turmas || []).length + 1) * 10;
      document.getElementById('turma-form-ativo').checked = true;
      setupDaysPicker('turma-days-picker', [1, 2, 3, 4]);
    }

    openModal('modal-turma');
  }

  function saveTurmaModal() {
    let id = document.getElementById('turma-form-id').value.trim();
    const ofertaId = document.getElementById('turma-form-oferta').value;
    const professorId = document.getElementById('turma-form-professor').value;
    const horaInicio = document.getElementById('turma-form-hora').value.trim();
    const duracaoMinutos = parseInt(document.getElementById('turma-form-duracao').value) || 30;
    const precoCentavos = utils.parseMoney(document.getElementById('turma-form-preco').value);
    const nivel = document.getElementById('turma-form-nivel').value.trim();
    const idadeMin = document.getElementById('turma-form-id-min').value ? parseInt(document.getElementById('turma-form-id-min').value) : null;
    const idadeMax = document.getElementById('turma-form-id-max').value ? parseInt(document.getElementById('turma-form-id-max').value) : null;
    const rotulo = document.getElementById('turma-form-rotulo').value.trim();
    const audioUrl = document.getElementById('turma-form-audio').value.trim();
    const audioTitulo = document.getElementById('turma-form-audio-titulo').value.trim();
    const fotoProfUrl = document.getElementById('turma-form-foto-prof')?.value.trim() || '';
    const bioProfRaw = document.getElementById('turma-form-bio-prof')?.value || '';
    const versiculoProf = document.getElementById('turma-form-versiculo-prof')?.value.trim() || '';
    const audioExtraUrl = document.getElementById('turma-form-audio-extra').value.trim();
    const audioExtraTitulo = document.getElementById('turma-form-audio-extra-titulo').value.trim();
    const materialId = document.getElementById('turma-form-material').value;
    const ordem = parseInt(document.getElementById('turma-form-ordem').value) || 10;
    const ativo = document.getElementById('turma-form-ativo').checked;
    const dias = getSelectedDays('turma-days-picker');

    if (!horaInicio) {
      alert('Informe o horário de início da turma.');
      return;
    }

    if (!id) {
      const horaClean = horaInicio.replace(':', '_');
      const profSlug = professorId.substring(0, 3).toUpperCase();
      id = `${ofertaId.toUpperCase().substring(0, 3)}_${horaClean}_${profSlug}`;
    }

    const publico = { nivel };
    if (idadeMin !== null) publico.idadeMin = idadeMin;
    if (idadeMax !== null) publico.idadeMax = idadeMax;
    if (rotulo) publico.rotulo = rotulo;

    const oldTurma = (state.editingTurmaIndex !== null && state.data.turmas) ? (state.data.turmas[state.editingTurmaIndex] || {}) : {};
    const turmaObj = {
      ...oldTurma,
      id,
      ofertaId,
      publico,
      horaInicio,
      dias,
      duracaoMinutos,
      professorId,
      precoCentavos,
      ativo,
      ordem
    };

    if (audioUrl) {
      turmaObj.audioEpecificoUrl = audioUrl;
    } else {
      delete turmaObj.audioEpecificoUrl;
      delete turmaObj.audioEspecificoUrl;
    }

    if (audioTitulo) {
      turmaObj.audioEpecificoTitulo = audioTitulo;
    } else {
      delete turmaObj.audioEpecificoTitulo;
      delete turmaObj.audioEspecificoTitulo;
    }

    if (fotoProfUrl) {
      turmaObj.fotoEspecificaUrl = fotoProfUrl;
    } else {
      delete turmaObj.fotoEspecificaUrl;
      delete turmaObj.fotoEpecificaUrl;
      delete turmaObj.fotoProfessorUrl;
    }

    const bioProfList = bioProfRaw
      .split(/\n\s*\n/)
      .map(p => p.trim())
      .filter(p => p.length > 0);
    if (bioProfList.length > 0) {
      turmaObj.apresentacaoEspecifica = bioProfList;
    } else {
      delete turmaObj.apresentacaoEspecifica;
      delete turmaObj.apresentacaoEpecifica;
      delete turmaObj.biografiaEspecifica;
      delete turmaObj.biografiaProfessor;
    }

    if (versiculoProf) {
      turmaObj.versiculoEspecifico = versiculoProf;
    } else {
      delete turmaObj.versiculoEspecifico;
      delete turmaObj.versiculoEpecifico;
      delete turmaObj.versiculoProfessor;
    }

    if (audioExtraUrl) {
      turmaObj.audioExtraUrl = audioExtraUrl;
    } else {
      delete turmaObj.audioExtraUrl;
      delete turmaObj.audioTrilhaCurricularUrl;
      delete turmaObj.audioCurriculoUrl;
    }

    if (audioExtraTitulo) {
      turmaObj.audioExtraTitulo = audioExtraTitulo;
    } else {
      delete turmaObj.audioExtraTitulo;
      delete turmaObj.audioTrilhaCurricularTitulo;
      delete turmaObj.audioCurriculoTitulo;
    }

    if (materialId) turmaObj.materialId = materialId;
    else delete turmaObj.materialId;

    if (!state.data.turmas) state.data.turmas = [];

    if (state.editingTurmaIndex !== null) {
      state.data.turmas[state.editingTurmaIndex] = turmaObj;
      utils.showToast('Turma atualizada!', 'success');
    } else {
      state.data.turmas.push(turmaObj);
      utils.showToast('Nova turma adicionada!', 'success');
    }

    utils.markUnsaved();
    closeAllModals();
    renderAll();
  }

  // --- PROFESSORES ---
  function getMateriaOptionsForProfessor() {
    const optionsMap = new Map();
    (state.data?.ofertas || []).forEach(o => {
      if (o.id) optionsMap.set(o.id, o.nome || o.id);
    });
    (state.data?.materias || []).forEach(m => {
      if (m.id && !optionsMap.has(m.id)) optionsMap.set(m.id, m.nome || m.id);
    });
    if (!optionsMap.has('astronomia-e-fe')) {
      optionsMap.set('astronomia-e-fe', 'Astronomia e Fé');
    }
    return Array.from(optionsMap.entries()).map(([id, nome]) => ({ id, nome }));
  }

  function addProfessorMateriaRow(initialKey = '', initialConfig = {}) {
    const container = document.getElementById('prof-materias-custom-list');
    if (!container) return;

    const options = getMateriaOptionsForProfessor();
    const isKnownKey = !initialKey || options.some(o => o.id === initialKey);
    const selectVal = initialKey ? (isKnownKey ? initialKey : '__custom__') : (options[0]?.id || '__custom__');

    const row = document.createElement('div');
    row.className = 'prof-materia-custom-item';
    row.style.background = 'var(--bg-elevated, rgba(0, 0, 0, 0.03))';
    row.style.border = '1px solid var(--border-subtle)';
    row.style.borderRadius = '10px';
    row.style.padding = '12px';

    const bioText = Array.isArray(initialConfig.biografia)
      ? initialConfig.biografia.join('\n\n')
      : (initialConfig.biografia || '');
    const audioUrl = initialConfig.audio?.url || initialConfig.audioUrl || '';
    const audioDesc = initialConfig.audio?.descricao || initialConfig.audioDescricao || '';

    row.innerHTML = `
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; gap: 8px;">
        <strong style="font-size: 13px; color: var(--text-main);">✨ Apresentação Exclusiva da Matéria</strong>
        <button type="button" class="btn btn-ghost btn-sm btn-remove-prof-materia" style="color: var(--danger);">🗑️ Remover</button>
      </div>
      <div class="form-grid">
        <div class="form-group">
          <label class="form-label">Matéria / Disciplina <span class="req">*</span></label>
          <select class="form-select prof-mat-select">
            ${options.map(o => `<option value="${utils.escapeHtml(o.id)}" ${selectVal === o.id ? 'selected' : ''}>${utils.escapeHtml(o.nome)} (${utils.escapeHtml(o.id)})</option>`).join('')}
            <option value="__custom__" ${selectVal === '__custom__' ? 'selected' : ''}>➕ Outra matéria (digitar código/slug)...</option>
          </select>
        </div>
        <div class="form-group prof-mat-custom-key-group" style="display: ${selectVal === '__custom__' ? 'block' : 'none'};">
          <label class="form-label">Código / Slug da Matéria <span class="req">*</span></label>
          <input type="text" class="form-input prof-mat-custom-key" placeholder="ex: astronomia-e-fe" value="${utils.escapeHtml(!isKnownKey ? initialKey : '')}" />
        </div>
        <div class="form-group form-full">
          <label class="form-label">Imagem de Fundo Exclusiva desta Matéria (opcional)</label>
          <input type="text" class="form-input prof-mat-foto" placeholder="ex: assets/img/ticiano-astronomia.png (em branco = usa a foto padrão)" value="${utils.escapeHtml(initialConfig.fotoUrl || '')}" />
        </div>
        <div class="form-group form-full">
          <label class="form-label">Biografia / Apresentação Exclusiva desta Matéria (opcional)</label>
          <textarea class="form-textarea prof-mat-bio" rows="4" placeholder="Separe cada parágrafo com uma linha em branco (em branco = usa a biografia padrão)...">${utils.escapeHtml(bioText)}</textarea>
        </div>
        <div class="form-group form-full">
          <label class="form-label">Versículo Bíblico Exclusivo (opcional)</label>
          <input type="text" class="form-input prof-mat-versiculo" placeholder="Em branco = usa o versículo padrão do professor" value="${utils.escapeHtml(initialConfig.versiculo || '')}" />
        </div>
        <div class="form-group">
          <label class="form-label">Áudio de Apresentação Exclusivo (opcional)</label>
          <input type="text" class="form-input prof-mat-audio-url" placeholder="ex: assets/audio/turmas/..." value="${utils.escapeHtml(audioUrl)}" />
        </div>
        <div class="form-group">
          <label class="form-label">Descrição do Áudio Exclusivo (opcional)</label>
          <input type="text" class="form-input prof-mat-audio-desc" placeholder="ex: Ouça a apresentação da matéria" value="${utils.escapeHtml(audioDesc)}" />
        </div>
      </div>
    `;

    const sel = row.querySelector('.prof-mat-select');
    const customGroup = row.querySelector('.prof-mat-custom-key-group');
    sel.addEventListener('change', () => {
      customGroup.style.display = sel.value === '__custom__' ? 'block' : 'none';
    });

    row.querySelector('.btn-remove-prof-materia').addEventListener('click', () => {
      row.remove();
    });

    container.appendChild(row);
  }

  function renderProfessorMateriasList(apresentacoesPorMateria) {
    const container = document.getElementById('prof-materias-custom-list');
    if (!container) return;
    container.innerHTML = '';
    if (!apresentacoesPorMateria || typeof apresentacoesPorMateria !== 'object') return;

    Object.entries(apresentacoesPorMateria).forEach(([matKey, cfg]) => {
      if (cfg && typeof cfg === 'object') {
        addProfessorMateriaRow(matKey, cfg);
      }
    });
  }

  function collectProfessorMateriasList(tratamento, nome) {
    const container = document.getElementById('prof-materias-custom-list');
    if (!container) return null;
    const rows = container.querySelectorAll('.prof-materia-custom-item');
    const result = {};

    rows.forEach(row => {
      const selVal = row.querySelector('.prof-mat-select')?.value;
      const customVal = row.querySelector('.prof-mat-custom-key')?.value.trim();
      const rawKey = selVal === '__custom__' ? customVal : selVal;
      const matKey = utils.slugify(rawKey || '');
      if (!matKey) return;

      const fotoUrl = row.querySelector('.prof-mat-foto')?.value.trim() || '';
      const bioRaw = row.querySelector('.prof-mat-bio')?.value || '';
      const versiculo = row.querySelector('.prof-mat-versiculo')?.value.trim() || '';
      const audioUrl = row.querySelector('.prof-mat-audio-url')?.value.trim() || '';
      const audioDesc = row.querySelector('.prof-mat-audio-desc')?.value.trim() || '';

      const biografia = bioRaw
        .split(/\n\s*\n/)
        .map(p => p.trim())
        .filter(p => p.length > 0);

      const entry = {};
      if (fotoUrl) entry.fotoUrl = fotoUrl;
      if (biografia.length > 0) entry.biografia = biografia;
      if (versiculo) entry.versiculo = versiculo;
      if (audioUrl) {
        entry.audio = {
          url: audioUrl,
          descricao: audioDesc || `Conheça ${tratamento} ${nome} em sua própria voz.`
        };
      }

      if (Object.keys(entry).length > 0) {
        result[matKey] = entry;
      }
    });

    return Object.keys(result).length > 0 ? result : null;
  }

  function openProfessorModal(index = null) {
    if (!state.data) return;
    state.editingProfIndex = index;
    const isNew = index === null;
    const prof = !isNew ? state.data.professores[index] : null;

    document.getElementById('modal-prof-title').textContent = isNew ? 'Novo Professor' : 'Editar Professor';

    if (prof) {
      document.getElementById('prof-form-id').value = prof.id || '';
      document.getElementById('prof-form-nome').value = prof.nome || '';
      document.getElementById('prof-form-tratamento').value = prof.tratamento || 'Teacher';
      document.getElementById('prof-form-foto').value = prof.fotoUrl || '';
      document.getElementById('prof-form-audio-url').value = prof.audio?.url || '';
      document.getElementById('prof-form-audio-desc').value = prof.audio?.descricao || '';
      document.getElementById('prof-form-bio').value = (prof.biografia || []).join('\n\n');
      document.getElementById('prof-form-versiculo').value = prof.versiculo || '';
      document.getElementById('prof-form-instagram').value = prof.instagram || '';
      document.getElementById('prof-form-ativo').checked = prof.ativo !== false;
      renderProfessorMateriasList(prof.apresentacoesPorMateria);
    } else {
      document.getElementById('prof-form-id').value = '';
      document.getElementById('prof-form-nome').value = '';
      document.getElementById('prof-form-tratamento').value = 'Teacher';
      document.getElementById('prof-form-foto').value = '';
      document.getElementById('prof-form-audio-url').value = '';
      document.getElementById('prof-form-audio-desc').value = '';
      document.getElementById('prof-form-bio').value = '';
      document.getElementById('prof-form-versiculo').value = '';
      document.getElementById('prof-form-instagram').value = '';
      document.getElementById('prof-form-ativo').checked = true;
      renderProfessorMateriasList(null);
    }

    const nomeInput = document.getElementById('prof-form-nome');
    const idInput = document.getElementById('prof-form-id');
    nomeInput.oninput = () => {
      if (isNew) {
        idInput.value = utils.slugify(nomeInput.value);
      }
    };

    openModal('modal-professor');
  }

  function saveProfessorModal() {
    let id = document.getElementById('prof-form-id').value.trim();
    const nome = document.getElementById('prof-form-nome').value.trim();
    const tratamento = document.getElementById('prof-form-tratamento').value.trim();
    const fotoUrl = document.getElementById('prof-form-foto').value.trim();
    const audioUrl = document.getElementById('prof-form-audio-url').value.trim();
    const audioDesc = document.getElementById('prof-form-audio-desc').value.trim();
    const bioRaw = document.getElementById('prof-form-bio').value;
    const versiculo = document.getElementById('prof-form-versiculo').value.trim();
    const instagram = document.getElementById('prof-form-instagram').value.trim();
    const ativo = document.getElementById('prof-form-ativo').checked;

    if (!nome) {
      alert('Informe o nome do professor.');
      return;
    }

    if (!id) id = utils.slugify(nome);

    const biografia = bioRaw
      .split(/\n\s*\n/)
      .map(p => p.trim())
      .filter(p => p.length > 0);

    const oldProf = (state.editingProfIndex !== null && state.data.professores)
      ? (state.data.professores[state.editingProfIndex] || {})
      : {};

    const profObj = {
      ...oldProf,
      id,
      nome,
      tratamento: tratamento || 'Professor(a)',
      fotoUrl: fotoUrl || null,
      rota: `professor.html?professor=${encodeURIComponent(id)}`,
      biografia,
      ativo
    };

    if (versiculo) profObj.versiculo = versiculo;
    else delete profObj.versiculo;

    if (instagram) profObj.instagram = instagram;
    else delete profObj.instagram;

    if (audioUrl) {
      profObj.audio = {
        url: audioUrl,
        descricao: audioDesc || `Conheça ${tratamento} ${nome} em sua própria voz.`
      };
    } else {
      delete profObj.audio;
    }

    const apresentacoesPorMateria = collectProfessorMateriasList(tratamento || 'Professor(a)', nome);
    if (apresentacoesPorMateria) {
      profObj.apresentacoesPorMateria = apresentacoesPorMateria;
    } else {
      delete profObj.apresentacoesPorMateria;
    }

    if (!state.data.professores) state.data.professores = [];

    if (state.editingProfIndex !== null) {
      state.data.professores[state.editingProfIndex] = profObj;
      utils.showToast('Professor atualizado!', 'success');
    } else {
      state.data.professores.push(profObj);
      utils.showToast('Professor cadastrado!', 'success');
    }

    utils.markUnsaved();
    closeAllModals();
    renderAll();
  }

  // --- DEPOIMENTOS ---
  function openDepoimentoModal(index = null) {
    if (!state.data) return;
    state.editingDepoimentoIndex = index;
    const isNew = index === null;
    const dep = !isNew ? state.data.depoimentos[index] : null;

    document.getElementById('modal-depo-title').textContent = isNew ? 'Novo Depoimento' : 'Editar Depoimento';

    const selProf = document.getElementById('depo-form-professor');
    selProf.innerHTML = '<option value="">Sem professor específico / Geral</option>' + 
      (state.data.professores || []).map(p => `<option value="${p.id}">${p.tratamento} ${p.nome}</option>`).join('');

    const tipoSelect = document.getElementById('depo-form-tipo');
    const boxTexto = document.getElementById('depo-box-texto');
    const boxAudio = document.getElementById('depo-box-audio');

    tipoSelect.onchange = () => {
      if (tipoSelect.value === 'audio') {
        boxTexto.style.display = 'none';
        boxAudio.style.display = 'flex';
      } else {
        boxTexto.style.display = 'flex';
        boxAudio.style.display = 'none';
      }
    };

    if (dep) {
      selProf.value = dep.professorId || '';
      document.getElementById('depo-form-materia').value = dep.materia || 'inglês';
      document.getElementById('depo-form-autor').value = dep.autor || '';
      document.getElementById('depo-form-autordesc').value = dep.autorDesc || '';
      document.getElementById('depo-form-estado').value = dep.estado || 'SP';
      tipoSelect.value = dep.tipo || 'texto';
      document.getElementById('depo-form-texto').value = dep.texto || '';
      document.getElementById('depo-form-audiourl').value = dep.audioUrl || '';
      document.getElementById('depo-form-audiotipo').value = dep.audioTipo || 'audio/ogg; codecs=opus';
    } else {
      selProf.selectedIndex = 0;
      document.getElementById('depo-form-materia').value = 'inglês';
      document.getElementById('depo-form-autor').value = '';
      document.getElementById('depo-form-autordesc').value = '';
      document.getElementById('depo-form-estado').value = 'SP';
      tipoSelect.value = 'texto';
      document.getElementById('depo-form-texto').value = '';
      document.getElementById('depo-form-audiourl').value = '';
      document.getElementById('depo-form-audiotipo').value = 'audio/ogg; codecs=opus';
    }

    tipoSelect.onchange();
    openModal('modal-depoimento');
  }

  function saveDepoimentoModal() {
    const professorId = document.getElementById('depo-form-professor').value || null;
    const materia = document.getElementById('depo-form-materia').value.trim() || 'geral';
    const autor = document.getElementById('depo-form-autor').value.trim();
    const autorDesc = document.getElementById('depo-form-autordesc').value.trim();
    const estado = document.getElementById('depo-form-estado').value.trim();
    const tipo = document.getElementById('depo-form-tipo').value;
    const texto = document.getElementById('depo-form-texto').value.trim();
    const audioUrl = document.getElementById('depo-form-audiourl').value.trim();
    const audioTipo = document.getElementById('depo-form-audiotipo').value.trim();

    if (!autor) {
      alert('Informe o nome do autor do depoimento.');
      return;
    }

    const depoObj = { tipo, autor, estado };
    if (professorId) depoObj.professorId = professorId;
    if (materia) depoObj.materia = materia;
    if (autorDesc) depoObj.autorDesc = autorDesc;

    if (tipo === 'audio') {
      if (!audioUrl) { alert('Informe a URL do arquivo de áudio.'); return; }
      depoObj.audioUrl = audioUrl;
      depoObj.audioTipo = audioTipo || 'audio/ogg; codecs=opus';
    } else {
      if (!texto) { alert('Informe o texto do depoimento.'); return; }
      depoObj.texto = texto;
    }

    if (!state.data.depoimentos) state.data.depoimentos = [];

    if (state.editingDepoimentoIndex !== null) {
      state.data.depoimentos[state.editingDepoimentoIndex] = depoObj;
      utils.showToast('Depoimento atualizado!', 'success');
    } else {
      state.data.depoimentos.push(depoObj);
      utils.showToast('Depoimento adicionado!', 'success');
    }

    utils.markUnsaved();
    closeAllModals();
    renderAll();
  }

  // --- MATERIAIS ---
  function openMaterialModal(index = null) {
    if (!state.data) return;
    state.editingMaterialIndex = index;
    const isNew = index === null;
    const mat = !isNew ? state.data.materiais[index] : null;

    document.getElementById('modal-mat-title').textContent = isNew ? 'Novo Material' : 'Editar Material';

    if (mat) {
      document.getElementById('mat-form-id').value = mat.id || '';
      document.getElementById('mat-form-nome').value = mat.nome || '';
      document.getElementById('mat-form-id-min').value = mat.idadeMin || '';
      document.getElementById('mat-form-id-max').value = mat.idadeMax || '';
      document.getElementById('mat-form-preco').value = (mat.precoCentavos ? mat.precoCentavos / 100 : 0).toFixed(2);
      document.getElementById('mat-form-parcelas').value = mat.maxParcelas || 12;
      document.getElementById('mat-form-frete').checked = mat.frete !== false;
    } else {
      document.getElementById('mat-form-id').value = '';
      document.getElementById('mat-form-nome').value = '';
      document.getElementById('mat-form-id-min').value = '';
      document.getElementById('mat-form-id-max').value = '';
      document.getElementById('mat-form-preco').value = '0.00';
      document.getElementById('mat-form-parcelas').value = 12;
      document.getElementById('mat-form-frete').checked = true;
    }

    openModal('modal-material');
  }

  function saveMaterialModal() {
    let id = document.getElementById('mat-form-id').value.trim();
    const nome = document.getElementById('mat-form-nome').value.trim();
    const idadeMin = document.getElementById('mat-form-id-min').value ? parseInt(document.getElementById('mat-form-id-min').value) : null;
    const idadeMax = document.getElementById('mat-form-id-max').value ? parseInt(document.getElementById('mat-form-id-max').value) : null;
    const precoCentavos = utils.parseMoney(document.getElementById('mat-form-preco').value);
    const maxParcelas = parseInt(document.getElementById('mat-form-parcelas').value) || 12;
    const frete = document.getElementById('mat-form-frete').checked;

    if (!nome) { alert('Informe o nome do material didático.'); return; }
    if (!id) id = utils.slugify(nome);

    const matObj = { id, nome, precoCentavos, maxParcelas, frete };
    if (idadeMin !== null) matObj.idadeMin = idadeMin;
    if (idadeMax !== null) matObj.idadeMax = idadeMax;

    if (!state.data.materiais) state.data.materiais = [];

    if (state.editingMaterialIndex !== null) {
      state.data.materiais[state.editingMaterialIndex] = matObj;
      utils.showToast('Material atualizado!', 'success');
    } else {
      state.data.materiais.push(matObj);
      utils.showToast('Material cadastrado!', 'success');
    }

    utils.markUnsaved();
    closeAllModals();
    renderAll();
  }

  // --- MATÉRIAS E OFERTAS ---
  function openMateriaModal(index = null) {
    if (!state.data) return;
    state.editingMateriaIndex = index;
    const isNew = index === null;
    const m = !isNew ? state.data.materias[index] : null;

    document.getElementById('modal-materia-title').textContent = isNew ? 'Nova Matéria' : 'Editar Matéria';
    const defaultPreco = state.data?.precoCentavos ? (state.data.precoCentavos / 100) : 102;
    if (m) {
      document.getElementById('materia-form-id').value = m.id || '';
      document.getElementById('materia-form-nome').value = m.nome || '';
      document.getElementById('materia-form-carga').value = m.cargaSemanalMinutos || 120;
      document.getElementById('materia-form-preco').value = (m.precoCentavos ? m.precoCentavos / 100 : defaultPreco).toFixed(2);
    } else {
      document.getElementById('materia-form-id').value = '';
      document.getElementById('materia-form-nome').value = '';
      document.getElementById('materia-form-carga').value = 120;
      document.getElementById('materia-form-preco').value = defaultPreco.toFixed(2);
    }
    openModal('modal-materia');
  }

  function saveMateriaModal() {
    let id = document.getElementById('materia-form-id').value.trim();
    const nome = document.getElementById('materia-form-nome').value.trim();
    const cargaSemanalMinutos = parseInt(document.getElementById('materia-form-carga').value) || 120;
    const precoCentavos = utils.parseMoney(document.getElementById('materia-form-preco').value);

    if (!nome) { alert('Informe o nome da matéria.'); return; }
    if (!id) id = utils.slugify(nome);

    const oldM = (state.editingMateriaIndex !== null && state.data.materias) ? (state.data.materias[state.editingMateriaIndex] || {}) : {};
    const mObj = {
      ...oldM,
      id,
      nome,
      cargaSemanalMinutos,
      precoCentavos,
      rota: oldM.rota || `materia.html?materia=${encodeURIComponent(id)}`,
      ofertaIds: oldM.ofertaIds || [id]
    };

    if (!state.data.materias) state.data.materias = [];

    if (state.editingMateriaIndex !== null) {
      state.data.materias[state.editingMateriaIndex] = mObj;
    } else {
      state.data.materias.push(mObj);
    }

    utils.markUnsaved();
    closeAllModals();
    renderAll();
  }

  function openOfertaModal(index = null) {
    if (!state.data) return;
    state.editingOfertaIndex = index;
    const isNew = index === null;
    const o = !isNew ? state.data.ofertas[index] : null;

    document.getElementById('modal-oferta-title').textContent = isNew ? 'Nova Oferta' : 'Editar Oferta';
    const selMat = document.getElementById('oferta-form-materia');
    selMat.innerHTML = (state.data.materias || []).map(m => `<option value="${m.id}">${m.nome}</option>`).join('');

    if (o) {
      document.getElementById('oferta-form-id').value = o.id || '';
      document.getElementById('oferta-form-nome').value = o.nome || '';
      selMat.value = o.materiaId || (state.data.materias[0]?.id || '');
      document.getElementById('oferta-form-ativo').checked = o.ativo !== false;
    } else {
      document.getElementById('oferta-form-id').value = '';
      document.getElementById('oferta-form-nome').value = '';
      selMat.selectedIndex = 0;
      document.getElementById('oferta-form-ativo').checked = true;
    }
    openModal('modal-oferta');
  }

  function saveOfertaModal() {
    let id = document.getElementById('oferta-form-id').value.trim();
    const nome = document.getElementById('oferta-form-nome').value.trim();
    const materiaId = document.getElementById('oferta-form-materia').value;
    const ativo = document.getElementById('oferta-form-ativo').checked;

    if (!nome) { alert('Informe o nome da oferta.'); return; }
    if (!id) id = utils.slugify(nome);

    const oObj = {
      id,
      nome,
      materiaId,
      rota: `turmas/turmas-${encodeURIComponent(id)}.html`,
      ativo
    };

    if (!state.data.ofertas) state.data.ofertas = [];

    if (state.editingOfertaIndex !== null) {
      state.data.ofertas[state.editingOfertaIndex] = oObj;
    } else {
      state.data.ofertas.push(oObj);
    }

    utils.markUnsaved();
    closeAllModals();
    renderAll();
  }

  function openPlanoItemModal(index = null) {
    if (!state.data) return;
    if (!state.data.planoValores) {
      state.data.planoValores = { itens: [] };
    }
    state.editingPlanoItemIndex = index;
    const isNew = index === null;
    const it = !isNew ? state.data.planoValores.itens[index] : null;

    document.getElementById('modal-plano-item-title').textContent = isNew ? 'Novo Item na Tabela de Valores' : 'Editar Item da Tabela de Valores';

    if (it) {
      document.getElementById('plano-item-materia').value = it.materia || '';
      document.getElementById('plano-item-carga').value = it.carga || '';
      document.getElementById('plano-item-com-alianca').value = it.comAlianca || '';
      document.getElementById('plano-item-sem-alianca').value = it.semAlianca || '';
    } else {
      document.getElementById('plano-item-materia').value = '';
      document.getElementById('plano-item-carga').value = '4h aula + 1,3h';
      document.getElementById('plano-item-com-alianca').value = 'R$ 53,00';
      document.getElementById('plano-item-sem-alianca').value = 'R$ 59,00';
    }

    openModal('modal-plano-item');
  }

  function savePlanoItemModal() {
    const materia = document.getElementById('plano-item-materia').value.trim();
    const carga = document.getElementById('plano-item-carga').value.trim();
    const comAlianca = document.getElementById('plano-item-com-alianca').value.trim();
    const semAlianca = document.getElementById('plano-item-sem-alianca').value.trim();

    if (!materia) {
      alert('Por favor, informe o nome da matéria.');
      return;
    }
    if (!carga) {
      alert('Por favor, informe a carga horária semanal.');
      return;
    }
    if (!comAlianca || !semAlianca) {
      alert('Por favor, informe os valores com e sem aliança.');
      return;
    }

    if (!state.data.planoValores) {
      state.data.planoValores = { itens: [] };
    }
    if (!Array.isArray(state.data.planoValores.itens)) {
      state.data.planoValores.itens = [];
    }

    const newItem = {
      materia,
      carga,
      comAlianca,
      semAlianca
    };

    if (state.editingPlanoItemIndex === null) {
      state.data.planoValores.itens.push(newItem);
      utils.showToast(`Matéria "${materia}" adicionada ao plano de valores!`);
    } else {
      state.data.planoValores.itens[state.editingPlanoItemIndex] = newItem;
      utils.showToast(`Matéria "${materia}" atualizada com sucesso!`);
    }

    closeAllModals();
    utils.markUnsaved();
    renderAll();
  }

  function savePlanoPromocao() {
    if (!state.data) return;
    if (!state.data.planoValores) {
      state.data.planoValores = { itens: [] };
    }

    const tituloModal = document.getElementById('plano-titulo-modal')?.value.trim() || 'Conheça o Plano de Valores';
    const subtituloModal = document.getElementById('plano-subtitulo-modal')?.value.trim() || 'Confira abaixo a relação de matérias, carga horária, valores e promoções:';
    const tituloPromo = document.getElementById('plano-promo-titulo')?.value.trim() || 'PROMOÇÃO COM ALIANÇA';
    const textoPromo = document.getElementById('plano-promo-texto')?.value.trim() || '';
    const regra1 = document.getElementById('plano-promo-regra1')?.value.trim();
    const regra2 = document.getElementById('plano-promo-regra2')?.value.trim();

    const regras = [];
    if (regra1) regras.push(regra1);
    if (regra2) regras.push(regra2);

    state.data.planoValores.titulo = tituloModal;
    state.data.planoValores.subtitulo = subtituloModal;
    state.data.planoValores.promocao = {
      titulo: tituloPromo,
      texto: textoPromo,
      regras: regras
    };

    utils.showToast('Textos e regras da promoção atualizados com sucesso!');
    utils.markUnsaved();
    renderAll();
  }

  // --- CONFIGURAÇÃO DE AÇÕES GLOBAIS ---
  function setupGlobalActions() {
    document.getElementById('btn-save-global')?.addEventListener('click', saveAllData);
    document.getElementById('btn-save-unsaved-bar')?.addEventListener('click', saveAllData);

    document.getElementById('btn-pick-file')?.addEventListener('click', pickJsonFile);
    document.getElementById('btn-download-backup')?.addEventListener('click', () => downloadJsonFile());

    // Input file tradicional fallback
    const inputOpen = document.getElementById('input-open-json');
    if (inputOpen) {
      inputOpen.addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          try {
            const json = JSON.parse(reader.result);
            loadJsonData(json, file.name);
          } catch (err) {
            alert(`Falha ao ler o arquivo JSON: ${err.message}`);
          }
        };
        reader.readAsText(file);
      });
    }

    document.getElementById('btn-add-turma')?.addEventListener('click', () => openTurmaModal());
    document.getElementById('btn-add-professor')?.addEventListener('click', () => openProfessorModal());
    document.getElementById('btn-add-prof-materia')?.addEventListener('click', () => addProfessorMateriaRow());
    document.getElementById('btn-add-depoimento')?.addEventListener('click', () => openDepoimentoModal());
    document.getElementById('btn-add-materia')?.addEventListener('click', () => openMateriaModal());
    document.getElementById('btn-add-oferta')?.addEventListener('click', () => openOfertaModal());
    document.getElementById('btn-add-material')?.addEventListener('click', () => openMaterialModal());
    document.getElementById('btn-add-plano-item')?.addEventListener('click', () => openPlanoItemModal());

    document.getElementById('btn-save-turma-modal')?.addEventListener('click', saveTurmaModal);
    document.getElementById('btn-save-prof-modal')?.addEventListener('click', saveProfessorModal);
    document.getElementById('btn-save-depo-modal')?.addEventListener('click', saveDepoimentoModal);
    document.getElementById('btn-save-material-modal')?.addEventListener('click', saveMaterialModal);
    document.getElementById('btn-save-materia-modal')?.addEventListener('click', saveMateriaModal);
    document.getElementById('btn-save-oferta-modal')?.addEventListener('click', saveOfertaModal);
    document.getElementById('btn-save-plano-item-modal')?.addEventListener('click', savePlanoItemModal);
    document.getElementById('btn-save-plano-promo')?.addEventListener('click', savePlanoPromocao);

    document.getElementById('search-plano-valores')?.addEventListener('input', () => renderPlanoValores());

    document.getElementById('btn-export-json')?.addEventListener('click', () => downloadJsonFile());

    const importInput = document.getElementById('input-import-json');
    if (importInput) {
      importInput.addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          try {
            const imported = JSON.parse(reader.result);
            if (!imported.professores || !imported.turmas) {
              throw new Error('Arquivo JSON inválido.');
            }
            if (confirm('Carregar este arquivo JSON na tela? Suas alterações não salvas serão substituídas.')) {
              loadJsonData(imported, file.name);
            }
          } catch (err) {
            alert(`Falha ao ler arquivo: ${err.message}`);
          }
        };
        reader.readAsText(file);
      });
    }
  }

  // Funções expostas para chamadas inline (onclick="app...")
  window.app = {
    login: handleLogin,
    logout: handleLogout,
    changePassword: handleChangePassword,
    resetPassword: handleResetPassword,
    pickFile: pickJsonFile,
    saveData: saveAllData,
    downloadFile: downloadJsonFile,
    editTurma: (idx) => openTurmaModal(idx, false),
    duplicateTurma: (idx) => openTurmaModal(idx, true),
    deleteTurma: (idx) => {
      const t = state.data.turmas[idx];
      if (confirm(`Deseja realmente excluir a turma "${t.id}" (${t.horaInicio})?`)) {
        state.data.turmas.splice(idx, 1);
        utils.markUnsaved();
        utils.showToast('Turma excluída!', 'warning');
        renderAll();
      }
    },
    editProfessor: (idx) => openProfessorModal(idx),
    deleteProfessor: (idx) => {
      const p = state.data.professores[idx];
      const count = (state.data.turmas || []).filter(t => t.professorId === p.id).length;
      if (count > 0 && !confirm(`O professor "${p.nome}" tem ${count} turma(s) vinculada(s). Excluir mesmo assim?`)) return;
      if (count === 0 && !confirm(`Excluir o professor "${p.nome}"?`)) return;
      state.data.professores.splice(idx, 1);
      utils.markUnsaved();
      utils.showToast('Professor excluído!', 'warning');
      renderAll();
    },
    editDepoimento: (idx) => openDepoimentoModal(idx),
    deleteDepoimento: (idx) => {
      const d = state.data.depoimentos[idx];
      if (confirm(`Excluir depoimento de "${d.autor}"?`)) {
        state.data.depoimentos.splice(idx, 1);
        utils.markUnsaved();
        utils.showToast('Depoimento excluído!', 'warning');
        renderAll();
      }
    },
    editMateria: (idx) => openMateriaModal(idx),
    deleteMateria: (idx) => {
      const m = state.data.materias[idx];
      if (confirm(`Excluir a matéria "${m.nome}"?`)) {
        state.data.materias.splice(idx, 1);
        utils.markUnsaved();
        renderAll();
      }
    },
    editOferta: (idx) => openOfertaModal(idx),
    deleteOferta: (idx) => {
      const o = state.data.ofertas[idx];
      if (confirm(`Excluir a oferta "${o.nome}"?`)) {
        state.data.ofertas.splice(idx, 1);
        utils.markUnsaved();
        renderAll();
      }
    },
    editMaterial: (idx) => openMaterialModal(idx),
    deleteMaterial: (idx) => {
      const m = state.data.materiais[idx];
      if (confirm(`Excluir o material "${m.nome}"?`)) {
        state.data.materiais.splice(idx, 1);
        utils.markUnsaved();
        renderAll();
      }
    },
    editPlanoItem: (idx) => openPlanoItemModal(idx),
    deletePlanoItem: (idx) => {
      const it = state.data.planoValores?.itens[idx];
      if (!it) return;
      if (confirm(`Excluir a matéria "${it.materia}" do plano de valores?`)) {
        state.data.planoValores.itens.splice(idx, 1);
        utils.markUnsaved();
        utils.showToast('Item excluído da tabela!', 'warning');
        renderAll();
      }
    },
    movePlanoItem: (idx, direction) => {
      const itens = state.data.planoValores?.itens;
      if (!itens) return;
      const targetIdx = idx + direction;
      if (targetIdx < 0 || targetIdx >= itens.length) return;
      const temp = itens[idx];
      itens[idx] = itens[targetIdx];
      itens[targetIdx] = temp;
      utils.markUnsaved();
      renderAll();
    },
    runMigrations: runPendingMigrations,
    downloadServerVersion: (fn) => {
      if (!fn) return;
      const url = state.serverMode === 'php'
        ? `${PHP_API_URL}?action=download&file=${encodeURIComponent(fn)}`
        : `/api/download?file=${encodeURIComponent(fn)}`;
      window.location.href = url;
    },
    restoreServerBackup: async (fn) => {
      if (!confirm(`Restaurar a versão "${fn}"?\n\nEla será publicada como a nova versão mais recente do site (nenhuma versão anterior será apagada).`)) return;
      try {
        const endpoint = state.serverMode === 'php'
          ? `${PHP_API_URL}?action=restore`
          : '/api/restore';
        const headers = { 'Content-Type': 'application/json' };
        if (state.serverMode === 'php' && state.csrfToken) {
          headers['X-CSRF-Token'] = state.csrfToken;
        }
        const res = await fetch(endpoint, {
          method: 'POST',
          credentials: 'same-origin',
          headers,
          body: JSON.stringify({ arquivo: fn })
        });
        const json = await res.json().catch(() => ({}));
        if (res.status === 401 && state.serverMode === 'php') {
          state.serverAuthenticated = false;
          showLockScreen();
          utils.showToast('Sessão expirada. Faça login novamente.', 'warning');
          return;
        }
        if (!res.ok || !json.sucesso) {
          throw new Error(json.erro || 'Não foi possível restaurar a versão.');
        }
        state.data = json.data;
        state.currentVersion = json.version || state.currentVersion;
        if (json.filename) {
          state.loadedFileName = state.serverMode === 'php' && json.version
            ? `MySQL • Versão v${json.version}`
            : (json.version ? `Versão v${json.version} (${json.filename})` : json.filename);
          updateFileStatusUI(state.loadedFileName);
        }
        utils.markSaved();
        renderAll();
        utils.showToast(`✅ ${json.mensagem || 'Versão restaurada com sucesso!'}`, 'success');
      } catch (err) {
        alert('Erro ao restaurar: ' + err.message);
      }
    },
    restoreLocalBackup: (idx) => {
      const item = window._cachedBackups && window._cachedBackups[idx];
      if (!item || !item.data) return;
      if (confirm(`Deseja restaurar o rascunho de "${item.dataHora}"?`)) {
        state.data = item.data;
        utils.markUnsaved();
        renderAll();
        utils.showToast('Rascunho restaurado com sucesso!', 'success');
      }
    }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
