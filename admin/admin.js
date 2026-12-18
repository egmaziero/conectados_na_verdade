/**
 * CONECTADOS NA VERDADE - PAINEL ADMINISTRATIVO (MySQL via API PHP)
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
  const PHP_MEDIA_API_URL = `${SITE_ROOT_URL}api/media.php`;

  // Estado global da aplicação
  const state = {
    data: null,
    loadedFileName: 'Banco de Dados MySQL',
    serverMode: 'local', // 'php' | 'local'
    storage: 'mysql',
    dbConnected: false,
    dbError: null,
    backendError: null,
    serverAuthenticated: false,
    serverWritable: true,
    csrfToken: null,
    currentVersion: null,
    hasUnsavedChanges: false,
    activeTab: 'dashboard',
    filterTurmas: { search: '', oferta: '', professor: '', serie: '', status: '' },
    filterProfessores: { search: '', status: '' },
    filterDepoimentos: { search: '', professor: '', tipo: '' },
    filterMedia: { search: '', type: 'all', folder: '', usage: '', sort: 'path', view: 'grid' },
    media: {
      files: [],
      folders: ['assets/img', 'assets/icons', 'assets/audio', 'assets/depoimentos', 'assets/materiais'],
      roots: ['assets/img', 'assets/icons', 'assets/audio', 'assets/depoimentos', 'assets/materiais'],
      stats: null,
      limits: null,
      writable: true,
      loaded: false,
      loading: false,
      error: null,
      versionBust: {}
    },
    mediaPicker: {
      targetInputId: null,
      targetInputEl: null,
      onSelect: null,
      category: 'all',
      defaultFolder: 'assets/img',
      search: '',
      folder: ''
    },
    mediaReplaceTargetPath: null,
    editingTurmaIndex: null,
    editingProfIndex: null,
    editingDepoimentoIndex: null,
    editingMateriaIndex: null,
    editingOfertaIndex: null,
    editingMaterialIndex: null,
    editingMaterialItems: [],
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

    formatMoneyInput(cents) {
      if (cents == null || isNaN(cents)) return '';
      return (Number(cents) / 100).toFixed(2);
    },

    parseMoney(str) {
      if (typeof str === 'number') return isNaN(str) ? 0 : Math.max(0, Math.round(str * 100));
      if (str == null) return 0;
      const raw = str.toString().trim().replace(/[R$\s]/g, '');
      if (!raw) return 0;

      const lastComma = raw.lastIndexOf(',');
      const lastDot = raw.lastIndexOf('.');
      let normalized = raw;

      if (lastComma !== -1 && lastDot !== -1) {
        if (lastComma > lastDot) {
          normalized = raw.replace(/\./g, '').replace(',', '.');
        } else {
          normalized = raw.replace(/,/g, '');
        }
      } else if (lastComma !== -1) {
        const parts = raw.split(',');
        normalized = parts.length === 2 ? `${parts[0]}.${parts[1]}` : raw.replace(/,/g, '');
      } else if (lastDot !== -1) {
        const parts = raw.split('.');
        normalized = parts.length === 2 && parts[1].length <= 2 ? raw : raw.replace(/\./g, '');
      }

      const val = parseFloat(normalized);
      return isNaN(val) ? 0 : Math.max(0, Math.round(val * 100));
    },

    parseOptionalMoney(str) {
      if (str == null) return null;
      if (typeof str === 'string' && str.trim() === '') return null;
      return utils.parseMoney(str);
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

    normalizeRelPath(path) {
      if (!path) return '';
      return String(path)
        .trim()
        .replace(/\\/g, '/')
        .replace(/^(\.\/|\/)+/, '');
    },

    resolveAssetUrl(path, bustTs = null) {
      if (!path) return '';
      const trimmed = String(path).trim();
      if (/^(https?:|data:|blob:)/i.test(trimmed)) return trimmed;
      const clean = utils.normalizeRelPath(trimmed);
      const encoded = clean
        .split('/')
        .map(seg => encodeURIComponent(seg))
        .join('/');
      const bust = bustTs || state.media.versionBust[clean] || null;
      const base = `${SITE_ROOT_URL}${encoded}`;
      return bust ? `${base}?v=${bust}` : base;
    },

    formatBytes(bytes) {
      const num = Number(bytes || 0);
      if (num < 1024) return `${num} B`;
      if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
      if (num < 1024 * 1024 * 1024) return `${(num / (1024 * 1024)).toFixed(2)} MB`;
      return `${(num / (1024 * 1024 * 1024)).toFixed(2)} GB`;
    },

    guessAudioMimeFromPath(path) {
      const ext = (String(path || '').split('.').pop() || '').toLowerCase();
      const map = {
        ogg: 'audio/ogg; codecs=opus',
        opus: 'audio/ogg; codecs=opus',
        mp3: 'audio/mpeg',
        m4a: 'audio/mp4',
        mp4: 'audio/mp4',
        wav: 'audio/wav',
        aac: 'audio/aac',
        webm: 'audio/webm'
      };
      return map[ext] || 'audio/ogg; codecs=opus';
    },

    async copyToClipboard(text) {
      if (navigator.clipboard && window.isSecureContext) {
        try {
          await navigator.clipboard.writeText(text);
          return true;
        } catch (e) {}
      }
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      let ok = false;
      try {
        ok = document.execCommand('copy');
      } catch (e) {}
      ta.remove();
      return ok;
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

  // Detecta se a API PHP + MySQL está acessível
  async function detectBackend() {
    state.backendError = null;
    if (window.location.protocol !== 'file:') {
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
            state.serverAuthenticated = Boolean(info.authenticated);
            state.csrfToken = info.csrfToken || null;
            state.currentVersion = info.currentVersion || null;
            state.serverWritable = info.writable !== false;
            return;
          }
        }
        state.backendError = `API PHP respondeu HTTP ${res.status} (${contentType || 'sem Content-Type'}).`;
      } catch (e) {
        state.backendError = `Falha de rede ao consultar API PHP: ${e.message}`;
      }
    } else {
      state.backendError = 'Painel aberto via arquivo local (file://). Acesse pelo endereço HTTP/HTTPS do servidor.';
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
          // Atualiza diagnóstico autenticado do banco
          await detectBackend();
          if (!state.dbConnected) {
            utils.showToast(
              state.dbError || 'Configure api/db-config.php no servidor para conectar ao MySQL.',
              'warning'
            );
          }
          if (!state.data && state.dbConnected) {
            await loadInitialData();
          } else if (state.activeTab === 'backups') {
            renderBackups();
          }
          loadMediaFiles(true);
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
    setupMediaEvents();
    await loadInitialData();
    if (state.serverMode === 'php' && state.serverAuthenticated) {
      loadMediaFiles(false);
    }
  }

  // Carregamento inicial de dados
  async function loadInitialData() {
    // 1. Hospedagem PHP: carrega exclusivamente do banco de dados MySQL
    if (state.serverMode === 'php') {
      if (!state.dbConnected) {
        updateFileStatusUI(null, state.dbError || 'Configure api/db-config.php no servidor para conectar ao MySQL');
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
          loadJsonData(payload.data, label, { silent: !state.serverAuthenticated });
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

    // Sem API PHP disponível
    updateFileStatusUI(null, state.backendError || 'API PHP/MySQL indisponível neste endereço. Acesse o painel pelo servidor web.');
  }

  function loadJsonData(json, label = 'Banco de Dados MySQL', options = {}) {
    if (!json || (!json.professores && !json.turmas)) {
      utils.showToast('Dados inválidos ou incompatíveis retornados pelo banco de dados.', 'danger');
      return;
    }

    state.data = json;
    state.loadedFileName = label;

    utils.markSaved();
    updateFileStatusUI(label);
    renderAll();
    if (!options.silent) {
      utils.showToast(`Dados de "${label}" carregados com sucesso!`, 'success');
    }

    // Guarda cópia de segurança no localStorage
    try {
      localStorage.setItem('conectados_last_saved_data', JSON.stringify(json));
    } catch (e) {}
  }

  function updateFileStatusUI(statusLabel, customMsg = null) {
    const label = document.getElementById('active-file-label');
    const badge = document.getElementById('active-file-badge');
    if (!label) return;

    if (statusLabel) {
      label.textContent = statusLabel;
      if (badge) {
        if (state.serverMode === 'php') {
          if (!state.dbConnected) {
            badge.className = 'status-badge inactive';
            badge.textContent = 'MySQL não conectado';
          } else {
            badge.className = 'status-badge active';
            badge.textContent = state.currentVersion
              ? `MySQL conectado (v${state.currentVersion})`
              : 'MySQL conectado';
          }
        } else {
          badge.className = 'status-badge inactive';
          badge.textContent = 'Servidor indisponível';
        }
      }
    } else {
      label.textContent = customMsg || 'Conectando ao MySQL...';
      if (badge) {
        badge.className = 'status-badge inactive';
        if (state.serverMode === 'php') {
          badge.textContent = !state.dbConnected
            ? 'MySQL não conectado'
            : 'Aguardando dados do MySQL';
        } else {
          badge.textContent = 'Servidor indisponível';
        }
      }
    }
  }

  // --- RECARREGAR DADOS DIRETAMENTE DO MYSQL ---
  async function reloadFromDatabase() {
    if (state.hasUnsavedChanges) {
      if (!confirm('Você tem alterações não salvas na tela. Deseja descartá-las e recarregar os dados atuais do MySQL?')) {
        return;
      }
    }
    await detectBackend();
    await loadInitialData();
    if (state.activeTab === 'backups') {
      renderBackups();
    }
  }

  // --- GRAVAR ALTERAÇÕES NO MYSQL ---
  async function saveAllData() {
    if (!state.data) {
      alert('Nenhum dado carregado do MySQL para salvar.');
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

      // 2. Salva rascunho no navegador (localStorage) como segurança extra
      saveLocalBrowserBackup(state.data);

      // 3. Salva transacionalmente no MySQL via API PHP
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
          throw new Error(resJson.erro || `Falha ao salvar no MySQL (HTTP ${res.status}).`);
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
        utils.showToast(`✅ ${resJson.mensagem || 'Alterações salvas no MySQL com sucesso!'}`, 'success');
        return;
      }

      throw new Error('API PHP/MySQL indisponível neste endereço. Acesse o painel pelo servidor web.');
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
      case 'arquivos':
        renderArquivos();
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
    const badgeArquivos = document.getElementById('badge-arquivos');
    if (badgeArquivos && state.media.loaded) {
      badgeArquivos.textContent = (state.media.files || []).length;
    }
    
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
      arquivos: 'Gerenciador de Arquivos (Áudios & Imagens)',
      configuracao: 'Configurações do Site & PIX',
      backups: 'Histórico & Cópias de Segurança'
    };
    const titleEl = document.getElementById('topbar-view-title');
    if (titleEl) titleEl.textContent = titles[tabId] || 'Administração';

    if (tabId === 'arquivos') {
      if (!state.media.loaded && !state.media.loading) {
        loadMediaFiles(false);
      } else {
        renderArquivos();
      }
      return;
    }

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

  const DEFAULT_SERIES_OPTIONS = [
    { id: '1-ano', label: '1º ano' },
    { id: '3-ano', label: '3º ano' },
    { id: '5-ano', label: '5º ano' },
    { id: '7-ano', label: '7º ano' },
    { id: '9-ano', label: '9º ano' },
    { id: 'adultos', label: 'Adultos' }
  ];

  function getAvailableSeriesOptions() {
    const byId = new Map();
    DEFAULT_SERIES_OPTIONS.forEach(s => byId.set(s.id, { ...s }));
    (state.data?.series || []).forEach(s => {
      const id = String(s?.id || '').trim();
      if (!id) return;
      if (byId.has(id)) {
        if (s.nome) byId.get(id).label = String(s.nome);
      } else {
        byId.set(id, { id, label: String(s.nome || id) });
      }
    });
    return Array.from(byId.values());
  }

  function getSerieLabel(serieId) {
    const found = getAvailableSeriesOptions().find(s => s.id === serieId);
    return found ? found.label : serieId;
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

    const { search, oferta, professor, serie, status } = state.filterTurmas;
    const searchLower = search.toLowerCase();

    const filtered = (data.turmas || []).map((t, idx) => ({ ...t, originalIndex: idx })).filter(t => {
      if (oferta && t.ofertaId !== oferta) return false;
      if (professor && t.professorId !== professor) return false;
      const turmaSeries = Array.isArray(t.series) ? t.series : [];
      if (serie === '__none__' && turmaSeries.length > 0) return false;
      if (serie && serie !== '__none__' && !turmaSeries.includes(serie)) return false;
      if (status === 'ativo' && !t.ativo) return false;
      if (status === 'inativo' && t.ativo) return false;
      if (search) {
        const prof = (data.professores || []).find(p => p.id === t.professorId);
        const profName = prof ? prof.nome.toLowerCase() : '';
        const nivel = t.publico?.nivel?.toLowerCase() || '';
        const id = t.id.toLowerCase();
        const seriesText = turmaSeries.map(getSerieLabel).join(' ').toLowerCase();
        const linkedMat = t.materialId ? (data.materiais || []).find(m => m.id === t.materialId) : null;
        const matText = `${t.materialId || ''} ${linkedMat?.nome || ''} ${t.materialUrl || ''}`.toLowerCase();
        if (!profName.includes(searchLower) && !nivel.includes(searchLower) && !id.includes(searchLower) && !seriesText.includes(searchLower) && !matText.includes(searchLower)) {
          return false;
        }
      }
      return true;
    });

    document.getElementById('turmas-count-label').textContent = `${filtered.length} turma(s) listada(s)`;

    if (filtered.length === 0) {
      tbody.innerHTML = `<tr><td colspan="8" style="text-align:center; padding:32px; color:var(--text-dim);">Nenhuma turma encontrada com os filtros selecionados.</td></tr>`;
      return;
    }

    tbody.innerHTML = filtered.map(t => {
      const prof = (data.professores || []).find(p => p.id === t.professorId);
      const profName = prof ? `${prof.tratamento} ${prof.nome}` : t.professorId;
      const of = (data.ofertas || []).find(o => o.id === t.ofertaId);
      const ofName = of ? of.nome : t.ofertaId;
      
      const hasOwnPreco = t.precoCentavos != null;
      const preco = hasOwnPreco ? t.precoCentavos : data.precoCentavos;
      const precoHtml = preco != null
        ? (hasOwnPreco
            ? `<strong>${utils.formatMoney(preco)}</strong>`
            : `<span style="color: var(--text-muted);" title="Usando valor padrão global">${utils.formatMoney(preco)} <small>(padrão)</small></span>`)
        : `<span style="color: var(--text-dim);">Não definido</span>`;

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
      if (
        t.audioExtraUrl ||
        t.audioTrilhaCurricularUrl ||
        t.audioCurriculoUrl ||
        t.infoAdicional2Url ||
        (t.infoAdicionalTexto && String(t.infoAdicionalTexto).trim())
      ) {
        audioBadges += ' <span title="Informações adicionais configuradas">ℹ️</span>';
      }
      if (t.materialId) {
        const linkedMat = (data.materiais || []).find(m => m.id === t.materialId);
        const matTitle = linkedMat
          ? `Material Didático: ${linkedMat.nome}`
          : `Material Didático: ${t.materialId}`;
        audioBadges += ` <span title="${utils.escapeHtml(matTitle)}">📦</span>`;
      }
      if (t.materialUrl && String(t.materialUrl).trim()) {
        const isDirectPdf = /\.pdf(\?|#|$)/i.test(String(t.materialUrl).trim());
        const directMatTitle = `Link / PDF direto de material: ${String(t.materialUrl).trim()}`;
        audioBadges += ` <span title="${utils.escapeHtml(directMatTitle)}">${isDirectPdf ? '📄' : '🔗'}</span>`;
      }

      const turmaSeries = Array.isArray(t.series) ? t.series : [];
      const seriesHtml = turmaSeries.length > 0
        ? turmaSeries.map(sId => `<span class="tag-badge serie-badge">${utils.escapeHtml(getSerieLabel(sId))}</span>`).join('')
        : `<span style="font-size: 12px; color: var(--text-dim);">Não exibida</span>`;

      return `
        <tr>
          <td>
            <strong>${ofName}</strong>${audioBadges}<br>
            <span style="font-size: 11px; color: var(--text-dim); font-family: monospace;">${t.id}</span>
          </td>
          <td>${profName}</td>
          <td><span class="tag-badge">${publicoStr}</span></td>
          <td>${seriesHtml}</td>
          <td>
            <strong>${t.horaInicio}</strong> (${t.duracaoMinutos || 30} min)<br>
            <span style="font-size: 12px; color: var(--text-muted);">${utils.formatDias(t.dias)}</span>
          </td>
          <td>${precoHtml}</td>
          <td>
            <span class="status-badge ${t.ativo ? 'active' : 'inactive'}">
              ${t.ativo ? 'Ativa' : 'Inativa'}
            </span>
          </td>
          <td class="actions-cell">
            <a href="${SITE_ROOT_URL}professor-turma.html?turma=${encodeURIComponent(t.id)}" target="_blank" class="btn btn-ghost btn-sm" title="Abrir página desta turma no site">👁️ Ver</a>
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
    const selSerie = document.getElementById('filter-turma-serie');
    if (!selOferta || !selProf || !state.data) return;

    if (selOferta.children.length <= 1) {
      selOferta.innerHTML = '<option value="">Todas as ofertas</option>' + 
        (state.data.ofertas || []).map(o => `<option value="${o.id}">${o.nome}</option>`).join('');
    }
    if (selProf.children.length <= 1) {
      selProf.innerHTML = '<option value="">Todos os professores</option>' + 
        (state.data.professores || []).map(p => `<option value="${p.id}">${p.tratamento} ${p.nome}</option>`).join('');
    }
    if (selSerie && selSerie.children.length <= 1) {
      selSerie.innerHTML = '<option value="">Todas as séries (grade)</option>' +
        getAvailableSeriesOptions().map(s => `<option value="${utils.escapeHtml(s.id)}">${utils.escapeHtml(s.label)}</option>`).join('') +
        '<option value="__none__">Sem série na grade</option>';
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
        ? `<img class="teacher-avatar" src="${utils.resolveAssetUrl(p.fotoUrl)}" alt="${utils.escapeHtml(p.nome)}" onerror="this.onerror=null; this.src='${utils.resolveAssetUrl('assets/icons/teacher-1.png')}';">`
        : `<div class="teacher-avatar-placeholder">${p.nome.charAt(0)}</div>`;

      const audioHtml = p.audio?.url ? `
        <div class="mini-player" style="margin-top: 8px;">
          <audio controls preload="none" src="${utils.resolveAssetUrl(p.audio.url)}"></audio>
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
            <a href="${SITE_ROOT_URL}professor.html?professor=${encodeURIComponent(p.id)}&materia=${encodeURIComponent(m.id)}"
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
            <a href="${SITE_ROOT_URL}professor.html?professor=${encodeURIComponent(p.id)}" target="_blank" class="btn btn-ghost btn-sm" title="Abrir perfil padrão no site">👁️ Ver no Site</a>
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
          <td>${m.precoCentavos != null ? utils.formatMoney(m.precoCentavos) : (m.rotuloPreco ? utils.escapeHtml(m.rotuloPreco) : '<span style="color: var(--text-dim);">Não definido</span>')}</td>
          <td class="actions-cell">
            <a href="${SITE_ROOT_URL}turmas.html?materia=${encodeURIComponent(m.id)}" target="_blank" class="btn btn-ghost btn-sm" title="Abrir página dinâmica desta matéria no site">👁️ Ver</a>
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
              <a href="${SITE_ROOT_URL}turmas.html?oferta=${encodeURIComponent(o.id)}" target="_blank" class="btn btn-ghost btn-sm" title="Abrir página dinâmica das turmas desta oferta">👁️ Ver</a>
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
            <audio controls preload="none" src="${utils.resolveAssetUrl(d.audioUrl)}"></audio>
          </div>
          <span style="font-size:11px; color:var(--text-dim); font-family:monospace;">${utils.escapeHtml(d.audioUrl || '')}</span>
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
  function getMaterialResources(mat) {
    const links = (mat && mat.links && typeof mat.links === 'object') ? mat.links : null;
    if (!links) return [];

    if (Array.isArray(links.itens) && links.itens.length > 0) {
      return links.itens
        .filter(item => item && typeof item === 'object' && typeof item.url === 'string' && item.url.trim())
        .map(item => {
          const url = item.url.trim();
          const looksLikePdf =
            item.tipo === 'pdf' ||
            (/\.pdf(\?|#|$)/i.test(url) && !/^https?:/i.test(url));
          return {
            tipo: looksLikePdf ? 'pdf' : 'link',
            url,
            titulo: typeof item.titulo === 'string' ? item.titulo.trim() : ''
          };
        });
    }

    const rawPdf = typeof links.pdfUrl === 'string' ? links.pdfUrl.trim() : '';
    const rawUrl = typeof links.url === 'string' ? links.url.trim() : '';
    const rawPlano = typeof links.planoCurricular === 'string' ? links.planoCurricular.trim() : '';
    const candidate = rawPdf || rawUrl || rawPlano;
    if (!candidate) return [];

    const looksLikePdf =
      links.tipo === 'pdf' ||
      Boolean(rawPdf) ||
      (/\.pdf(\?|#|$)/i.test(candidate) && !/^https?:/i.test(candidate));
    return [{
      tipo: looksLikePdf ? 'pdf' : 'link',
      url: candidate,
      titulo: ''
    }];
  }

  function getMaterialResource(mat) {
    const list = getMaterialResources(mat);
    return list[0] || { tipo: 'link', url: '', titulo: '' };
  }

  function getMaterialResourceDisplayLabel(res) {
    if (res.titulo) return res.titulo;
    if (res.tipo === 'pdf') {
      const rawName = (res.url || '').split('/').pop() || 'Material.pdf';
      try {
        return decodeURIComponent(rawName);
      } catch (e) {
        return rawName;
      }
    }
    let displayLabel = res.url || '';
    try {
      const parsed = new URL(displayLabel);
      displayLabel = parsed.hostname.replace(/^www\./, '');
    } catch (e) {}
    return displayLabel || 'Link';
  }

  function renderMateriais() {
    const data = state.data;
    if (!data) return;
    const tbody = document.getElementById('materiais-table-body');
    if (!tbody) return;

    tbody.innerHTML = (data.materiais || []).map((m, idx) => {
      const resources = getMaterialResources(m);
      let resourceCell = '<span style="color: var(--text-dim);">—</span>';
      if (resources.length > 0) {
        const badgesHtml = resources.map(res => {
          const href = utils.resolveAssetUrl(res.url);
          const label = getMaterialResourceDisplayLabel(res);
          const cls = res.tipo === 'pdf' ? 'is-pdf' : 'is-url';
          const icon = res.tipo === 'pdf' ? '📄' : '🔗';
          return `<a class="material-resource-link ${cls}" href="${utils.escapeHtml(href)}" target="_blank" rel="noopener noreferrer" title="${utils.escapeHtml(res.url)}">${icon} ${utils.escapeHtml(label)}</a>`;
        }).join('');
        resourceCell = `<div class="material-resource-cell-list">${badgesHtml}</div>`;
      }

      return `
      <tr>
        <td><strong>${utils.escapeHtml(m.nome)}</strong></td>
        <td><code>${utils.escapeHtml(m.id)}</code></td>
        <td>${m.idadeMin || 0} a ${m.idadeMax || '+'} anos</td>
        <td>${m.precoCentavos != null ? `<strong>${utils.formatMoney(m.precoCentavos)}</strong>` : '<span style="color: var(--text-dim);">Não definido</span>'}</td>
        <td>${m.precoParceladoCentavos != null ? `<strong>${utils.formatMoney(m.precoParceladoCentavos)}</strong>` : '<span style="color: var(--text-dim);">—</span>'}</td>
        <td>${m.maxParcelas ? m.maxParcelas + 'x' : 'À vista'}</td>
        <td>${m.frete ? '✅ Incluso / Sim' : '❌ Não'}</td>
        <td>${resourceCell}</td>
        <td class="actions-cell">
          <button class="btn btn-secondary btn-sm" onclick="app.editMaterial(${idx})">✏️ Editar</button>
          <button class="btn btn-ghost btn-sm" style="color:var(--danger);" onclick="app.deleteMaterial(${idx})">🗑️</button>
        </td>
      </tr>
    `;
    }).join('');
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
    document.getElementById('cfg-preco-global').value = data.precoCentavos != null ? utils.formatMoneyInput(data.precoCentavos) : '';
    document.getElementById('cfg-pix-chave').value = pix.chave || '';
    document.getElementById('cfg-pix-prazo').value = pix.prazoConfirmacaoHoras || 24;

    const selTutoria = document.getElementById('cfg-tutoria-resp');
    if (selTutoria) {
      selTutoria.innerHTML = (data.professores || []).map(p => 
        `<option value="${p.id}" ${tutoria.responsavelId === p.id ? 'selected' : ''}>${p.tratamento} ${p.nome}</option>`
      ).join('');
    }
    document.getElementById('cfg-tutoria-preco').value = tutoria.precoCentavos != null ? utils.formatMoneyInput(tutoria.precoCentavos) : '50.00';
    document.getElementById('cfg-tutoria-hora-inicio').value = tutoria.horaInicio || '19:00';
    document.getElementById('cfg-tutoria-hora-fim').value = tutoria.horaFim || '20:00';
    document.getElementById('cfg-tutoria-plataforma').value = tutoria.plataforma || 'Google Meet';

    document.getElementById('cfg-curso-nome').value = cursoPais.nome || '';
    document.getElementById('cfg-curso-plataforma').value = cursoPais.plataforma || 'AECEP';
    document.getElementById('cfg-curso-preco').value = cursoPais.precoCentavos != null ? utils.formatMoneyInput(cursoPais.precoCentavos) : '300.00';
    document.getElementById('cfg-curso-parcelas').value = cursoPais.maxParcelas || 12;
  }

  function saveConfiguracaoForm() {
    const data = state.data;
    if (!data) return;
    if (!data.configuracao) data.configuracao = {};
    if (!data.configuracao.pagamento) data.configuracao.pagamento = { pix: {} };
    if (!data.programas) data.programas = { tutoria: {}, cursoPais: {} };

    data.configuracao.anoLetivo = parseInt(document.getElementById('cfg-ano-letivo').value) || 2026;
    const globalPreco = utils.parseOptionalMoney(document.getElementById('cfg-preco-global').value);
    if (globalPreco !== null) {
      data.precoCentavos = globalPreco;
    } else {
      delete data.precoCentavos;
    }
    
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

    // 1. Busca versões salvas no MySQL via API PHP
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
    }

    // 2. Rascunhos locais do navegador (localStorage)
    try {
      const localBackups = JSON.parse(localStorage.getItem('conectados_backups_history') || '[]');
      localBackups.forEach(lb => {
        localItems.push({
          tipo: 'local',
          id: lb.id,
          nome: `Rascunho Local (${lb.fileName || 'MySQL'})`,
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
            const vId = Number(v.version || 0);
            const vNum = vId ? `v${vId}` : 'Backup';
            const titleLabel = vId ? `Versão ${vId} no MySQL` : 'Versão no MySQL';
            const counts = (v.turmas != null && v.professores != null)
              ? `${v.turmas} turmas, ${v.professores} professores`
              : '';
            const details = [v.criadoEm || v.createdAt || '', counts].filter(Boolean).join(' • ');
            const noteHtml = v.note
              ? `<div style="font-size:12px; color:var(--text-muted); margin-top:2px;">${utils.escapeHtml(v.note)}</div>`
              : '';
            const currentBadge = v.isCurrent
              ? '<span style="display:inline-block; background:#e6f6ec; color:#137333; font-size:11px; font-weight:700; padding:2px 8px; border-radius:999px; margin-left:8px;">● Versão Atual no MySQL</span>'
              : '';
            const restoreBtn = v.isCurrent
              ? ''
              : `<button class="btn btn-primary btn-sm" onclick="app.restoreServerBackup(${vId})">🔄 Restaurar esta versão</button>`;

            return `
              <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; padding:12px 16px; border:1px solid ${v.isCurrent ? '#81c995' : 'var(--border-subtle)'}; background:${v.isCurrent ? '#f7fdf9' : 'white'}; border-radius:var(--radius-md); margin-bottom:8px;">
                <div>
                  <div style="display:flex; align-items:center; flex-wrap:wrap; gap:6px;">
                    <span style="display:inline-block; background:var(--bg-sidebar); color:var(--primary); font-weight:700; font-size:12px; padding:2px 8px; border-radius:6px;">${utils.escapeHtml(vNum)}</span>
                    <strong style="font-size:13.5px;">${utils.escapeHtml(titleLabel)}</strong>
                    ${currentBadge}
                  </div>
                  <div style="font-size:12px; color:var(--text-dim); margin-top:4px;">${utils.escapeHtml(details)}</div>
                  ${noteHtml}
                </div>
                <div style="display:flex; gap:8px; align-items:center;">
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
  // ABA 9: GERENCIADOR DE ARQUIVOS & MÍDIA (IMAGENS E ÁUDIOS)
  // =========================================================================

  function buildMediaUsageMap() {
    const map = new Map();
    const addRef = (rawPath, label) => {
      const clean = utils.normalizeRelPath(rawPath);
      if (!clean) return;
      if (!map.has(clean)) map.set(clean, []);
      const list = map.get(clean);
      if (!list.includes(label)) list.push(label);
    };

    const data = state.data;
    if (!data) return map;

    (data.professores || []).forEach(p => {
      const pName = `${p.tratamento || ''} ${p.nome || p.id}`.trim();
      if (p.fotoUrl) addRef(p.fotoUrl, `👩‍🏫 ${pName} (Foto)`);
      if (p.audio?.url) addRef(p.audio.url, `🎙️ ${pName} (Áudio)`);
      if (p.apresentacoesPorMateria && typeof p.apresentacoesPorMateria === 'object') {
        Object.entries(p.apresentacoesPorMateria).forEach(([matKey, cfg]) => {
          if (!cfg || typeof cfg !== 'object') return;
          if (cfg.fotoUrl) addRef(cfg.fotoUrl, `✨ ${pName} • ${matKey} (Foto)`);
          if (cfg.audio?.url) addRef(cfg.audio.url, `✨ ${pName} • ${matKey} (Áudio)`);
        });
      }
    });

    (data.turmas || []).forEach(t => {
      const tLabel = `🎓 Turma ${t.id}`;
      if (t.fotoEspecificaUrl) addRef(t.fotoEspecificaUrl, `${tLabel} (Foto)`);
      if (t.fotoEpecificaUrl) addRef(t.fotoEpecificaUrl, `${tLabel} (Foto)`);
      if (t.fotoProfessorUrl) addRef(t.fotoProfessorUrl, `${tLabel} (Foto)`);
      if (t.audioEpecificoUrl) addRef(t.audioEpecificoUrl, `${tLabel} (Áudio)`);
      if (t.audioEspecificoUrl) addRef(t.audioEspecificoUrl, `${tLabel} (Áudio)`);
      const isExternalLink = (val) => /^(https?:|mailto:|tel:|www\.|youtu\.be\/|youtube\.com\/)/i.test(String(val || '').trim());
      if (t.audioExtraUrl && !isExternalLink(t.audioExtraUrl)) addRef(t.audioExtraUrl, `${tLabel} (Info adicional)`);
      if (t.audioTrilhaCurricularUrl && !isExternalLink(t.audioTrilhaCurricularUrl)) addRef(t.audioTrilhaCurricularUrl, `${tLabel} (Info adicional)`);
      if (t.audioCurriculoUrl && !isExternalLink(t.audioCurriculoUrl)) addRef(t.audioCurriculoUrl, `${tLabel} (Info adicional)`);
      if (t.infoAdicional2Url && !isExternalLink(t.infoAdicional2Url)) addRef(t.infoAdicional2Url, `${tLabel} (Info adicional 2)`);
      if (t.materialUrl && !/^(https?:|mailto:|tel:)/i.test(t.materialUrl)) {
        addRef(t.materialUrl, `${tLabel} (Material)`);
      }
    });

    (data.materiais || []).forEach(m => {
      const mLabel = `📦 Material ${m.nome || m.id || ''}`.trim();
      const links = m.links;
      if (links && typeof links === 'object') {
        if (Array.isArray(links.itens)) {
          links.itens.forEach(item => {
            if (item && typeof item.url === 'string' && item.url.trim() && !/^(https?:|mailto:|tel:)/i.test(item.url.trim())) {
              const suffix = item.titulo ? ` (${item.titulo})` : ' (PDF)';
              addRef(item.url, `${mLabel}${suffix}`);
            }
          });
        }
        if (links.pdfUrl && !/^(https?:|mailto:|tel:)/i.test(links.pdfUrl)) {
          addRef(links.pdfUrl, `${mLabel} (PDF)`);
        }
        if (links.url && !/^(https?:|mailto:|tel:)/i.test(links.url)) {
          addRef(links.url, `${mLabel} (PDF)`);
        }
        if (links.planoCurricular && !/^(https?:|mailto:|tel:)/i.test(links.planoCurricular)) {
          addRef(links.planoCurricular, `${mLabel} (PDF)`);
        }
      }
    });

    (data.depoimentos || []).forEach(d => {
      if (d.audioUrl) {
        addRef(d.audioUrl, `💬 Depoimento ${d.autor || 'Família'}`);
      }
    });

    if (data.configuracao?.pagamento?.pix?.qrCodeUrl) {
      addRef(data.configuracao.pagamento.pix.qrCodeUrl, '⚙️ PIX (QR Code)');
    }

    return map;
  }

  function replaceMediaReferencesInData(oldPath, newPath) {
    const data = state.data;
    if (!data || !oldPath || !newPath || oldPath === newPath) return 0;

    const targetNorm = utils.normalizeRelPath(oldPath);
    let updatedCount = 0;

    const swapField = (obj, prop) => {
      if (obj && typeof obj[prop] === 'string' && utils.normalizeRelPath(obj[prop]) === targetNorm) {
        obj[prop] = newPath;
        updatedCount++;
      }
    };

    (data.professores || []).forEach(p => {
      swapField(p, 'fotoUrl');
      if (p.audio && typeof p.audio === 'object') {
        swapField(p.audio, 'url');
      }
      if (p.apresentacoesPorMateria && typeof p.apresentacoesPorMateria === 'object') {
        Object.values(p.apresentacoesPorMateria).forEach(cfg => {
          if (!cfg || typeof cfg !== 'object') return;
          swapField(cfg, 'fotoUrl');
          if (cfg.audio && typeof cfg.audio === 'object') {
            swapField(cfg.audio, 'url');
          }
        });
      }
    });

    (data.turmas || []).forEach(t => {
      ['fotoEspecificaUrl', 'fotoEpecificaUrl', 'fotoProfessorUrl',
       'audioEpecificoUrl', 'audioEspecificoUrl',
       'audioExtraUrl', 'audioTrilhaCurricularUrl', 'audioCurriculoUrl',
       'infoAdicional2Url',
       'materialUrl'
      ].forEach(prop => swapField(t, prop));
    });

    (data.materiais || []).forEach(m => {
      if (m && m.links && typeof m.links === 'object') {
        ['pdfUrl', 'url', 'planoCurricular'].forEach(prop => swapField(m.links, prop));
        if (Array.isArray(m.links.itens)) {
          m.links.itens.forEach(item => {
            if (item && typeof item === 'object') {
              swapField(item, 'url');
            }
          });
        }
      }
    });

    (data.depoimentos || []).forEach(d => {
      if (d && typeof d.audioUrl === 'string' && utils.normalizeRelPath(d.audioUrl) === targetNorm) {
        d.audioUrl = newPath;
        d.audioTipo = utils.guessAudioMimeFromPath(newPath);
        updatedCount++;
      }
    });

    if (data.configuracao?.pagamento?.pix) {
      swapField(data.configuracao.pagamento.pix, 'qrCodeUrl');
    }

    if (updatedCount > 0) {
      utils.markUnsaved();
    }

    return updatedCount;
  }

  async function loadMediaFiles(force = false) {
    if (state.media.loading && !force) return;
    if (state.serverMode !== 'php') {
      state.media.error = 'O gerenciamento de arquivos requer acesso via servidor PHP (hospedagem HTTP/HTTPS).';
      if (state.activeTab === 'arquivos') renderArquivos();
      return;
    }

    state.media.loading = true;
    state.media.error = null;
    if (state.activeTab === 'arquivos' && !state.media.loaded) {
      const container = document.getElementById('media-browser-container');
      if (container) {
        container.innerHTML = '<p style="text-align:center; padding:32px; color:var(--text-dim);">Carregando arquivos de áudio e imagem do servidor...</p>';
      }
    }

    try {
      const res = await fetch(`${PHP_MEDIA_API_URL}?action=list&t=${Date.now()}`, {
        credentials: 'same-origin',
        cache: 'no-store'
      });

      if (res.status === 401) {
        state.serverAuthenticated = false;
        showLockScreen();
        return;
      }

      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.sucesso) {
        throw new Error(json.erro || `Erro HTTP ${res.status} ao listar arquivos.`);
      }

      state.media.files = Array.isArray(json.files) ? json.files : [];
      state.media.folders = Array.isArray(json.folders) && json.folders.length
        ? json.folders
        : ['assets/img', 'assets/icons', 'assets/audio', 'assets/depoimentos', 'assets/materiais'];
      state.media.roots = Array.isArray(json.roots) && json.roots.length
        ? json.roots
        : ['assets/img', 'assets/icons', 'assets/audio', 'assets/depoimentos', 'assets/materiais'];
      state.media.stats = json.stats || null;
      state.media.limits = json.limits || null;
      state.media.writable = json.writable !== false;
      state.media.loaded = true;

      const badge = document.getElementById('badge-arquivos');
      if (badge) badge.textContent = state.media.files.length;

      populateMediaFolderSelects();
      updateMediaUploadLimitsHint();

      if (state.activeTab === 'arquivos') {
        renderArquivos();
      }
      if (document.getElementById('modal-media-picker')?.classList.contains('active')) {
        renderMediaPickerList();
      }
    } catch (err) {
      state.media.error = err.message || 'Falha ao carregar lista de arquivos.';
      if (state.activeTab === 'arquivos') {
        renderArquivos();
      }
    } finally {
      state.media.loading = false;
    }
  }

  function formatFolderOptionLabel(folder) {
    if (folder === '__root__') return '🌐 Raiz do Site (Favicons / App Icons)';
    if (folder === 'assets/img') return '🖼️ assets/img (Imagens e Fotos)';
    if (folder === 'assets/icons') return '✨ assets/icons (Ícones do Site)';
    if (folder === 'assets/audio') return '🎙️ assets/audio (Áudios Gerais)';
    if (folder === 'assets/depoimentos') return '💬 assets/depoimentos (Áudios Depoimentos)';
    if (folder === 'assets/materiais') return '📄 assets/materiais (Materiais Didáticos PDF)';
    return folder;
  }

  function populateMediaFolderSelects() {
    const folders = state.media.folders || ['assets/img', 'assets/icons', 'assets/audio', 'assets/depoimentos', 'assets/materiais'];

    const fillSelect = (elId, includeAll = false, includeRootVirtual = false, preserveVal = true) => {
      const sel = document.getElementById(elId);
      if (!sel) return;
      const prev = preserveVal ? sel.value : '';
      let html = '';
      if (includeAll) {
        html += '<option value="">Todas as pastas</option>';
      }
      if (includeRootVirtual) {
        html += `<option value="__root__">${utils.escapeHtml(formatFolderOptionLabel('__root__'))}</option>`;
      }
      html += folders
        .map(f => `<option value="${utils.escapeHtml(f)}">${utils.escapeHtml(formatFolderOptionLabel(f))}</option>`)
        .join('');
      sel.innerHTML = html;
      if (prev && Array.from(sel.options).some(o => o.value === prev)) {
        sel.value = prev;
      }
    };

    fillSelect('media-upload-folder', false, false, true);
    fillSelect('filter-media-folder', true, true, true);
    fillSelect('media-rename-folder', false, false, false);
    fillSelect('media-mkdir-parent', false, false, true);
    fillSelect('media-picker-upload-folder', false, false, true);
    fillSelect('media-picker-folder-filter', true, true, true);
  }

  function updateMediaUploadLimitsHint() {
    const hint = document.getElementById('media-upload-limits');
    if (!hint) return;
    const limits = state.media.limits;
    const maxStr = limits?.maxUploadBytes ? utils.formatBytes(limits.maxUploadBytes) : '25 MB';
    const permWarn = state.media.writable === false
      ? ' • ⚠️ Atenção: pasta assets/ sem permissão de escrita no servidor.'
      : '';
    hint.textContent = `Formatos aceitos: PNG, JPG, WEBP, GIF, SVG, ICO • OGG, OPUS, MP3, M4A, WAV, AAC, WEBM, MP4 • PDF (máx. ${maxStr} por arquivo)${permWarn}`;
  }

  function renderArquivos() {
    const container = document.getElementById('media-browser-container');
    const countLabel = document.getElementById('media-count-label');
    if (!container) return;

    if (state.media.error && !state.media.loaded) {
      container.innerHTML = `
        <div class="card" style="text-align:center; padding:32px;">
          <p style="color:var(--danger); font-weight:600; margin-bottom:10px;">⚠️ ${utils.escapeHtml(state.media.error)}</p>
          <button type="button" class="btn btn-secondary btn-sm" onclick="app.refreshMedia()">🔄 Tentar Novamente</button>
        </div>
      `;
      if (countLabel) countLabel.textContent = 'Não foi possível listar arquivos';
      return;
    }

    const files = state.media.files || [];
    const usageMap = buildMediaUsageMap();

    // Atualiza estatísticas
    let imagesCount = 0;
    let audiosCount = 0;
    let pdfsCount = 0;
    let imagesBytes = 0;
    let audiosBytes = 0;
    let pdfsBytes = 0;
    let usedCount = 0;
    files.forEach(f => {
      if (f.category === 'image') {
        imagesCount++;
        imagesBytes += Number(f.size || 0);
      } else if (f.category === 'pdf') {
        pdfsCount++;
        pdfsBytes += Number(f.size || 0);
      } else {
        audiosCount++;
        audiosBytes += Number(f.size || 0);
      }
      if ((usageMap.get(f.path) || []).length > 0) {
        usedCount++;
      }
    });

    const totalBytes = imagesBytes + audiosBytes + pdfsBytes;
    const setElText = (id, txt) => {
      const el = document.getElementById(id);
      if (el) el.textContent = txt;
    };
    setElText('media-stat-total', String(files.length));
    setElText('media-stat-size', utils.formatBytes(totalBytes));
    setElText('media-stat-images', String(imagesCount));
    setElText('media-stat-images-size', utils.formatBytes(imagesBytes));
    setElText('media-stat-audios', String(audiosCount));
    setElText('media-stat-audios-size', utils.formatBytes(audiosBytes));
    setElText('media-stat-pdfs', String(pdfsCount));
    setElText('media-stat-pdfs-size', utils.formatBytes(pdfsBytes));
    setElText('media-stat-used', String(usedCount));
    setElText('media-stat-unused', `${files.length - usedCount} sem vínculo no BD`);

    // Aplica filtros
    const { search, type, folder, usage, sort, view } = state.filterMedia;
    const searchLower = (search || '').toLowerCase().trim();

    let filtered = files.filter(f => {
      if (type === 'image' && f.category !== 'image') return false;
      if (type === 'audio' && f.category !== 'audio') return false;
      if (type === 'pdf' && f.category !== 'pdf') return false;

      if (folder) {
        if (folder === '__root__') {
          if (f.root !== '__root__') return false;
        } else {
          if (f.dir !== folder && !f.dir.startsWith(folder + '/')) return false;
        }
      }

      const refs = usageMap.get(f.path) || [];
      if (usage === 'used' && refs.length === 0) return false;
      if (usage === 'unused' && refs.length > 0) return false;

      if (searchLower) {
        const haystack = `${f.name} ${f.path} ${f.dir} ${refs.join(' ')}`.toLowerCase();
        if (!haystack.includes(searchLower)) return false;
      }
      return true;
    });

    // Ordenação
    filtered = [...filtered].sort((a, b) => {
      if (sort === 'recent') return (b.modifiedTs || 0) - (a.modifiedTs || 0);
      if (sort === 'size') return (b.size || 0) - (a.size || 0);
      return a.path.localeCompare(b.path, 'pt-BR', { numeric: true, sensitivity: 'base' });
    });

    if (countLabel) {
      countLabel.textContent = `${filtered.length} de ${files.length} arquivo(s) exibido(s)`;
    }

    if (filtered.length === 0) {
      const canRemoveEmptyFolder = Boolean(
        folder &&
        folder !== '__root__' &&
        !state.media.roots.includes(folder) &&
        !searchLower &&
        type === 'all' &&
        !usage &&
        !files.some(f => f.dir === folder || f.dir.startsWith(folder + '/'))
      );
      const rmBtnHtml = canRemoveEmptyFolder
        ? `<div style="margin-top: 12px;"><button type="button" class="btn btn-secondary btn-sm" style="color:var(--danger);" onclick="app.deleteEmptyFolder('${utils.escapeHtml(folder)}')">🗑️ Remover pasta vazia "${utils.escapeHtml(folder)}"</button></div>`
        : '';
      container.innerHTML = `
        <div class="card" style="text-align:center; padding:36px; color:var(--text-dim);">
          Nenhum arquivo encontrado com os filtros atuais.
          ${rmBtnHtml}
        </div>
      `;
      return;
    }

    if (view === 'list') {
      container.innerHTML = `
        <div class="table-responsive">
          <table class="data-table">
            <thead>
              <tr>
                <th style="width: 64px;">Prévia</th>
                <th>Arquivo / Caminho</th>
                <th>Tipo &amp; Tamanho</th>
                <th>Vínculos no Banco</th>
                <th style="width: 240px;">Ações</th>
              </tr>
            </thead>
            <tbody>
              ${filtered.map(f => {
                const refs = usageMap.get(f.path) || [];
                const url = utils.resolveAssetUrl(f.path, state.media.versionBust[f.path] || f.modifiedTs);
                const encodedPath = encodeURIComponent(f.path);
                const previewHtml = f.category === 'image'
                  ? `<img class="media-table-thumb" src="${url}" alt="${utils.escapeHtml(f.name)}" loading="lazy" onclick="app.previewMedia(decodeURIComponent('${encodedPath}'))" />`
                  : (f.category === 'pdf'
                    ? `<div class="media-table-pdf-thumb" onclick="app.previewMedia(decodeURIComponent('${encodedPath}'))" title="Visualizar PDF">📄</div>`
                    : `<audio controls preload="none" src="${url}" style="width: 170px; height: 30px;"></audio>`);

                const dimStr = (f.width && f.height) ? ` • ${f.width}×${f.height}px` : '';
                const refsHtml = refs.length
                  ? refs.slice(0, 3).map(r => `<span class="media-usage-tag">${utils.escapeHtml(r)}</span>`).join('') +
                    (refs.length > 3 ? `<span class="media-usage-tag">+${refs.length - 3}</span>` : '')
                  : `<span class="media-usage-tag unused">Sem vínculo no BD</span>`;

                return `
                  <tr>
                    <td>${previewHtml}</td>
                    <td>
                      <strong>${utils.escapeHtml(f.name)}</strong><br>
                      <span class="media-card-path">${utils.escapeHtml(f.path)}</span>
                    </td>
                    <td>
                      <span class="tag-badge">${f.category === 'image' ? '🖼️' : (f.category === 'pdf' ? '📄' : '🎙️')} ${utils.escapeHtml((f.ext || '').toUpperCase())}</span><br>
                      <span style="font-size: 12px; color: var(--text-dim);">${utils.formatBytes(f.size)}${dimStr}</span>
                    </td>
                    <td><div class="media-usage-list">${refsHtml}</div></td>
                    <td class="actions-cell">
                      <button class="btn btn-secondary btn-sm" onclick="app.copyMediaPath(decodeURIComponent('${encodedPath}'))" title="Copiar caminho">📋</button>
                      <button class="btn btn-secondary btn-sm" onclick="app.replaceMedia(decodeURIComponent('${encodedPath}'))" title="Substituir arquivo mantendo o link">🔁</button>
                      ${f.replaceableOnly ? '' : `<button class="btn btn-secondary btn-sm" onclick="app.openRenameMedia(decodeURIComponent('${encodedPath}'))" title="Renomear ou mover">✏️</button>`}
                      <a class="btn btn-secondary btn-sm" href="${PHP_MEDIA_API_URL}?action=download&path=${encodedPath}" title="Baixar arquivo">⬇️</a>
                      ${f.replaceableOnly ? '' : `<button class="btn btn-ghost btn-sm" style="color:var(--danger);" onclick="app.deleteMedia(decodeURIComponent('${encodedPath}'))" title="Excluir arquivo">🗑️</button>`}
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      `;
      return;
    }

    // Visualização em Grade (Cards)
    container.innerHTML = `
      <div class="media-grid">
        ${filtered.map(f => {
          const refs = usageMap.get(f.path) || [];
          const url = utils.resolveAssetUrl(f.path, state.media.versionBust[f.path] || f.modifiedTs);
          const encodedPath = encodeURIComponent(f.path);
          const rootLabel = f.root === '__root__' ? 'Raiz' : (f.root || f.dir).replace(/^assets\//, '');
          const dimStr = (f.width && f.height) ? `<span>📐 ${f.width}×${f.height}</span>` : '';

          const thumbHtml = f.category === 'image'
            ? `
              <div class="media-card-thumb is-image" onclick="app.previewMedia(decodeURIComponent('${encodedPath}'))" title="Clique para ampliar">
                <span class="media-root-pill">${utils.escapeHtml(rootLabel)}</span>
                <span class="media-ext-pill">${utils.escapeHtml(f.ext)}</span>
                <img src="${url}" alt="${utils.escapeHtml(f.name)}" loading="lazy" />
              </div>
            `
            : (f.category === 'pdf'
              ? `
                <div class="media-card-thumb is-pdf" onclick="app.previewMedia(decodeURIComponent('${encodedPath}'))" title="Clique para visualizar PDF">
                  <span class="media-root-pill">${utils.escapeHtml(rootLabel)}</span>
                  <span class="media-ext-pill">${utils.escapeHtml(f.ext)}</span>
                  <div class="media-pdf-badge-icon">📄</div>
                  <span class="media-pdf-badge-label">Documento PDF</span>
                </div>
              `
              : `
                <div class="media-card-thumb is-audio">
                  <span class="media-root-pill">${utils.escapeHtml(rootLabel)}</span>
                  <span class="media-ext-pill">${utils.escapeHtml(f.ext)}</span>
                  <div class="media-audio-badge-icon">🎙️</div>
                  <audio controls preload="none" src="${url}"></audio>
                </div>
              `);

          const refsHtml = refs.length
            ? refs.slice(0, 2).map(r => `<span class="media-usage-tag">${utils.escapeHtml(r)}</span>`).join('') +
              (refs.length > 2 ? `<span class="media-usage-tag" title="${utils.escapeHtml(refs.join(' • '))}">+${refs.length - 2} vínculo(s)</span>` : '')
            : `<span class="media-usage-tag unused">Sem vínculo no BD</span>`;

          return `
            <article class="media-card">
              ${thumbHtml}
              <div class="media-card-body">
                <div class="media-card-name" title="${utils.escapeHtml(f.name)}">${utils.escapeHtml(f.name)}</div>
                <div class="media-card-path" title="${utils.escapeHtml(f.path)}">${utils.escapeHtml(f.path)}</div>
                <div class="media-card-meta">
                  <span>📦 ${utils.formatBytes(f.size)}</span>
                  ${dimStr}
                  <span>🕒 ${utils.escapeHtml(f.modifiedLabel || '')}</span>
                </div>
                <div class="media-usage-list">${refsHtml}</div>
              </div>
              <div class="media-card-actions">
                <div class="media-card-actions-group">
                  <button type="button" class="btn btn-secondary btn-sm" onclick="app.copyMediaPath(decodeURIComponent('${encodedPath}'))" title="Copiar caminho do arquivo">📋 Copiar</button>
                  <button type="button" class="btn btn-secondary btn-sm" onclick="app.replaceMedia(decodeURIComponent('${encodedPath}'))" title="Substituir arquivo no servidor">🔁 Substituir</button>
                  ${f.replaceableOnly ? '' : `<button type="button" class="btn btn-secondary btn-sm" onclick="app.openRenameMedia(decodeURIComponent('${encodedPath}'))" title="Renomear ou mover de pasta">✏️</button>`}
                </div>
                <div class="media-card-actions-group">
                  <a class="btn btn-ghost btn-sm" href="${PHP_MEDIA_API_URL}?action=download&path=${encodedPath}" title="Baixar arquivo">⬇️</a>
                  ${f.replaceableOnly ? '' : `<button type="button" class="btn btn-ghost btn-sm" style="color:var(--danger);" onclick="app.deleteMedia(decodeURIComponent('${encodedPath}'))" title="Excluir arquivo">🗑️</button>`}
                </div>
              </div>
            </article>
          `;
        }).join('')}
      </div>
    `;
  }

  async function uploadMediaFiles(fileList, folder, overwrite = false, expectedCategory = '') {
    if (!fileList || !fileList.length) return null;
    if (state.serverMode !== 'php') {
      utils.showToast('Envio de arquivos disponível apenas quando o painel está rodando no servidor PHP.', 'warning');
      return null;
    }

    const statusEl = document.getElementById('media-upload-status');
    const showStatus = (msg, type = '') => {
      if (!statusEl) return;
      statusEl.textContent = msg;
      statusEl.className = `media-upload-status${type ? ' ' + type : ''}`;
      statusEl.style.display = 'block';
    };

    const totalCount = fileList.length;
    showStatus(`⏳ Enviando ${totalCount} arquivo(s) para ${folder}...`);

    const formData = new FormData();
    formData.append('folder', folder);
    formData.append('overwrite', overwrite ? '1' : '0');
    if (expectedCategory) {
      formData.append('expectedCategory', expectedCategory);
    }
    Array.from(fileList).forEach(file => {
      formData.append('files[]', file);
    });

    try {
      const res = await fetch(`${PHP_MEDIA_API_URL}?action=upload`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'X-CSRF-Token': state.csrfToken || ''
        },
        body: formData
      });

      if (res.status === 401) {
        state.serverAuthenticated = false;
        showLockScreen();
        utils.showToast('Sessão expirada. Faça login novamente.', 'warning');
        return null;
      }

      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.sucesso) {
        const errMsg = json.erro || `Falha no envio (HTTP ${res.status}).`;
        showStatus(`❌ ${errMsg}`, 'error');
        utils.showToast(errMsg, 'danger');
        return null;
      }

      const uploaded = Array.isArray(json.uploaded) ? json.uploaded : [];
      uploaded.forEach(u => {
        if (u && u.path) state.media.versionBust[u.path] = Date.now();
      });

      const partialErrs = Array.isArray(json.erros) && json.erros.length
        ? ` (Avisos: ${json.erros.join(' | ')})`
        : '';
      showStatus(`✅ ${json.mensagem || 'Upload concluído!'}${partialErrs}`, 'success');
      utils.showToast(json.mensagem || 'Arquivo(s) enviado(s) com sucesso!', 'success');
      if (Array.isArray(json.erros) && json.erros.length) {
        utils.showToast(json.erros.join(' | '), 'warning');
      }

      await loadMediaFiles(true);
      return uploaded;
    } catch (err) {
      showStatus(`❌ Erro de rede: ${err.message}`, 'error');
      utils.showToast(`Erro ao enviar arquivo(s): ${err.message}`, 'danger');
      return null;
    }
  }

  function triggerReplaceMedia(path) {
    const file = (state.media.files || []).find(f => f.path === path);
    if (!file) return;
    state.mediaReplaceTargetPath = path;
    const input = document.getElementById('media-replace-file-input');
    if (!input) return;
    input.value = '';
    input.accept = file.category === 'image'
      ? 'image/*,.png,.jpg,.jpeg,.webp,.gif,.svg,.ico'
      : (file.category === 'pdf'
        ? '.pdf,application/pdf'
        : 'audio/*,.ogg,.opus,.mp3,.m4a,.wav,.aac,.webm,.mp4');
    input.click();
  }

  async function handleReplaceMediaSelected(file) {
    const targetPath = state.mediaReplaceTargetPath;
    state.mediaReplaceTargetPath = null;
    if (!targetPath || !file) return;

    const formData = new FormData();
    formData.append('targetPath', targetPath);
    formData.append('file', file);

    utils.showToast(`⏳ Substituindo "${targetPath}"...`, 'warning');

    try {
      const res = await fetch(`${PHP_MEDIA_API_URL}?action=replace`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'X-CSRF-Token': state.csrfToken || ''
        },
        body: formData
      });

      if (res.status === 401) {
        state.serverAuthenticated = false;
        showLockScreen();
        utils.showToast('Sessão expirada. Faça login novamente.', 'warning');
        return;
      }

      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.sucesso) {
        throw new Error(json.erro || `Falha ao substituir arquivo (HTTP ${res.status}).`);
      }

      const newPath = json.newPath || targetPath;
      state.media.versionBust[newPath] = Date.now();
      state.media.versionBust[targetPath] = Date.now();

      let extraMsg = '';
      if (newPath !== targetPath) {
        const updatedRefs = replaceMediaReferencesInData(targetPath, newPath);
        if (updatedRefs > 0) {
          extraMsg = ` ${updatedRefs} vínculo(s) no banco foram atualizados — clique em "Salvar Alterações".`;
        }
      }

      await loadMediaFiles(true);
      if (document.getElementById('modal-media-preview')?.classList.contains('active')) {
        openMediaPreview(newPath);
      }
      utils.showToast(`✅ ${json.mensagem || 'Arquivo substituído!'}${extraMsg}`, 'success');
    } catch (err) {
      utils.showToast(`Erro ao substituir: ${err.message}`, 'danger');
    }
  }

  function openRenameMediaModal(path) {
    const file = (state.media.files || []).find(f => f.path === path);
    if (!file) return;
    if (file.replaceableOnly) {
      utils.showToast('Ícones da raiz do site não podem ser renomeados — use "Substituir".', 'warning');
      return;
    }

    populateMediaFolderSelects();

    const dotIdx = file.name.lastIndexOf('.');
    const baseName = dotIdx > 0 ? file.name.substring(0, dotIdx) : file.name;

    document.getElementById('media-rename-old-path').value = file.path;
    document.getElementById('media-rename-current-label').textContent = file.path;
    document.getElementById('media-rename-new-name').value = baseName;
    document.getElementById('media-rename-ext-badge').textContent = `.${file.ext}`;
    const folderSel = document.getElementById('media-rename-folder');
    if (folderSel && file.dir) folderSel.value = file.dir;

    const refs = buildMediaUsageMap().get(file.path) || [];
    const refsBox = document.getElementById('media-rename-refs-info');
    if (refsBox) {
      if (refs.length > 0) {
        refsBox.innerHTML = `<strong>🔗 Este arquivo está vinculado em ${refs.length} registro(s) do banco:</strong><br>${refs.map(r => utils.escapeHtml(r)).join(', ')}.<br>Os vínculos serão atualizados automaticamente — depois clique em <strong>Salvar Alterações</strong> no topo.`;
        refsBox.style.display = 'block';
      } else {
        refsBox.style.display = 'none';
      }
    }

    openModal('modal-media-rename');
  }

  async function confirmRenameMedia() {
    const oldPath = document.getElementById('media-rename-old-path')?.value || '';
    const newName = document.getElementById('media-rename-new-name')?.value.trim() || '';
    const targetFolder = document.getElementById('media-rename-folder')?.value || '';

    if (!oldPath || !newName) {
      alert('Informe o novo nome do arquivo.');
      return;
    }

    try {
      const res = await fetch(`${PHP_MEDIA_API_URL}?action=rename`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': state.csrfToken || ''
        },
        body: JSON.stringify({ path: oldPath, newName, targetFolder })
      });

      if (res.status === 401) {
        state.serverAuthenticated = false;
        showLockScreen();
        utils.showToast('Sessão expirada. Faça login novamente.', 'warning');
        return;
      }

      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.sucesso) {
        throw new Error(json.erro || 'Não foi possível renomear/mover o arquivo.');
      }

      const newPath = json.newPath || oldPath;
      let refMsg = '';
      if (newPath !== oldPath) {
        const updatedRefs = replaceMediaReferencesInData(oldPath, newPath);
        if (updatedRefs > 0) {
          refMsg = ` (${updatedRefs} referência(s) atualizada(s) — clique em "Salvar Alterações" para publicar no MySQL)`;
        }
      }

      closeAllModals();
      await loadMediaFiles(true);
      utils.showToast(`✅ ${json.mensagem || 'Arquivo atualizado!'}${refMsg}`, 'success');
    } catch (err) {
      alert(`Erro ao renomear/mover: ${err.message}`);
    }
  }

  async function deleteMediaFile(path) {
    const file = (state.media.files || []).find(f => f.path === path);
    if (!file) return;
    if (file.replaceableOnly) {
      utils.showToast('Os ícones principais da raiz não podem ser excluídos — use "Substituir".', 'warning');
      return;
    }

    const refs = buildMediaUsageMap().get(path) || [];
    let confirmMsg = `Deseja realmente excluir permanentemente o arquivo:\n\n${path}`;
    if (refs.length > 0) {
      confirmMsg = `⚠️ ATENÇÃO: Este arquivo está vinculado no banco de dados em:\n• ${refs.join('\n• ')}\n\nSe excluir agora, esses itens ficarão sem mídia até você vincular outro arquivo.\n\nDeseja excluir "${path}" mesmo assim?`;
    } else if (path.startsWith('assets/icons/') || path.startsWith('assets/img/')) {
      confirmMsg += '\n\nAtenção: verifique se esta imagem não é usada diretamente em alguma página HTML/CSS do site.';
    }

    if (!confirm(confirmMsg)) return;

    try {
      const res = await fetch(`${PHP_MEDIA_API_URL}?action=delete`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': state.csrfToken || ''
        },
        body: JSON.stringify({ path })
      });

      if (res.status === 401) {
        state.serverAuthenticated = false;
        showLockScreen();
        utils.showToast('Sessão expirada. Faça login novamente.', 'warning');
        return;
      }

      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.sucesso) {
        throw new Error(json.erro || 'Não foi possível excluir o arquivo.');
      }

      if (document.getElementById('modal-media-preview')?.classList.contains('active')) {
        closeAllModals();
      }
      await loadMediaFiles(true);
      utils.showToast(`🗑️ ${json.mensagem || 'Arquivo excluído!'}`, 'warning');
    } catch (err) {
      utils.showToast(`Erro ao excluir: ${err.message}`, 'danger');
    }
  }

  function openMkdirModal() {
    populateMediaFolderSelects();
    const uploadFolder = document.getElementById('media-upload-folder')?.value;
    const parentSel = document.getElementById('media-mkdir-parent');
    if (parentSel && uploadFolder) parentSel.value = uploadFolder;
    const nameInput = document.getElementById('media-mkdir-name');
    if (nameInput) nameInput.value = '';
    openModal('modal-media-mkdir');
    setTimeout(() => nameInput?.focus(), 60);
  }

  async function confirmMkdir() {
    const parentFolder = document.getElementById('media-mkdir-parent')?.value || '';
    const folderName = document.getElementById('media-mkdir-name')?.value.trim() || '';
    if (!parentFolder || !folderName) {
      alert('Informe o nome da nova pasta.');
      return;
    }

    try {
      const res = await fetch(`${PHP_MEDIA_API_URL}?action=mkdir`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': state.csrfToken || ''
        },
        body: JSON.stringify({ parentFolder, folderName })
      });

      if (res.status === 401) {
        state.serverAuthenticated = false;
        showLockScreen();
        return;
      }

      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.sucesso) {
        throw new Error(json.erro || 'Não foi possível criar a pasta.');
      }

      closeAllModals();
      await loadMediaFiles(true);
      const uploadSel = document.getElementById('media-upload-folder');
      if (uploadSel && json.folder) uploadSel.value = json.folder;
      utils.showToast(`📁 ${json.mensagem || 'Pasta criada!'}`, 'success');
    } catch (err) {
      alert(`Erro ao criar pasta: ${err.message}`);
    }
  }

  async function deleteEmptyFolder(folder) {
    if (!folder) return;
    if (!confirm(`Remover a pasta vazia "${folder}"?`)) return;

    try {
      const res = await fetch(`${PHP_MEDIA_API_URL}?action=rmdir`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': state.csrfToken || ''
        },
        body: JSON.stringify({ folder })
      });

      if (res.status === 401) {
        state.serverAuthenticated = false;
        showLockScreen();
        return;
      }

      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.sucesso) {
        throw new Error(json.erro || 'Não foi possível remover a pasta.');
      }

      if (state.filterMedia.folder === folder) {
        state.filterMedia.folder = '';
        const filterSel = document.getElementById('filter-media-folder');
        if (filterSel) filterSel.value = '';
      }
      await loadMediaFiles(true);
      utils.showToast(`🗑️ ${json.mensagem || 'Pasta removida!'}`, 'warning');
    } catch (err) {
      utils.showToast(`Erro ao remover pasta: ${err.message}`, 'danger');
    }
  }

  function openMediaPreview(path) {
    const file = (state.media.files || []).find(f => f.path === path);
    if (!file) return;
    const url = utils.resolveAssetUrl(file.path, state.media.versionBust[file.path] || file.modifiedTs);
    const refs = buildMediaUsageMap().get(file.path) || [];
    const encodedPath = encodeURIComponent(file.path);

    document.getElementById('media-preview-title').textContent = file.name;
    const stage = document.getElementById('media-preview-stage');
    if (stage) {
      if (file.category === 'image') {
        stage.innerHTML = `<img src="${url}" alt="${utils.escapeHtml(file.name)}" />`;
      } else if (file.category === 'pdf') {
        stage.innerHTML = `<iframe class="media-preview-pdf" src="${url}" title="${utils.escapeHtml(file.name)}"></iframe>`;
      } else {
        stage.innerHTML = `<audio controls autoplay src="${url}"></audio>`;
      }
    }

    const meta = document.getElementById('media-preview-meta');
    if (meta) {
      const dimHtml = (file.width && file.height)
        ? `<div><strong>Dimensões:</strong><br>${file.width} × ${file.height} px</div>`
        : '';
      meta.innerHTML = `
        <div><strong>Caminho:</strong><br><code>${utils.escapeHtml(file.path)}</code></div>
        <div><strong>Tamanho:</strong><br>${utils.formatBytes(file.size)} (${utils.escapeHtml((file.ext || '').toUpperCase())})</div>
        ${dimHtml}
        <div><strong>Modificado em:</strong><br>${utils.escapeHtml(file.modifiedLabel || '')}</div>
        <div style="grid-column: 1 / -1;">
          <strong>Vínculos no Banco:</strong><br>
          ${refs.length ? refs.map(r => `<span class="media-usage-tag">${utils.escapeHtml(r)}</span>`).join(' ') : '<span style="color:var(--text-dim);">Nenhum vínculo direto no banco (pode estar em uso no HTML/CSS).</span>'}
        </div>
      `;
    }

    const footer = document.getElementById('media-preview-footer');
    if (footer) {
      const openTabBtn = file.category === 'pdf'
        ? `<a class="btn btn-secondary btn-sm" href="${url}" target="_blank" rel="noopener noreferrer">↗️ Abrir PDF</a>`
        : '';
      footer.innerHTML = `
        <button type="button" class="btn btn-secondary btn-sm" onclick="app.copyMediaPath(decodeURIComponent('${encodedPath}'))">📋 Copiar Caminho</button>
        <button type="button" class="btn btn-secondary btn-sm" onclick="app.replaceMedia(decodeURIComponent('${encodedPath}'))">🔁 Substituir</button>
        ${openTabBtn}
        <a class="btn btn-secondary btn-sm" href="${PHP_MEDIA_API_URL}?action=download&path=${encodedPath}">⬇️ Baixar</a>
        <button type="button" class="btn btn-primary btn-sm" onclick="document.getElementById('modal-media-preview').classList.remove('active')">Fechar</button>
      `;
    }

    openModal('modal-media-preview');
  }

  // --- SELETOR DE MÍDIA INTEGRADO NOS MODAIS DE EDIÇÃO ---

  function isLikelyAudioPath(val) {
    const clean = String(val || '').trim();
    if (!clean) return false;
    if (/\.(ogg|opus|mp3|m4a|wav|aac|webm|mp4)(\?|#|$)/i.test(clean)) return true;
    if (/^(\.?\/)?assets\/audio\//i.test(clean)) return true;
    return false;
  }

  function isYouTubeUrl(val) {
    const clean = String(val || '').trim();
    return /(?:youtube\.com\/(?:watch\?.*v=|embed\/|shorts\/|live\/)|youtu\.be\/)[a-zA-Z0-9_-]{6,}/i.test(clean);
  }

  function normalizeExternalHref(val, resolvedUrl) {
    const clean = String(val || '').trim();
    if (/^(https?:\/\/|mailto:|tel:)/i.test(clean)) return clean;
    if (/^(\.?\/)?assets\//i.test(clean) || clean.startsWith('/')) return resolvedUrl;
    return `https://${clean}`;
  }

  function renderInlineMediaPreview(inputId, category) {
    const input = document.getElementById(inputId);
    const preview = document.getElementById(`${inputId}-preview`);
    if (!input || !preview) return;
    const val = (input.value || '').trim();
    if (!val) {
      preview.innerHTML = '';
      return;
    }
    const url = utils.resolveAssetUrl(val);
    if (category === 'audio-or-link') {
      if (isLikelyAudioPath(val)) {
        preview.innerHTML = `
          <div class="media-inline-preview-card">
            <div style="flex: 1; min-width: 0;">
              <div style="font-size: 11.5px; font-weight: 600; color: var(--primary-dark); margin-bottom: 4px;">🎙️ Áudio selecionado</div>
              <audio controls preload="none" src="${utils.escapeHtml(url)}"></audio>
            </div>
            <button type="button" class="btn btn-ghost btn-sm" onclick="document.getElementById('${inputId}').value=''; app.refreshInlinePreview('${inputId}','audio-or-link');" title="Limpar campo">✕</button>
          </div>
        `;
      } else if (isYouTubeUrl(val)) {
        const linkHref = normalizeExternalHref(val, url);
        preview.innerHTML = `
          <div class="media-inline-preview-card">
            <div class="media-inline-preview-icon is-video">🎬</div>
            <div style="min-width: 0; flex: 1;">
              <div style="font-size: 12.5px; font-weight: 700; color: #b91c1c;">Vídeo do YouTube</div>
              <div class="media-card-path">${utils.escapeHtml(val)}</div>
            </div>
            <a class="btn btn-secondary btn-sm" href="${utils.escapeHtml(linkHref)}" target="_blank" rel="noopener noreferrer">▶️ Abrir Vídeo</a>
            <button type="button" class="btn btn-ghost btn-sm" onclick="document.getElementById('${inputId}').value=''; app.refreshInlinePreview('${inputId}','audio-or-link');" title="Limpar campo">✕</button>
          </div>
        `;
      } else if (/\.pdf(\?|#|$)/i.test(val)) {
        const fileName = val.split('/').pop().split('?')[0] || 'Documento PDF';
        const linkHref = normalizeExternalHref(val, url);
        preview.innerHTML = `
          <div class="media-inline-preview-card">
            <div class="media-inline-preview-icon is-pdf">📄</div>
            <div style="min-width: 0; flex: 1;">
              <div style="font-size: 12.5px; font-weight: 700; color: #991b1b;">${utils.escapeHtml(fileName)}</div>
              <div class="media-card-path">${utils.escapeHtml(val)}</div>
            </div>
            <a class="btn btn-secondary btn-sm" href="${utils.escapeHtml(linkHref)}" target="_blank" rel="noopener noreferrer">👁️ Abrir PDF</a>
            <button type="button" class="btn btn-ghost btn-sm" onclick="document.getElementById('${inputId}').value=''; app.refreshInlinePreview('${inputId}','audio-or-link');" title="Limpar campo">✕</button>
          </div>
        `;
      } else {
        const linkHref = normalizeExternalHref(val, url);
        preview.innerHTML = `
          <div class="media-inline-preview-card">
            <div class="media-inline-preview-icon is-link">🔗</div>
            <div style="min-width: 0; flex: 1;">
              <div style="font-size: 12.5px; font-weight: 700; color: #1d4ed8;">Link — Informações adicionais</div>
              <div class="media-card-path">${utils.escapeHtml(val)}</div>
            </div>
            <a class="btn btn-secondary btn-sm" href="${utils.escapeHtml(linkHref)}" target="_blank" rel="noopener noreferrer">↗️ Testar Link</a>
            <button type="button" class="btn btn-ghost btn-sm" onclick="document.getElementById('${inputId}').value=''; app.refreshInlinePreview('${inputId}','audio-or-link');" title="Limpar campo">✕</button>
          </div>
        `;
      }
      return;
    }
    if (category === 'image') {
      preview.innerHTML = `
        <div class="media-inline-preview-card">
          <img src="${url}" alt="Prévia" onerror="this.style.opacity='0.3'" />
          <div style="min-width: 0; flex: 1;">
            <div style="font-size: 12px; font-weight: 600; color: var(--primary-dark);">Prévia da Imagem</div>
            <div class="media-card-path">${utils.escapeHtml(val)}</div>
          </div>
          <button type="button" class="btn btn-ghost btn-sm" onclick="document.getElementById('${inputId}').value=''; app.refreshInlinePreview('${inputId}','image');" title="Limpar campo">✕</button>
        </div>
      `;
    } else if (category === 'pdf-or-link') {
      if (/\.pdf(\?|#|$)/i.test(val)) {
        const fileName = val.split('/').pop().split('?')[0] || 'Documento PDF';
        const linkHref = normalizeExternalHref(val, url);
        preview.innerHTML = `
          <div class="media-inline-preview-card">
            <div class="media-inline-preview-icon is-pdf">📄</div>
            <div style="min-width: 0; flex: 1;">
              <div style="font-size: 12.5px; font-weight: 700; color: #991b1b;">${utils.escapeHtml(fileName)}</div>
              <div class="media-card-path">${utils.escapeHtml(val)}</div>
            </div>
            <a class="btn btn-secondary btn-sm" href="${utils.escapeHtml(linkHref)}" target="_blank" rel="noopener noreferrer">👁️ Abrir PDF</a>
            <button type="button" class="btn btn-ghost btn-sm" onclick="document.getElementById('${inputId}').value=''; app.refreshInlinePreview('${inputId}','pdf-or-link');" title="Limpar campo">✕</button>
          </div>
        `;
      } else {
        const linkHref = normalizeExternalHref(val, url);
        preview.innerHTML = `
          <div class="media-inline-preview-card">
            <div class="media-inline-preview-icon is-link">🔗</div>
            <div style="min-width: 0; flex: 1;">
              <div style="font-size: 12.5px; font-weight: 700; color: #1d4ed8;">Link Direto do Material</div>
              <div class="media-card-path">${utils.escapeHtml(val)}</div>
            </div>
            <a class="btn btn-secondary btn-sm" href="${utils.escapeHtml(linkHref)}" target="_blank" rel="noopener noreferrer">↗️ Testar Link</a>
            <button type="button" class="btn btn-ghost btn-sm" onclick="document.getElementById('${inputId}').value=''; app.refreshInlinePreview('${inputId}','pdf-or-link');" title="Limpar campo">✕</button>
          </div>
        `;
      }
    } else if (category === 'pdf') {
      const fileName = val.split('/').pop() || 'Documento PDF';
      preview.innerHTML = `
        <div class="media-inline-preview-card">
          <div class="media-inline-preview-icon is-pdf">📄</div>
          <div style="min-width: 0; flex: 1;">
            <div style="font-size: 12.5px; font-weight: 700; color: #991b1b;">${utils.escapeHtml(fileName)}</div>
            <div class="media-card-path">${utils.escapeHtml(val)}</div>
          </div>
          <a class="btn btn-secondary btn-sm" href="${utils.escapeHtml(url)}" target="_blank" rel="noopener noreferrer">👁️ Abrir PDF</a>
          <button type="button" class="btn btn-ghost btn-sm" onclick="document.getElementById('${inputId}').value=''; app.refreshInlinePreview('${inputId}','pdf');" title="Limpar campo">✕</button>
        </div>
      `;
    } else if (category === 'link') {
      const linkHref = /^(https?:\/\/|assets\/|\/)/i.test(val) ? url : `https://${val}`;
      preview.innerHTML = `
        <div class="media-inline-preview-card">
          <div class="media-inline-preview-icon is-link">🔗</div>
          <div style="min-width: 0; flex: 1;">
            <div style="font-size: 12.5px; font-weight: 700; color: #1d4ed8;">Link do Material</div>
            <div class="media-card-path">${utils.escapeHtml(val)}</div>
          </div>
          <a class="btn btn-secondary btn-sm" href="${utils.escapeHtml(linkHref)}" target="_blank" rel="noopener noreferrer">↗️ Testar Link</a>
          <button type="button" class="btn btn-ghost btn-sm" onclick="document.getElementById('${inputId}').value=''; app.refreshInlinePreview('${inputId}','link');" title="Limpar campo">✕</button>
        </div>
      `;
    } else {
      preview.innerHTML = `
        <div class="media-inline-preview-card">
          <div style="flex: 1; min-width: 0;">
            <audio controls preload="none" src="${url}"></audio>
          </div>
          <button type="button" class="btn btn-ghost btn-sm" onclick="document.getElementById('${inputId}').value=''; app.refreshInlinePreview('${inputId}','audio');" title="Limpar campo">✕</button>
        </div>
      `;
    }
  }

  async function openMediaPicker(targetInputOrId, category = 'all', defaultFolder = 'assets/img') {
    const isCallback = typeof targetInputOrId === 'function';
    const isEl = !isCallback && typeof targetInputOrId !== 'string';
    state.mediaPicker.onSelect = isCallback ? targetInputOrId : null;
    state.mediaPicker.targetInputEl = isCallback
      ? null
      : (isEl ? targetInputOrId : document.getElementById(targetInputOrId));
    state.mediaPicker.targetInputId = (!isCallback && !isEl) ? targetInputOrId : null;
    state.mediaPicker.category = category;
    state.mediaPicker.defaultFolder = defaultFolder;
    state.mediaPicker.search = '';
    state.mediaPicker.folder = '';

    const titleEl = document.getElementById('media-picker-title');
    if (titleEl) {
      titleEl.textContent = category === 'image'
        ? '🖼️ Selecionar ou Enviar Imagem'
        : (category === 'audio'
          ? '🎙️ Selecionar ou Enviar Áudio'
          : (category === 'pdf' ? '📄 Selecionar ou Enviar PDF' : '🗂️ Selecionar ou Enviar Arquivo'));
    }

    const searchEl = document.getElementById('media-picker-search');
    if (searchEl) searchEl.value = '';

    const uploadInput = document.getElementById('media-picker-upload-input');
    if (uploadInput) {
      uploadInput.value = '';
      uploadInput.accept = category === 'image'
        ? 'image/*,.png,.jpg,.jpeg,.webp,.gif,.svg,.ico'
        : (category === 'audio'
          ? 'audio/*,.ogg,.opus,.mp3,.m4a,.wav,.aac,.webm,.mp4'
          : (category === 'pdf' ? '.pdf,application/pdf' : 'image/*,audio/*,application/pdf,.pdf'));
    }

    const modal = document.getElementById('modal-media-picker');
    if (modal) modal.classList.add('active');

    if (!state.media.loaded) {
      const listEl = document.getElementById('media-picker-list');
      if (listEl) listEl.innerHTML = '<p style="grid-column:1/-1; text-align:center; padding:24px; color:var(--text-dim);">Carregando arquivos do servidor...</p>';
      await loadMediaFiles(false);
    }

    populateMediaFolderSelects();
    const uploadFolderSel = document.getElementById('media-picker-upload-folder');
    if (uploadFolderSel) {
      if (Array.from(uploadFolderSel.options).some(o => o.value === defaultFolder)) {
        uploadFolderSel.value = defaultFolder;
      } else {
        const fallback = category === 'audio'
          ? 'assets/audio'
          : (category === 'pdf' ? 'assets/materiais' : 'assets/img');
        if (Array.from(uploadFolderSel.options).some(o => o.value === fallback)) {
          uploadFolderSel.value = fallback;
        }
      }
    }
    const filterFolderSel = document.getElementById('media-picker-folder-filter');
    if (filterFolderSel) filterFolderSel.value = '';

    renderMediaPickerList();
  }

  function closeMediaPicker() {
    state.mediaPicker.onSelect = null;
    const modal = document.getElementById('modal-media-picker');
    if (modal) modal.classList.remove('active');
  }

  function applyMediaPickerSelection(relPath) {
    if (typeof state.mediaPicker.onSelect === 'function') {
      const cb = state.mediaPicker.onSelect;
      state.mediaPicker.onSelect = null;
      cb(relPath);
      closeMediaPicker();
      utils.showToast(`Arquivo selecionado: ${relPath}`, 'success');
      return;
    }

    const inputEl = state.mediaPicker.targetInputEl ||
      (state.mediaPicker.targetInputId ? document.getElementById(state.mediaPicker.targetInputId) : null);
    if (inputEl) {
      inputEl.value = relPath;
      inputEl.dispatchEvent(new Event('input', { bubbles: true }));
      if (inputEl.id === 'depo-form-audiourl') {
        const mimeEl = document.getElementById('depo-form-audiotipo');
        if (mimeEl) mimeEl.value = utils.guessAudioMimeFromPath(relPath);
      }
      if (inputEl.id) {
        const previewCat = inputEl.dataset.previewCategory || (
          state.mediaPicker.category === 'audio'
            ? 'audio'
            : (state.mediaPicker.category === 'pdf' ? 'pdf' : 'image')
        );
        renderInlineMediaPreview(inputEl.id, previewCat);
      }
    }
    closeMediaPicker();
    utils.showToast(`Arquivo selecionado: ${relPath}`, 'success');
  }

  function renderMediaPickerList() {
    const listEl = document.getElementById('media-picker-list');
    if (!listEl) return;

    if (state.media.error && !state.media.loaded) {
      listEl.innerHTML = `<p style="grid-column:1/-1; text-align:center; padding:24px; color:var(--danger);">${utils.escapeHtml(state.media.error)}</p>`;
      return;
    }

    const { category, search, folder } = state.mediaPicker;
    const searchLower = (search || '').toLowerCase().trim();
    const currentInputVal = utils.normalizeRelPath(
      (state.mediaPicker.targetInputEl || (state.mediaPicker.targetInputId ? document.getElementById(state.mediaPicker.targetInputId) : null))?.value || ''
    );

    const items = (state.media.files || []).filter(f => {
      if (category === 'image' && f.category !== 'image') return false;
      if (category === 'audio' && f.category !== 'audio') return false;
      if (category === 'pdf' && f.category !== 'pdf') return false;
      if (folder) {
        if (folder === '__root__') {
          if (f.root !== '__root__') return false;
        } else if (f.dir !== folder && !f.dir.startsWith(folder + '/')) {
          return false;
        }
      }
      if (searchLower) {
        if (!`${f.name} ${f.path}`.toLowerCase().includes(searchLower)) return false;
      }
      return true;
    });

    if (items.length === 0) {
      listEl.innerHTML = `<p style="grid-column:1/-1; text-align:center; padding:28px; color:var(--text-dim);">Nenhum arquivo encontrado. Você pode enviar um novo arquivo usando o botão acima.</p>`;
      return;
    }

    listEl.innerHTML = items.map(f => {
      const url = utils.resolveAssetUrl(f.path, state.media.versionBust[f.path] || f.modifiedTs);
      const encodedPath = encodeURIComponent(f.path);
      const isSelected = currentInputVal === f.path;
      const thumb = f.category === 'image'
        ? `<img src="${url}" alt="${utils.escapeHtml(f.name)}" loading="lazy" />`
        : (f.category === 'pdf'
          ? `<div class="media-picker-pdf-thumb"><div class="pdf-icon">📄</div><span style="font-size:11px; font-weight:700;">PDF</span></div>`
          : `<audio controls preload="none" src="${url}"></audio>`);

      return `
        <div class="media-picker-item ${isSelected ? 'selected' : ''}">
          <div class="media-picker-thumb">${thumb}</div>
          <div class="media-picker-info">
            <div class="media-picker-name" title="${utils.escapeHtml(f.name)}">${utils.escapeHtml(f.name)}</div>
            <div class="media-picker-dir" title="${utils.escapeHtml(f.path)}">${utils.escapeHtml(f.dir || 'Raiz')} • ${utils.formatBytes(f.size)}</div>
          </div>
          <div class="media-picker-footer">
            <button type="button" class="btn ${isSelected ? 'btn-success' : 'btn-primary'} btn-sm" style="width:100%;" onclick="app.selectPickedMedia(decodeURIComponent('${encodedPath}'))">
              ${isSelected ? '✓ Selecionado' : 'Usar este arquivo'}
            </button>
          </div>
        </div>
      `;
    }).join('');
  }

  function setupMediaEvents() {
    // Botões principais da aba Arquivos & Mídia
    document.getElementById('btn-media-refresh')?.addEventListener('click', () => loadMediaFiles(true));
    document.getElementById('btn-media-new-folder')?.addEventListener('click', openMkdirModal);
    document.getElementById('btn-confirm-media-mkdir')?.addEventListener('click', confirmMkdir);
    document.getElementById('btn-confirm-media-rename')?.addEventListener('click', confirmRenameMedia);

    // Upload drag-and-drop + clique
    const dropzone = document.getElementById('media-dropzone');
    const fileInput = document.getElementById('media-upload-input');
    const selectBtn = document.getElementById('btn-media-select-files');

    if (selectBtn && fileInput) {
      selectBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        fileInput.value = '';
        fileInput.click();
      });
    }
    if (dropzone && fileInput) {
      dropzone.addEventListener('click', () => {
        fileInput.value = '';
        fileInput.click();
      });
      dropzone.addEventListener('dragover', (e) => {
        e.preventDefault();
        dropzone.classList.add('dragover');
      });
      dropzone.addEventListener('dragleave', () => {
        dropzone.classList.remove('dragover');
      });
      dropzone.addEventListener('drop', (e) => {
        e.preventDefault();
        dropzone.classList.remove('dragover');
        if (e.dataTransfer?.files?.length) {
          const folder = document.getElementById('media-upload-folder')?.value || 'assets/img';
          const overwrite = Boolean(document.getElementById('media-upload-overwrite')?.checked);
          uploadMediaFiles(e.dataTransfer.files, folder, overwrite);
        }
      });
      fileInput.addEventListener('change', () => {
        if (fileInput.files?.length) {
          const folder = document.getElementById('media-upload-folder')?.value || 'assets/img';
          const overwrite = Boolean(document.getElementById('media-upload-overwrite')?.checked);
          uploadMediaFiles(fileInput.files, folder, overwrite);
        }
      });
    }

    // Input oculto de substituição de arquivo
    const replaceInput = document.getElementById('media-replace-file-input');
    if (replaceInput) {
      replaceInput.addEventListener('change', () => {
        if (replaceInput.files?.[0]) {
          handleReplaceMediaSelected(replaceInput.files[0]);
        }
      });
    }

    // Filtros e ordenação da aba Arquivos & Mídia
    document.getElementById('search-media')?.addEventListener('input', (e) => {
      state.filterMedia.search = e.target.value;
      renderArquivos();
    });
    document.getElementById('filter-media-folder')?.addEventListener('change', (e) => {
      state.filterMedia.folder = e.target.value;
      renderArquivos();
    });
    document.getElementById('filter-media-usage')?.addEventListener('change', (e) => {
      state.filterMedia.usage = e.target.value;
      renderArquivos();
    });
    document.getElementById('sort-media')?.addEventListener('change', (e) => {
      state.filterMedia.sort = e.target.value;
      renderArquivos();
    });

    document.querySelectorAll('.media-type-tab').forEach(tabBtn => {
      tabBtn.addEventListener('click', () => {
        document.querySelectorAll('.media-type-tab').forEach(b => b.classList.remove('active'));
        tabBtn.classList.add('active');
        state.filterMedia.type = tabBtn.getAttribute('data-media-type') || 'all';
        renderArquivos();
      });
    });

    const btnGrid = document.getElementById('btn-media-view-grid');
    const btnList = document.getElementById('btn-media-view-list');
    btnGrid?.addEventListener('click', () => {
      state.filterMedia.view = 'grid';
      btnGrid.classList.add('active');
      btnList?.classList.remove('active');
      renderArquivos();
    });
    btnList?.addEventListener('click', () => {
      state.filterMedia.view = 'list';
      btnList.classList.add('active');
      btnGrid?.classList.remove('active');
      renderArquivos();
    });

    // Eventos do Modal Media Picker (não fecha modais de baixo)
    document.querySelectorAll('.modal-close-picker').forEach(btn => {
      btn.addEventListener('click', closeMediaPicker);
    });
    const pickerBackdrop = document.getElementById('modal-media-picker');
    if (pickerBackdrop) {
      pickerBackdrop.addEventListener('click', (e) => {
        if (e.target === pickerBackdrop) closeMediaPicker();
      });
    }
    document.getElementById('media-picker-search')?.addEventListener('input', (e) => {
      state.mediaPicker.search = e.target.value;
      renderMediaPickerList();
    });
    document.getElementById('media-picker-folder-filter')?.addEventListener('change', (e) => {
      state.mediaPicker.folder = e.target.value;
      renderMediaPickerList();
    });

    const pickerUploadBtn = document.getElementById('btn-media-picker-upload');
    const pickerUploadInput = document.getElementById('media-picker-upload-input');
    if (pickerUploadBtn && pickerUploadInput) {
      pickerUploadBtn.addEventListener('click', () => {
        pickerUploadInput.value = '';
        pickerUploadInput.click();
      });
      pickerUploadInput.addEventListener('change', async () => {
        if (!pickerUploadInput.files?.length) return;
        const folder = document.getElementById('media-picker-upload-folder')?.value || state.mediaPicker.defaultFolder || 'assets/img';
        const expectedCat = state.mediaPicker.category === 'all' ? '' : state.mediaPicker.category;
        const uploaded = await uploadMediaFiles(pickerUploadInput.files, folder, false, expectedCat);
        if (uploaded && uploaded[0] && uploaded[0].path) {
          applyMediaPickerSelection(uploaded[0].path);
        }
      });
    }

    // Prévia ao vivo nos campos de mídia dos modais
    [
      ['turma-form-material-url', 'pdf-or-link'],
      ['turma-form-audio', 'audio'],
      ['turma-form-foto-prof', 'image'],
      ['turma-form-audio-extra', 'audio-or-link'],
      ['turma-form-info-extra-2', 'audio-or-link'],
      ['prof-form-foto', 'image'],
      ['prof-form-audio-url', 'audio'],
      ['depo-form-audiourl', 'audio']
    ].forEach(([id, cat]) => {
      document.getElementById(id)?.addEventListener('input', () => {
        renderInlineMediaPreview(id, cat);
        if (id === 'depo-form-audiourl') {
          const val = document.getElementById(id)?.value || '';
          const mimeEl = document.getElementById('depo-form-audiotipo');
          if (val && mimeEl) mimeEl.value = utils.guessAudioMimeFromPath(val);
        }
      });
    });

    document.getElementById('turma-form-material')?.addEventListener('change', (e) => {
      renderTurmaSelectedMaterialPreview(e.target.value);
    });

    // Gerenciamento de múltiplos PDFs e Links no modal de Materiais Didáticos
    const matUploadBtn = document.getElementById('btn-mat-upload-pdf');
    const matPickPdfBtn = document.getElementById('btn-mat-pick-pdf');
    const matAddLinkBtn = document.getElementById('btn-mat-add-link');
    const matPdfFileInput = document.getElementById('mat-form-pdf-file');
    const matDropzone = document.getElementById('mat-resources-dropzone');

    if (matUploadBtn && matPdfFileInput) {
      matUploadBtn.addEventListener('click', () => {
        matPdfFileInput.value = '';
        matPdfFileInput.click();
      });
      matPdfFileInput.addEventListener('change', () => {
        if (matPdfFileInput.files?.length) {
          handleMaterialDirectPdfUpload(matPdfFileInput.files);
        }
      });
    }
    if (matPickPdfBtn) {
      matPickPdfBtn.addEventListener('click', () => {
        openMediaPicker((relPath) => {
          addMaterialResourceItem({ tipo: 'pdf', url: relPath, titulo: '' });
        }, 'pdf', 'assets/materiais');
      });
    }
    if (matAddLinkBtn) {
      matAddLinkBtn.addEventListener('click', () => {
        addMaterialResourceItem({ tipo: 'link', url: '', titulo: '' }, true);
      });
    }
    if (matDropzone) {
      matDropzone.addEventListener('dragover', (e) => {
        e.preventDefault();
        matDropzone.classList.add('dragover');
      });
      matDropzone.addEventListener('dragleave', (e) => {
        if (!matDropzone.contains(e.relatedTarget)) {
          matDropzone.classList.remove('dragover');
        }
      });
      matDropzone.addEventListener('drop', (e) => {
        e.preventDefault();
        matDropzone.classList.remove('dragover');
        if (e.dataTransfer?.files?.length) {
          handleMaterialDirectPdfUpload(e.dataTransfer.files);
        }
      });
    }
  }

  // =========================================================================
  // MODAIS E FORMULÁRIOS DE EDIÇÃO (CRUD)
  // =========================================================================

  function setupModals() {
    document.querySelectorAll('.modal-close, [data-modal-close]').forEach(btn => {
      btn.addEventListener('click', closeAllModals);
    });

    document.querySelectorAll('.modal-backdrop').forEach(bd => {
      if (bd.id === 'modal-media-picker') return;
      bd.addEventListener('click', (e) => {
        if (e.target === bd) closeAllModals();
      });
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (document.getElementById('modal-media-picker')?.classList.contains('active')) {
          closeMediaPicker();
        } else {
          closeAllModals();
        }
      }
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
    bindFilter('filter-turma-serie', 'filterTurmas', 'serie');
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
    const previewStage = document.getElementById('media-preview-stage');
    if (previewStage) {
      previewStage.querySelectorAll('audio').forEach(a => {
        try { a.pause(); } catch (e) {}
      });
      previewStage.innerHTML = '';
    }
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

  function setupSeriesPicker(containerId, initialSeries = []) {
    const container = document.getElementById(containerId);
    if (!container) return;
    const selectedSet = new Set(Array.isArray(initialSeries) ? initialSeries.map(s => String(s).trim()) : []);
    const options = getAvailableSeriesOptions();

    container.innerHTML = options.map(s => `
      <div class="day-chip ${selectedSet.has(s.id) ? 'selected' : ''}" data-serie="${utils.escapeHtml(s.id)}">
        ${utils.escapeHtml(s.label)}
      </div>
    `).join('');

    container.querySelectorAll('.day-chip').forEach(chip => {
      chip.addEventListener('click', () => {
        chip.classList.toggle('selected');
      });
    });
  }

  function getSelectedSeries(containerId) {
    const container = document.getElementById(containerId);
    if (!container) return [];
    const selected = [];
    container.querySelectorAll('.day-chip.selected').forEach(chip => {
      const val = chip.getAttribute('data-serie');
      if (val) selected.push(val);
    });
    return selected;
  }

  // --- TURMAS ---
  function renderTurmaSelectedMaterialPreview(materialId) {
    const box = document.getElementById('turma-form-material-preview');
    if (!box) return;
    if (!materialId) {
      box.style.display = 'none';
      box.innerHTML = '';
      return;
    }

    const mat = (state.data?.materiais || []).find(m => m.id === materialId);
    if (!mat) {
      box.style.display = 'block';
      box.innerHTML = `
        <div class="media-inline-preview-card">
          <div style="font-size: 12.5px; color: var(--text-dim);">
            ⚠️ Material <code>${utils.escapeHtml(materialId)}</code> não encontrado no cadastro de Materiais Didáticos.
          </div>
        </div>
      `;
      return;
    }

    const items = getMaterialResources(mat);
    const priceParts = [];
    if (mat.precoCentavos != null) priceParts.push(`À vista: ${utils.formatMoney(mat.precoCentavos)}`);
    if (mat.precoParceladoCentavos != null) {
      const parc = mat.maxParcelas > 1 ? ` (até ${mat.maxParcelas}x)` : '';
      priceParts.push(`Parcelado: ${utils.formatMoney(mat.precoParceladoCentavos)}${parc}`);
    }
    const priceLine = priceParts.length > 0
      ? `<div style="font-size: 12px; color: var(--text-muted); margin-top: 2px;">${utils.escapeHtml(priceParts.join(' • '))}</div>`
      : '';

    const itemsHtml = items.length > 0
      ? `<div style="display: flex; flex-direction: column; gap: 6px; margin-top: 8px;">${items.map(it => {
          const isPdf = it.tipo === 'pdf';
          const resolvedUrl = utils.resolveAssetUrl(it.url);
          const href = normalizeExternalHref(it.url, resolvedUrl);
          const label = it.titulo || (isPdf ? (it.url.split('/').pop().split('?')[0] || 'PDF') : it.url);
          return `
            <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 8px; background: rgba(255,255,255,0.7); border: 1px solid var(--border); border-radius: 6px;">
              <div style="min-width: 0; flex: 1;">
                <div style="font-size: 12px; font-weight: 600; color: var(--text-main);">${isPdf ? '📄' : '🔗'} ${utils.escapeHtml(label)}</div>
                <div class="media-card-path">${utils.escapeHtml(it.url)}</div>
              </div>
              <a class="btn btn-secondary btn-sm" href="${utils.escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${isPdf ? '👁️ Abrir PDF' : '↗️ Abrir'}</a>
            </div>
          `;
        }).join('')}</div>`
      : `<div style="font-size: 12px; color: var(--text-dim); margin-top: 6px;">Nenhum PDF ou link cadastrado neste material.</div>`;

    box.style.display = 'block';
    box.innerHTML = `
      <div class="media-inline-preview-card" style="display: block;">
        <div style="font-size: 12.5px; font-weight: 700; color: var(--primary-dark);">
          📦 Itens cadastrados em "${utils.escapeHtml(mat.nome)}" (${items.length})
        </div>
        ${priceLine}
        ${itemsHtml}
      </div>
    `;
  }

  function openTurmaModal(index = null, duplicate = false) {
    if (!state.data) return;
    state.editingTurmaIndex = duplicate ? null : index;
    const isNew = index === null || duplicate;
    const turma = (!isNew && state.data.turmas[index]) 
      ? state.data.turmas[index] 
      : (duplicate && state.data.turmas[index] ? { ...state.data.turmas[index], id: state.data.turmas[index].id + '_COPIA' } : null);

    document.getElementById('modal-turma-title').textContent = isNew ? (duplicate ? 'Duplicar Turma' : 'Nova Turma') : 'Editar Turma';

    const selOferta = document.getElementById('turma-form-oferta');
    const ofertaOptions = (state.data.ofertas || []).map(o => `<option value="${utils.escapeHtml(o.id)}">${utils.escapeHtml(o.nome)}</option>`);
    if (turma && turma.ofertaId && !(state.data.ofertas || []).some(o => o.id === turma.ofertaId)) {
      ofertaOptions.unshift(`<option value="${utils.escapeHtml(turma.ofertaId)}">${utils.escapeHtml(turma.ofertaId)} (atual)</option>`);
    }
    selOferta.innerHTML = ofertaOptions.join('');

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
      document.getElementById('turma-form-preco').value = turma.precoCentavos != null ? utils.formatMoneyInput(turma.precoCentavos) : '';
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
      if (document.getElementById('turma-form-info-extra-2')) {
        document.getElementById('turma-form-info-extra-2').value = turma.infoAdicional2Url || '';
      }
      if (document.getElementById('turma-form-info-extra-2-titulo')) {
        document.getElementById('turma-form-info-extra-2-titulo').value = turma.infoAdicional2Titulo || '';
      }
      if (document.getElementById('turma-form-info-extra-texto')) {
        document.getElementById('turma-form-info-extra-texto').value = turma.infoAdicionalTexto || '';
      }
      selMat.value = turma.materialId || '';
      if (document.getElementById('turma-form-material-url')) {
        document.getElementById('turma-form-material-url').value = turma.materialUrl || '';
      }
      document.getElementById('turma-form-ordem').value = turma.ordem || 10;
      document.getElementById('turma-form-ativo').checked = turma.ativo !== false;
      setupDaysPicker('turma-days-picker', turma.dias || [1, 2, 3, 4]);
      setupSeriesPicker('turma-series-picker', Array.isArray(turma.series) ? turma.series : []);
    } else {
      document.getElementById('turma-form-id').value = '';
      selOferta.selectedIndex = 0;
      selProf.selectedIndex = 0;
      document.getElementById('turma-form-hora').value = '10:00';
      document.getElementById('turma-form-duracao').value = 30;
      document.getElementById('turma-form-preco').value = '';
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
      if (document.getElementById('turma-form-info-extra-2')) document.getElementById('turma-form-info-extra-2').value = '';
      if (document.getElementById('turma-form-info-extra-2-titulo')) document.getElementById('turma-form-info-extra-2-titulo').value = '';
      if (document.getElementById('turma-form-info-extra-texto')) document.getElementById('turma-form-info-extra-texto').value = '';
      selMat.value = '';
      if (document.getElementById('turma-form-material-url')) {
        document.getElementById('turma-form-material-url').value = '';
      }
      document.getElementById('turma-form-ordem').value = ((state.data.turmas || []).length + 1) * 10;
      document.getElementById('turma-form-ativo').checked = true;
      setupDaysPicker('turma-days-picker', [1, 2, 3, 4]);
      setupSeriesPicker('turma-series-picker', []);
    }

    renderTurmaSelectedMaterialPreview(selMat.value);
    renderInlineMediaPreview('turma-form-material-url', 'pdf-or-link');
    renderInlineMediaPreview('turma-form-audio', 'audio');
    renderInlineMediaPreview('turma-form-foto-prof', 'image');
    renderInlineMediaPreview('turma-form-audio-extra', 'audio-or-link');
    renderInlineMediaPreview('turma-form-info-extra-2', 'audio-or-link');
    openModal('modal-turma');
  }

  function saveTurmaModal() {
    let id = document.getElementById('turma-form-id').value.trim();
    const ofertaId = document.getElementById('turma-form-oferta').value;
    const professorId = document.getElementById('turma-form-professor').value;
    const horaInicio = document.getElementById('turma-form-hora').value.trim();
    const duracaoMinutos = parseInt(document.getElementById('turma-form-duracao').value) || 30;
    const precoCentavos = utils.parseOptionalMoney(document.getElementById('turma-form-preco').value);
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
    const infoExtra2Url = document.getElementById('turma-form-info-extra-2')?.value.trim() || '';
    const infoExtra2Titulo = document.getElementById('turma-form-info-extra-2-titulo')?.value.trim() || '';
    const infoExtraTexto = document.getElementById('turma-form-info-extra-texto')?.value.trim() || '';
    const materialId = document.getElementById('turma-form-material').value;
    const materialUrl = document.getElementById('turma-form-material-url')?.value.trim() || '';
    const ordem = parseInt(document.getElementById('turma-form-ordem').value) || 10;
    const ativo = document.getElementById('turma-form-ativo').checked;
    const dias = getSelectedDays('turma-days-picker');
    const series = getSelectedSeries('turma-series-picker');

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
      series,
      duracaoMinutos,
      professorId,
      ativo,
      ordem
    };

    if (precoCentavos !== null) {
      turmaObj.precoCentavos = precoCentavos;
    } else {
      delete turmaObj.precoCentavos;
    }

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

    if (infoExtra2Url) {
      turmaObj.infoAdicional2Url = infoExtra2Url;
    } else {
      delete turmaObj.infoAdicional2Url;
    }

    if (infoExtra2Titulo) {
      turmaObj.infoAdicional2Titulo = infoExtra2Titulo;
    } else {
      delete turmaObj.infoAdicional2Titulo;
    }

    if (infoExtraTexto) {
      turmaObj.infoAdicionalTexto = infoExtraTexto;
    } else {
      delete turmaObj.infoAdicionalTexto;
    }

    if (materialId) turmaObj.materialId = materialId;
    else delete turmaObj.materialId;

    if (materialUrl) turmaObj.materialUrl = materialUrl;
    else delete turmaObj.materialUrl;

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
          <div class="media-input-group">
            <input type="text" class="form-input prof-mat-foto" placeholder="ex: assets/img/ticiano-astronomia.png (em branco = usa a foto padrão)" value="${utils.escapeHtml(initialConfig.fotoUrl || '')}" />
            <button type="button" class="btn btn-secondary btn-sm btn-pick-prof-mat-foto">🖼️ Escolher</button>
          </div>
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
          <div class="media-input-group">
            <input type="text" class="form-input prof-mat-audio-url" placeholder="ex: assets/audio/turmas/..." value="${utils.escapeHtml(audioUrl)}" />
            <button type="button" class="btn btn-secondary btn-sm btn-pick-prof-mat-audio">🎙️ Escolher</button>
          </div>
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

    row.querySelector('.btn-pick-prof-mat-foto')?.addEventListener('click', () => {
      const inp = row.querySelector('.prof-mat-foto');
      if (inp) openMediaPicker(inp, 'image', 'assets/img');
    });

    row.querySelector('.btn-pick-prof-mat-audio')?.addEventListener('click', () => {
      const inp = row.querySelector('.prof-mat-audio-url');
      if (inp) openMediaPicker(inp, 'audio', 'assets/audio/turmas');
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

    renderInlineMediaPreview('prof-form-foto', 'image');
    renderInlineMediaPreview('prof-form-audio-url', 'audio');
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
    renderInlineMediaPreview('depo-form-audiourl', 'audio');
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
  function renderMaterialResourcesEditor(focusIndex = null) {
    const listEl = document.getElementById('mat-resources-list');
    const countEl = document.getElementById('mat-resources-count');
    if (!listEl) return;

    const items = state.editingMaterialItems || [];
    if (countEl) {
      countEl.textContent = items.length === 1 ? '1 item' : `${items.length} itens`;
    }

    if (items.length === 0) {
      listEl.innerHTML = `
        <div class="material-resources-empty">
          Nenhum PDF ou link adicionado ainda. Use os botões abaixo para enviar PDF(s), escolher na Biblioteca ou adicionar um link.
        </div>
      `;
      return;
    }

    listEl.innerHTML = items.map((item, idx) => {
      const isPdf = item.tipo === 'pdf';
      const trimmedUrl = (item.url || '').trim();
      const openHref = trimmedUrl
        ? (/^(https?:\/\/|mailto:|tel:)/i.test(trimmedUrl) ? trimmedUrl : utils.resolveAssetUrl(trimmedUrl))
        : '';

      return `
        <div class="material-resource-card" data-mat-item-index="${idx}">
          <div class="material-resource-card-head">
            <span class="material-resource-badge ${isPdf ? 'is-pdf' : 'is-url'}">
              ${isPdf ? '📄 PDF' : '🔗 Link'} #${idx + 1}
            </span>
            <div class="material-resource-card-tools">
              <a class="btn btn-ghost btn-sm" data-mat-open-link href="${utils.escapeHtml(openHref || '#')}" target="_blank" rel="noopener noreferrer" title="Abrir em nova aba" style="${openHref ? '' : 'display: none;'}">👁️ Abrir</a>
              <button type="button" class="btn btn-ghost btn-sm" data-mat-action="up" ${idx === 0 ? 'disabled' : ''} title="Mover para cima">↑</button>
              <button type="button" class="btn btn-ghost btn-sm" data-mat-action="down" ${idx === items.length - 1 ? 'disabled' : ''} title="Mover para baixo">↓</button>
              <button type="button" class="btn btn-ghost btn-sm" data-mat-action="remove" style="color: var(--danger);" title="Remover item">✕</button>
            </div>
          </div>
          <div class="material-resource-card-fields">
            <input
              type="text"
              class="form-input"
              data-mat-field="titulo"
              value="${utils.escapeHtml(item.titulo || '')}"
              placeholder="${isPdf ? 'Título / Descrição (opcional, ex: Apostila do Aluno, Caderno de Exercícios)' : 'Título / Descrição (opcional, ex: Plano Curricular, Amostra Digital)'}"
            />
            <div class="media-input-group">
              <input
                type="${isPdf ? 'text' : 'url'}"
                class="form-input"
                data-mat-field="url"
                value="${utils.escapeHtml(item.url || '')}"
                placeholder="${isPdf ? 'assets/materiais/arquivo.pdf' : 'https://editoracrista.org/... ou link do Google Drive / Canva'}"
              />
              ${isPdf ? `<button type="button" class="btn btn-secondary btn-sm" data-mat-action="pick" title="Trocar por outro PDF da Biblioteca">🗂️ Trocar</button>` : ''}
            </div>
          </div>
        </div>
      `;
    }).join('');

    listEl.querySelectorAll('.material-resource-card').forEach(card => {
      const idx = parseInt(card.getAttribute('data-mat-item-index'), 10);
      if (isNaN(idx) || !state.editingMaterialItems[idx]) return;

      const tituloInput = card.querySelector('[data-mat-field="titulo"]');
      const urlInput = card.querySelector('[data-mat-field="url"]');
      const openLinkEl = card.querySelector('[data-mat-open-link]');

      if (tituloInput) {
        tituloInput.addEventListener('input', () => {
          if (state.editingMaterialItems[idx]) {
            state.editingMaterialItems[idx].titulo = tituloInput.value;
          }
        });
      }
      if (urlInput) {
        urlInput.addEventListener('input', () => {
          if (state.editingMaterialItems[idx]) {
            state.editingMaterialItems[idx].url = urlInput.value;
          }
          if (openLinkEl) {
            const raw = urlInput.value.trim();
            if (raw) {
              const normalized = /^(https?:\/\/|mailto:|tel:)/i.test(raw)
                ? raw
                : (/^[a-z0-9.-]+\.[a-z]{2,}/i.test(raw) && state.editingMaterialItems[idx]?.tipo === 'link'
                  ? `https://${raw}`
                  : utils.resolveAssetUrl(raw));
              openLinkEl.href = normalized;
              openLinkEl.style.display = '';
            } else {
              openLinkEl.href = '#';
              openLinkEl.style.display = 'none';
            }
          }
        });
      }

      card.querySelector('[data-mat-action="up"]')?.addEventListener('click', () => {
        if (idx <= 0) return;
        const arr = state.editingMaterialItems;
        [arr[idx - 1], arr[idx]] = [arr[idx], arr[idx - 1]];
        renderMaterialResourcesEditor();
      });

      card.querySelector('[data-mat-action="down"]')?.addEventListener('click', () => {
        const arr = state.editingMaterialItems;
        if (idx >= arr.length - 1) return;
        [arr[idx + 1], arr[idx]] = [arr[idx], arr[idx + 1]];
        renderMaterialResourcesEditor();
      });

      card.querySelector('[data-mat-action="remove"]')?.addEventListener('click', () => {
        state.editingMaterialItems.splice(idx, 1);
        renderMaterialResourcesEditor();
      });

      card.querySelector('[data-mat-action="pick"]')?.addEventListener('click', () => {
        openMediaPicker((relPath) => {
          if (state.editingMaterialItems[idx]) {
            state.editingMaterialItems[idx].url = relPath;
            renderMaterialResourcesEditor();
          }
        }, 'pdf', 'assets/materiais');
      });
    });

    if (focusIndex !== null && focusIndex >= 0) {
      const targetCard = listEl.querySelector(`.material-resource-card[data-mat-item-index="${focusIndex}"]`);
      const targetUrlInput = targetCard?.querySelector('[data-mat-field="url"]');
      if (targetUrlInput) targetUrlInput.focus();
    }
  }

  function addMaterialResourceItem(item, shouldFocus = false) {
    if (!Array.isArray(state.editingMaterialItems)) {
      state.editingMaterialItems = [];
    }
    state.editingMaterialItems.push({
      tipo: item.tipo === 'pdf' ? 'pdf' : 'link',
      url: String(item.url || '').trim(),
      titulo: String(item.titulo || '').trim()
    });
    renderMaterialResourcesEditor(shouldFocus ? state.editingMaterialItems.length - 1 : null);
  }

  async function handleMaterialDirectPdfUpload(fileList) {
    const allFiles = Array.from(fileList || []);
    if (!allFiles.length) return;

    const statusEl = document.getElementById('mat-form-pdf-upload-status');
    const showMatStatus = (msg, type = '') => {
      if (!statusEl) return;
      statusEl.textContent = msg;
      statusEl.className = `media-upload-status${type ? ' ' + type : ''}`;
      statusEl.style.display = 'block';
    };

    const validPdfs = allFiles.filter(f => /\.pdf$/i.test(f.name) || f.type === 'application/pdf');
    const invalidCount = allFiles.length - validPdfs.length;

    if (!validPdfs.length) {
      const msg = 'Selecione um ou mais arquivos no formato PDF (.pdf).';
      showMatStatus(`❌ ${msg}`, 'error');
      utils.showToast(msg, 'danger');
      return;
    }

    if (state.serverMode !== 'php') {
      const msg = 'Envio de PDF disponível apenas quando o painel está rodando no servidor PHP.';
      showMatStatus(`⚠️ ${msg}`, 'error');
      utils.showToast(msg, 'warning');
      return;
    }

    const uploadBtn = document.getElementById('btn-mat-upload-pdf');
    if (uploadBtn) uploadBtn.disabled = true;
    showMatStatus(`⏳ Enviando ${validPdfs.length} PDF(s) para assets/materiais/...`);

    try {
      const uploaded = await uploadMediaFiles(validPdfs, 'assets/materiais', false, 'pdf');
      if (uploaded && uploaded.length > 0) {
        uploaded.forEach(u => {
          if (u && u.path) {
            state.editingMaterialItems.push({
              tipo: 'pdf',
              url: u.path,
              titulo: ''
            });
          }
        });
        renderMaterialResourcesEditor();
        const skippedNote = invalidCount > 0 ? ` (${invalidCount} arquivo(s) não-PDF ignorado(s).)` : '';
        const msg = uploaded.length === 1
          ? `✅ PDF "${uploaded[0].name}" adicionado! Clique em "Gravar Material" e depois em "Salvar Alterações".${skippedNote}`
          : `✅ ${uploaded.length} PDFs enviados e adicionados! Clique em "Gravar Material" e depois em "Salvar Alterações".${skippedNote}`;
        showMatStatus(msg, 'success');
      } else {
        showMatStatus('❌ Não foi possível enviar o(s) arquivo(s) PDF. Verifique o formato e o limite do servidor.', 'error');
      }
    } finally {
      if (uploadBtn) uploadBtn.disabled = false;
    }
  }

  function openMaterialModal(index = null) {
    if (!state.data) return;
    state.editingMaterialIndex = index;
    const isNew = index === null;
    const mat = !isNew ? state.data.materiais[index] : null;

    document.getElementById('modal-mat-title').textContent = isNew ? 'Novo Material' : 'Editar Material';

    const uploadStatus = document.getElementById('mat-form-pdf-upload-status');
    if (uploadStatus) {
      uploadStatus.style.display = 'none';
      uploadStatus.textContent = '';
    }

    if (mat) {
      document.getElementById('mat-form-id').value = mat.id || '';
      document.getElementById('mat-form-nome').value = mat.nome || '';
      document.getElementById('mat-form-id-min').value = mat.idadeMin || '';
      document.getElementById('mat-form-id-max').value = mat.idadeMax || '';
      document.getElementById('mat-form-preco').value = mat.precoCentavos != null ? utils.formatMoneyInput(mat.precoCentavos) : '';
      document.getElementById('mat-form-preco-parcelado').value = mat.precoParceladoCentavos != null ? utils.formatMoneyInput(mat.precoParceladoCentavos) : '';
      document.getElementById('mat-form-parcelas').value = mat.maxParcelas || 12;
      document.getElementById('mat-form-frete').checked = mat.frete !== false;
      state.editingMaterialItems = getMaterialResources(mat).map(item => ({ ...item }));
    } else {
      document.getElementById('mat-form-id').value = '';
      document.getElementById('mat-form-nome').value = '';
      document.getElementById('mat-form-id-min').value = '';
      document.getElementById('mat-form-id-max').value = '';
      document.getElementById('mat-form-preco').value = '';
      document.getElementById('mat-form-preco-parcelado').value = '';
      document.getElementById('mat-form-parcelas').value = 12;
      document.getElementById('mat-form-frete').checked = true;
      state.editingMaterialItems = [];
    }

    renderMaterialResourcesEditor();
    openModal('modal-material');
  }

  function saveMaterialModal() {
    let id = document.getElementById('mat-form-id').value.trim();
    const nome = document.getElementById('mat-form-nome').value.trim();
    const idadeMin = document.getElementById('mat-form-id-min').value ? parseInt(document.getElementById('mat-form-id-min').value) : null;
    const idadeMax = document.getElementById('mat-form-id-max').value ? parseInt(document.getElementById('mat-form-id-max').value) : null;
    const precoCentavos = utils.parseOptionalMoney(document.getElementById('mat-form-preco').value);
    const precoParceladoCentavos = utils.parseOptionalMoney(document.getElementById('mat-form-preco-parcelado').value);
    const maxParcelas = parseInt(document.getElementById('mat-form-parcelas').value) || 12;
    const frete = document.getElementById('mat-form-frete').checked;

    if (!nome) { alert('Informe o nome do material didático.'); return; }
    if (!id) id = utils.slugify(nome);

    const cleanItems = (state.editingMaterialItems || [])
      .map(item => {
        const tipo = item.tipo === 'pdf' ? 'pdf' : 'link';
        let url = String(item.url || '').trim();
        const titulo = String(item.titulo || '').trim();
        if (!url) return null;
        if (tipo === 'link' && !/^(https?:\/\/|assets\/|\/)/i.test(url) && /^[a-z0-9.-]+\.[a-z]{2,}/i.test(url)) {
          url = `https://${url}`;
        }
        const entry = { tipo, url };
        if (titulo) entry.titulo = titulo;
        return entry;
      })
      .filter(Boolean);

    const oldMat = (state.editingMaterialIndex !== null && state.data.materiais) ? (state.data.materiais[state.editingMaterialIndex] || {}) : {};
    const matObj = { ...oldMat, id, nome, maxParcelas, frete };
    if (precoCentavos !== null) matObj.precoCentavos = precoCentavos;
    else delete matObj.precoCentavos;
    if (precoParceladoCentavos !== null) matObj.precoParceladoCentavos = precoParceladoCentavos;
    else delete matObj.precoParceladoCentavos;
    if (idadeMin !== null) matObj.idadeMin = idadeMin;
    else delete matObj.idadeMin;
    if (idadeMax !== null) matObj.idadeMax = idadeMax;
    else delete matObj.idadeMax;

    const existingLinks = (oldMat.links && typeof oldMat.links === 'object') ? { ...oldMat.links } : {};
    delete existingLinks.tipo;
    delete existingLinks.url;
    delete existingLinks.pdfUrl;
    delete existingLinks.planoCurricular;
    delete existingLinks.itens;

    if (cleanItems.length > 0) {
      existingLinks.itens = cleanItems;
      const primary = cleanItems[0];
      existingLinks.tipo = primary.tipo;
      existingLinks.url = primary.url;
      if (primary.tipo === 'pdf') {
        existingLinks.pdfUrl = primary.url;
      } else {
        existingLinks.planoCurricular = primary.url;
      }
    }

    if (Object.keys(existingLinks).length > 0) {
      matObj.links = existingLinks;
    } else {
      delete matObj.links;
    }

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
    if (m) {
      document.getElementById('materia-form-id').value = m.id || '';
      document.getElementById('materia-form-nome').value = m.nome || '';
      document.getElementById('materia-form-carga').value = m.cargaSemanalMinutos || 120;
      document.getElementById('materia-form-preco').value = m.precoCentavos != null ? utils.formatMoneyInput(m.precoCentavos) : '';
    } else {
      document.getElementById('materia-form-id').value = '';
      document.getElementById('materia-form-nome').value = '';
      document.getElementById('materia-form-carga').value = 120;
      document.getElementById('materia-form-preco').value = '';
    }
    openModal('modal-materia');
  }

  function saveMateriaModal() {
    let id = document.getElementById('materia-form-id').value.trim();
    const nome = document.getElementById('materia-form-nome').value.trim();
    const cargaSemanalMinutos = parseInt(document.getElementById('materia-form-carga').value) || 120;
    const precoCentavos = utils.parseOptionalMoney(document.getElementById('materia-form-preco').value);

    if (!nome) { alert('Informe o nome da matéria.'); return; }
    if (!id) id = utils.slugify(nome);

    const oldM = (state.editingMateriaIndex !== null && state.data.materias) ? (state.data.materias[state.editingMateriaIndex] || {}) : {};
    const isLegacyMateriaRoute =
      !oldM.rota ||
      /^(?:turmas|materias)\//i.test(oldM.rota) ||
      /^materia\.html(\?|$)/i.test(oldM.rota);
    const mObj = {
      ...oldM,
      id,
      nome,
      cargaSemanalMinutos,
      rota: isLegacyMateriaRoute ? `turmas.html?materia=${encodeURIComponent(id)}` : oldM.rota,
      ofertaIds: oldM.ofertaIds || [id]
    };

    if (precoCentavos !== null) {
      mObj.precoCentavos = precoCentavos;
    } else {
      delete mObj.precoCentavos;
    }

    if (!state.data.materias) state.data.materias = [];

    if (state.editingMateriaIndex !== null) {
      const oldId = oldM.id;
      state.data.materias[state.editingMateriaIndex] = mObj;
      if (oldId && oldId !== id && Array.isArray(state.data.ofertas)) {
        state.data.ofertas.forEach(o => {
          if (o && o.materiaId === oldId) o.materiaId = id;
        });
      }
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
      rota: `turmas.html?oferta=${encodeURIComponent(id)}`,
      ativo
    };

    if (!state.data.ofertas) state.data.ofertas = [];

    if (state.editingOfertaIndex !== null) {
      const oldO = state.data.ofertas[state.editingOfertaIndex] || {};
      const oldId = oldO.id;
      state.data.ofertas[state.editingOfertaIndex] = oObj;
      if (oldId && oldId !== id && Array.isArray(state.data.turmas)) {
        state.data.turmas.forEach(t => {
          if (t && t.ofertaId === oldId) t.ofertaId = id;
        });
      }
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
    document.getElementById('btn-reload-db')?.addEventListener('click', reloadFromDatabase);
    document.getElementById('btn-refresh-backups')?.addEventListener('click', renderBackups);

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
  }

  // Funções expostas para chamadas inline (onclick="app...")
  window.app = {
    login: handleLogin,
    logout: handleLogout,
    changePassword: handleChangePassword,
    resetPassword: handleResetPassword,
    reloadData: reloadFromDatabase,
    saveData: saveAllData,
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
    restoreServerBackup: async (versionNum) => {
      const vId = Number(versionNum || 0);
      if (!vId) return;
      if (!confirm(`Restaurar a Versão v${vId} do MySQL?\n\nEla será publicada como a nova versão mais recente do site (nenhuma versão anterior será apagada).`)) return;
      try {
        const headers = { 'Content-Type': 'application/json' };
        if (state.csrfToken) {
          headers['X-CSRF-Token'] = state.csrfToken;
        }
        const res = await fetch(`${PHP_API_URL}?action=restore`, {
          method: 'POST',
          credentials: 'same-origin',
          headers,
          body: JSON.stringify({ version: vId })
        });
        const json = await res.json().catch(() => ({}));
        if (res.status === 401) {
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
        if (json.version) {
          state.loadedFileName = `MySQL • Versão v${json.version}`;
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
    },
    refreshMedia: () => loadMediaFiles(true),
    copyMediaPath: async (path) => {
      const ok = await utils.copyToClipboard(path);
      if (ok) {
        utils.showToast(`Caminho copiado: ${path}`, 'success');
      } else {
        prompt('Copie o caminho do arquivo:', path);
      }
    },
    replaceMedia: (path) => triggerReplaceMedia(path),
    openRenameMedia: (path) => openRenameMediaModal(path),
    deleteMedia: (path) => deleteMediaFile(path),
    deleteEmptyFolder: (folder) => deleteEmptyFolder(folder),
    previewMedia: (path) => openMediaPreview(path),
    openMediaPicker: (targetInputId, category, defaultFolder) => openMediaPicker(targetInputId, category, defaultFolder),
    selectPickedMedia: (path) => applyMediaPickerSelection(path),
    refreshInlinePreview: (inputId, category) => renderInlineMediaPreview(inputId, category)
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
