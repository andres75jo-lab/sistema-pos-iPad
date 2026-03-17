/* --- app.js ---
   This file contains the inline JavaScript extracted from index.html
   Keep external script tags (with src) in index.html as they were.
*/

// --- API client helpers (backend integration) ---
(function () {
  // Detectar entorno de desarrollo servido en puerto 8000 u 8002 (python http.server)
  // y apuntar API al backend Node en 3000.
  // También detectar si se abre como archivo local (file://)
  const isLocalFile = location.protocol === 'file:';
  const isLocalhost = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  const isDevStatic = isLocalhost && (location.port === '8000' || location.port === '8002');
  
  const REMOTE_API_HTTPS = 'https://tecnologymaps2025.com/api';
  const REMOTE_API_HTTP = 'http://tecnologymaps2025.com/api';
  const VPS_API_HTTP_IP = 'http://186.28.10.132/api';

  const isTecnologyMapsDomain = (() => {
    try {
      const h = String(location.hostname || '').toLowerCase();
      return h === 'tecnologymaps2025.com' || h.endsWith('.tecnologymaps2025.com');
    } catch (_) {
      return false;
    }
  })();

  const buildApiCandidates = () => {
    try {
      if (isTecnologyMapsDomain) {
        return [ `${location.origin}/api`, REMOTE_API_HTTPS, VPS_API_HTTP_IP, REMOTE_API_HTTP ];
      }
      return [ REMOTE_API_HTTPS, VPS_API_HTTP_IP, REMOTE_API_HTTP ];
    } catch (_) {
      return [ REMOTE_API_HTTPS, VPS_API_HTTP_IP, REMOTE_API_HTTP ];
    }
  };

  let API_BASE = buildApiCandidates()[0];
  window.API_BASE_CANDIDATES = buildApiCandidates();

  let needsCacheClear = false;
  const CACHE_VERSION = 'pos_cache_v2_2026_03_recipes_settings_fix';
  try {
      const storedVersion = localStorage.getItem('POS_CACHE_VERSION');
      if (storedVersion !== CACHE_VERSION) {
          needsCacheClear = true;
          // Preservar sesión y cuenta antes de limpiar cache
          let prevAccountId = null;
          let prevToken = null;
          let prevUser = null;
          try {
              prevAccountId = localStorage.getItem('POS_ACCOUNT_ID');
              prevToken = localStorage.getItem('POS_SESSION_TOKEN');
              prevUser = localStorage.getItem('POS_CURRENT_USER');
          } catch (_) {}
          localStorage.clear();
          sessionStorage.clear();
          // Restaurar claves críticas
          try {
              if (prevAccountId) localStorage.setItem('POS_ACCOUNT_ID', prevAccountId);
              if (prevToken) localStorage.setItem('POS_SESSION_TOKEN', prevToken);
              if (prevUser) localStorage.setItem('POS_CURRENT_USER', prevUser);
          } catch (_) {}
          localStorage.setItem('POS_CACHE_VERSION', CACHE_VERSION);
      }
  } catch (e) {}

  if (needsCacheClear) {
      try {
          if ('caches' in window) {
              caches.keys().then(names => {
                  names.forEach(n => caches.delete(n));
              });
          }
          if ('serviceWorker' in navigator) {
              navigator.serviceWorker.getRegistrations().then(regs => {
                  regs.forEach(r => r.unregister());
              });
          }
      } catch (e) {}
  }

  window.API_BASE = API_BASE;
  window.POS_ACCOUNT_ID = localStorage.getItem('POS_ACCOUNT_ID');
  window.POS_SESSION_TOKEN = localStorage.getItem('POS_SESSION_TOKEN');

  function getEffectiveAccountId() {
      if (window.POS_ACCOUNT_ID && window.POS_ACCOUNT_ID !== 'default') return window.POS_ACCOUNT_ID;
      try {
          const u = JSON.parse(localStorage.getItem('POS_CURRENT_USER') || '{}');
          if (u && u.account && u.account !== 'default') {
              window.POS_ACCOUNT_ID = u.account;
              return u.account;
          }
          if (u && u.username) {
              const uname = String(u.username).toLowerCase();
              if (uname === 'luis' || uname === 'marianam') {
                  window.POS_ACCOUNT_ID = '0001';
                  return '0001';
              }
          }
      } catch (_) {}
      return window.POS_ACCOUNT_ID || null;
  }

  function getAuthHeaders() {
      const headers = {
        'Accept': 'application/json',
      };
      
      const acc = getEffectiveAccountId();
      if (acc && acc !== 'default') {
          headers['X-Account-ID'] = acc;
      }
      
      if (window.POS_SESSION_TOKEN) {
          headers['Authorization'] = `Bearer ${window.POS_SESSION_TOKEN}`;
      }
      return headers;
  }
  
  // Try to restore user session if exists


  async function pingApi() {
    // Si el modo local está forzado, nunca activar API
    if (localStorage.getItem('pos_force_local') === '1') {
      window.USE_API = false;
      return false;
    }
    try {
      const candidates = Array.from(new Set([...(window.API_BASE_CANDIDATES || []), API_BASE].filter(Boolean)));
      for (const base of candidates) {
        try {
          const res = await fetch(`${base}/health`, { cache: 'no-store' });
          if (res.ok) {
            API_BASE = base;
            window.API_BASE = base;
            window.USE_API = true;
            return true;
          }
        } catch (_) {}
      }
    } catch (err) {
      // ignore
    }
    window.USE_API = false;
    return false;
  }

  function buildApiUrl(path) {
    const acc = getEffectiveAccountId();
    const hasAccParam = /(?:\?|&)account_id=/.test(path);
    if (!acc || acc === 'default' || hasAccParam) {
      return `${API_BASE}${path}`;
    }
    return `${API_BASE}${path}${path.includes('?') ? `&account_id=${encodeURIComponent(acc)}` : `?account_id=${encodeURIComponent(acc)}`}`;
  }
  
  async function apiGet(path) {
    const url = buildApiUrl(path);
    const res = await fetch(url, {
      credentials: 'same-origin',
      headers: getAuthHeaders(),
    });
    if (!res.ok) throw new Error(`GET ${path} failed: ${res.status}`);
    return res.json();
  }

  async function apiPost(path, data) {
    const url = buildApiUrl(path);
    const res = await fetch(url, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 
        'Content-Type': 'application/json', 
        ...getAuthHeaders()
      },
      body: JSON.stringify(data || {}),
    });
    if (!res.ok) {
      let message = `POST ${path} failed: ${res.status}`;
      try {
        const body = await res.json();
        // Prefer server message if available
        if (body && body.message) {
            message = `${body.message} (HTTP ${res.status})`;
        } else if (body && body.error) {
            message += ` (${body.error})`;
        }
      } catch (_) { /* ignore */ }
      throw new Error(message);
    }
    return res.json();
  }

  async function apiDelete(path) {
    const url = buildApiUrl(path);
    const res = await fetch(url, {
      method: 'DELETE',
      credentials: 'same-origin',
      headers: getAuthHeaders(),
    });
    if (!res.ok) {
      let message = `DELETE ${path} failed: ${res.status}`;
      try {
        const body = await res.json();
        if (body && body.message) {
             message = body.message;
        } else if (body && body.error) {
             message += ` (${body.error})`;
        }
      } catch (_) { /* ignore */ }
      throw new Error(message);
    }
    // Puede devolver {ok:true}
    try { return await res.json(); } catch (_) { return { ok: true }; }
  }

  async function apiPut(path, data) {
    const url = buildApiUrl(path);
    const res = await fetch(url, {
      method: 'PUT',
      credentials: 'same-origin',
      headers: { 
        'Content-Type': 'application/json', 
        ...getAuthHeaders()
      },
      body: JSON.stringify(data || {}),
    });
    if (!res.ok) {
      let message = `PUT ${path} failed: ${res.status}`;
      try {
        const body = await res.json();
        if (body && body.message) {
            message = body.message;
        } else if (body && body.error) {
            message += ` (${body.error})`;
        }
      } catch (_) { /* ignore */ }
      throw new Error(message);
    }
    return res.json();
  }

  document.addEventListener('DOMContentLoaded', () => { 
      pingApi(); 
      // Account ID pre-fill removed per user request
      
      // Check if already logged in (consolidated from main.js)
      if (window.checkLoginStatus) {
          window.checkLoginStatus();
      }

      // Asegurar valores por defecto en inputs de fecha (iOS/iPad muestran vacío si no hay valor)
      try {
        const now = new Date();
        const tz = now.getTimezoneOffset();
        const todayLocal = new Date(now.getTime() - tz * 60000).toISOString().slice(0, 10);
        const sevenDaysAgo = new Date(now); sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
        const start7Local = new Date(sevenDaysAgo.getTime() - tz * 60000).toISOString().slice(0, 10);

        const setIfEmpty = (id, val) => {
          const el = document.getElementById(id);
          if (el && !el.value) el.value = val;
        };

        // Pantalla principal / dashboard
        setIfEmpty('report-end-date', todayLocal);
        setIfEmpty('report-start-date', start7Local);
        setIfEmpty('metrics-end-date', todayLocal);
        setIfEmpty('metrics-start-date', start7Local);

        // Panel de reportes dentro de utilidades
        setIfEmpty('reports-end-date', todayLocal);
        setIfEmpty('reports-start-date', start7Local);

        // Gastos, vales, recordatorios y proveedores
        setIfEmpty('expense-date', todayLocal);
        setIfEmpty('voucher-date', todayLocal);
        setIfEmpty('reminder-date', todayLocal);
        setIfEmpty('supplier-due-date', todayLocal);

        // Empleados: historial
        setIfEmpty('att-history-end-date', todayLocal);
        setIfEmpty('att-history-start-date', start7Local);

        // Historial de facturas
        setIfEmpty('invoice-end-date', todayLocal);
        setIfEmpty('invoice-start-date', start7Local);

        // Movimientos de caja
        setIfEmpty('movement-end-date', todayLocal);
        setIfEmpty('movement-start-date', start7Local);
      } catch (_) {}
  });
  window.apiGet = apiGet;
  window.apiPost = apiPost;
  window.apiPut = apiPut;
  window.apiDelete = apiDelete;
  window.pingApi = pingApi;
  window.getAuthHeaders = getAuthHeaders;
})();

// --- Login Function (Moved to top for reliability) ---
window.login = async function() {
    const username = document.getElementById('username').value.trim();
    const password = document.getElementById('password').value;

    if (!username || !password) {
        showToast('error', 'Error', 'Por favor ingresa Usuario y Contraseña');
        return;
    }

    // --- ACCESO TEMPORAL DE PRUEBA (eliminar antes de producción) ---
    if (username === 'admin' && password === 'admin123') {
        currentUser = { username: 'admin', name: 'Admin Temporal', role: 'admin', store: 'principal', status: 'activo' };
        window.currentUser = currentUser;
        window.USE_API = false;
        window.POS_ACCOUNT_ID = 'local';
        localStorage.setItem('POS_CURRENT_USER', JSON.stringify(currentUser));
        loadFromLocalStorage();
        document.getElementById('login-error').textContent = '';
        document.getElementById('sidebar').classList.remove('hidden');
        showScreen('pos-screen');
        applyAppearanceSettings();
        updateSettingsUI();
        (function syncInventoryTabBar() {
            const tabBar = document.getElementById('inventory-tabs-bar');
            if (tabBar) tabBar.classList.toggle('hidden', !settings.recipesEnabled && !settings.heladeriaEnabled);
            if (settings.recipesEnabled || settings.heladeriaEnabled) {
                _applyInventoryTabsUI();
                updateInventoryForm();
            }
        })();
        applyBrandName();
        updateCashRegisterUI();
        updateRoleBadges();
        checkLowStockBadge();
        showToast('success', 'Bienvenido', 'Acceso temporal de administrador');
        return;
    }
    // --- FIN ACCESO TEMPORAL ---

    const loginBtn = document.querySelector('#login-screen button[type="submit"]');
    const originalBtnText = loginBtn ? loginBtn.innerHTML : 'Ingresar';
    if (loginBtn) {
        loginBtn.disabled = true;
        loginBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Verificando...';
    }

    try {
        let authenticatedUser = null;
        let targetAccountId = null; // Will be resolved by server
        let serverAuthSuccess = false;

        const apiOk = await (window.pingApi ? window.pingApi() : Promise.resolve(false));
        if (!apiOk || !window.API_BASE) {
            throw new Error('No se pudo conectar al servidor. Verifica tu internet o el VPS.');
        }

        try {
            const apiBase = window.API_BASE;
            const res = await fetch(`${apiBase}/login`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ username, password })
            });

            if (res.ok) {
                const data = await res.json();
                if (data.success) {
                    authenticatedUser = data.user;
                    targetAccountId = data.account_id;
                    serverAuthSuccess = true;
                    // Respetar modo local aunque el servidor autentique
                    if (localStorage.getItem('pos_force_local') !== '1') window.USE_API = true;
                    if (data.token) {
                        localStorage.setItem('POS_SESSION_TOKEN', data.token);
                        window.POS_SESSION_TOKEN = data.token;
                    }
                }
            } else if (res.status === 401) {
                const errData = await res.json().catch(() => ({}));
                throw new Error(errData.message || 'Usuario o contraseña incorrectos');
            } else {
                const errText = await res.text().catch(() => '');
                throw new Error(`Error del servidor (${res.status}): ${errText}`);
            }
        } catch (e) {
            console.error("Error en login remoto:", e);
            throw e;
        }

        if (!authenticatedUser) {
            throw new Error('Usuario no encontrado o contraseña incorrecta');
        }

        const user = authenticatedUser;
        const status = user.status || 'activo';
        if (status !== 'activo' && status !== 'active') {
            throw new Error(status === 'deshabilitado' ? 'Perfil deshabilitado' : 'Perfil cerrado');
        }

        window.POS_ACCOUNT_ID = targetAccountId;
        localStorage.setItem('POS_ACCOUNT_ID', targetAccountId);
        currentUser = { ...user, account: targetAccountId, store: user.store || 'principal' };
        window.currentUser = currentUser;
    
        localStorage.setItem('POS_CURRENT_USER', JSON.stringify(currentUser));
        
        if (window.USE_API && serverAuthSuccess) {
            // Only fetch users if admin, to avoid 403 errors
            if (currentUser.role === 'admin' || currentUser.role === 'super_admin') {
                window.apiGet('/users').then(fetchedUsers => {
                    if (Array.isArray(fetchedUsers)) {
                        users = fetchedUsers;
                        localStorage.setItem(`pos_users_${targetAccountId}`, JSON.stringify(users));
                    }
                }).catch(() => {});
            }
        } else if (!serverAuthSuccess) {
             const key = `pos_users_${targetAccountId}`;
             const localUsers = JSON.parse(localStorage.getItem(key) || '[]');
             if (localUsers.length > 0) users = localUsers;
        }

        loadFromLocalStorage();

        try {
            if (window.USE_API && typeof window.fetchSettings === 'function') {
                const store = currentUser && currentUser.store ? currentUser.store : 'principal';
                const remoteSettings = await window.fetchSettings(store);
                if (remoteSettings && typeof remoteSettings === 'object') {
                    settings = { ...settings, ...remoteSettings };
                    
                    // IMPORTANTE: Asegurar branding global desde el inicio
                    if (remoteSettings.storeName) settings.storeName = remoteSettings.storeName;
                    if (remoteSettings.primaryColor) settings.primaryColor = remoteSettings.primaryColor;
                    if (remoteSettings.darkMode !== undefined) settings.darkMode = remoteSettings.darkMode;

                    if (store !== 'principal') {
                        try {
                            const principalSettings = await window.fetchSettings('principal');
                            if (principalSettings && typeof principalSettings === 'object' && principalSettings.monthlyCertificate) {
                                settings.monthlyCertificate = { ...(settings.monthlyCertificate || {}), ...(principalSettings.monthlyCertificate || {}) };
                            }
                        } catch (_) {}
                    }

                    try {
                        const key = typeof getAccountStorageKey === 'function' ? getAccountStorageKey('pos_settings') : 'pos_settings';
                        localStorage.setItem(key, JSON.stringify(settings));
                    } catch (_) {}
                }
            }
        } catch (_) {}

        updateAccountDebugInfo();

        document.getElementById('login-error').textContent = '';
        try { if (document.activeElement) document.activeElement.blur(); } catch (_) {}
        document.getElementById('sidebar').classList.remove('hidden');
        showScreen('pos-screen');
        
        // Aplicar apariencia ANTES de mostrar la UI completa
        applyAppearanceSettings();

        updateSettingsUI();
        // Inicializar pestañas de inventario si recipesEnabled ya está activo
        (function syncInventoryTabBar() {
            const tabBar = document.getElementById('inventory-tabs-bar');
            if (tabBar) tabBar.classList.toggle('hidden', !settings.recipesEnabled && !settings.heladeriaEnabled);
            if (settings.recipesEnabled || settings.heladeriaEnabled) {
                _applyInventoryTabsUI();
                updateInventoryForm();
            }
        })();
        applyBrandName();
        updateCashRegisterUI();
        updateEmployeeSelect();
        updateAttendanceUI();
        updateDiscountsList();
        updateRoleBadges();
        checkLowStockBadge();
        checkAdminFeatures();
        showAdminNotificationsIfAny();
        
        try { syncFetchProductsAndReplace(); } catch (_) {}
        try { syncFetchDevoluciones(); } catch (_) {}
        try { syncFetchEmployees(); } catch (_) {}
        try { window.apiGet('/auth/me'); } catch (_) {}
        
        showToast('success', 'Bienvenido', `Hola ${user.name || user.username}!`);

    } catch (error) {
        alert(`Error al conectar: ${error.message}\nIntentando conectar a: ${window.API_BASE}`);
        const errorEl = document.getElementById('login-error');
        if (errorEl) errorEl.textContent = error.message;
        showToast('error', 'Error de acceso', error.message);
    } finally {
        if (loginBtn) {
            loginBtn.disabled = false;
            loginBtn.innerHTML = originalBtnText;
        }
    }
};

// --- Check Login Status Helper ---
window.checkLoginStatus = async function() {
    try {
        const storedUser = localStorage.getItem('POS_CURRENT_USER');
        const storedToken = localStorage.getItem('POS_SESSION_TOKEN');
        const storedAccountId = localStorage.getItem('POS_ACCOUNT_ID');
        if (!storedUser || !storedToken) return false;
        const user = JSON.parse(storedUser);
        if (!user || !user.username) return false;
        // Pre-cargar sesión: el DOMContentLoaded principal verificará currentUser
        currentUser = user;
        window.currentUser = user;
        window.POS_SESSION_TOKEN = storedToken;
        window.POS_ACCOUNT_ID = storedAccountId || 'default';
        window.USE_API = true;
        console.log('Sesión pre-restaurada para:', user.username);
        return true;
    } catch (_) {
        return false;
    }
};


// --- Offline-first sync layer ---
(function () {
  const LS_KEYS = {
    offlineOps: 'pos_offline_ops',
    cacheProducts: 'pos_cache_products',
    cacheSales: 'pos_cache_sales',
    cacheCash: 'pos_cache_cash',
    cacheSettings: 'pos_cache_settings',
  };

  function loadQueue() {
    try {
      const raw = localStorage.getItem(LS_KEYS.offlineOps) || '[]';
      const arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr : [];
    } catch (_) {
      return [];
    }
  }

  function saveQueue(queue) {
    localStorage.setItem(LS_KEYS.offlineOps, JSON.stringify(queue));
  }

  function approxJsonBytes(obj) {
    try {
      const s = JSON.stringify(obj || null);
      return s ? s.length : 0;
    } catch (_) {
      return 0;
    }
  }

  function parseStatusFromError(err) {
    try {
      const m = String(err && err.message || '').match(/failed:\s*(\d+)|HTTP\s*(\d+)/);
      if (m) return Number(m[1] || m[2]) || null;
    } catch (_) {}
    return null;
  }

  async function safeApiGet(path, cacheKey) {
    // Append account ID to cacheKey to ensure isolation
    const accountId = window.POS_ACCOUNT_ID;
    const effectiveCacheKey = cacheKey ? `${cacheKey}_${accountId}` : null;

    if (window.USE_API) {
      try {
        const data = await window.apiGet(path);
        if (effectiveCacheKey) localStorage.setItem(effectiveCacheKey, JSON.stringify(data));
        return data;
      } catch (_) {
        // cae al cache
      }
    }
    if (effectiveCacheKey) {
      try {
        const raw = localStorage.getItem(effectiveCacheKey) || '[]';
        return JSON.parse(raw);
      } catch (_) {
        return [];
      }
    }
    return [];
  }

  async function safeApiPost(path, payload, opts = {}) {
    const { cacheKey } = opts;
    if (window.USE_API) {
      try {
        const res = await window.apiPost(path, payload);
        // Even on success, update cache for consistency
        try {
            updateCacheForPost(path, payload, cacheKey, res);
        } catch (_) {}
        return res;
      } catch (err) {
        const status = parseStatusFromError(err);
        if (path === '/settings' && status && status >= 400) {
          throw err;
        }
        // queue si falla
      }
    }
    const op = { method: 'POST', path, payload, ts: Date.now(), attempts: 0 };
    const q = loadQueue();
    q.push(op);
    saveQueue(q);

    // Mejor esfuerzo: actualiza caches locales para consistencia visual
    try {
        updateCacheForPost(path, payload, cacheKey);
    } catch (_) { /* ignore */ }

    return { ok: true, queued: true };
  }

  function updateCacheForPost(path, payload, cacheKey, res = null) {
      const accountId = window.POS_ACCOUNT_ID;
      
      if (cacheKey && path === '/products') {
        const effectiveCacheKey = `${LS_KEYS.cacheProducts}_${accountId}`;
        const current = JSON.parse(localStorage.getItem(effectiveCacheKey) || '[]');
        const nextId = res && res.id ? res.id : (current.reduce((m, p) => Math.max(m, Number(p.id) || 0), 0) || 0) + 1;
        current.push({ id: nextId, ...payload });
        localStorage.setItem(effectiveCacheKey, JSON.stringify(current));
      }
      if (cacheKey && path === '/sales') {
        const effectiveCacheKey = `${LS_KEYS.cacheSales}_${accountId}`;
        const current = JSON.parse(localStorage.getItem(effectiveCacheKey) || '[]');
        current.unshift({ id: res && res.id ? res.id : `local-${Date.now()}`, ...payload });
        localStorage.setItem(effectiveCacheKey, JSON.stringify(current));
      }
      if (cacheKey && path === '/settings') {
        const effectiveCacheKey = `${LS_KEYS.cacheSettings}_${accountId}`;
        const current = JSON.parse(localStorage.getItem(effectiveCacheKey) || '{}');
        const next = payload && payload.settings ? payload.settings : (payload || {});
        const merged = { ...(current || {}), ...(next || {}) };
        localStorage.setItem(effectiveCacheKey, JSON.stringify(merged));
      }
  }

  async function safeApiPut(path, payload, opts = {}) {
    const { cacheKey, matchField } = opts;
    let success = false;
    let response = null;

    if (window.USE_API) {
      try {
        response = await window.apiPut(path, payload);
        success = true;
      } catch (_) {
        // queue si falla
      }
    }

    if (!success) {
        const op = { method: 'PUT', path, payload, ts: Date.now() };
        const q = loadQueue();
        q.push(op);
        saveQueue(q);
        response = { ok: true, queued: true };
    }

    // Actualizar cache optimista (siempre)
    try {
        if (cacheKey && path.startsWith('/products')) {
            const accountId = window.POS_ACCOUNT_ID;
            const effectiveCacheKey = `${LS_KEYS.cacheProducts}_${accountId}`;
            const current = JSON.parse(localStorage.getItem(effectiveCacheKey) || '[]');
            
            // Extract SKU/Code from path or payload
            // Path: /products/SKU123
            const urlSku = path.split('/').pop();
            const sku = decodeURIComponent(urlSku);
            
            const idx = current.findIndex(p => (p.sku === sku) || (p.code === sku) || (p.id === sku));
            if (idx !== -1) {
                // Merge updates
                current[idx] = { ...current[idx], ...payload };
                localStorage.setItem(effectiveCacheKey, JSON.stringify(current));
            }
        }
    } catch (e) { console.error('Error updating cache for PUT:', e); }

    return response;
  }

  async function flushQueue() {
    const q = loadQueue();
    if (!q.length) return { flushed: 0, pending: 0 };
    const remaining = [];
    for (const op of q) {
      if (!window.USE_API) { remaining.push(op); continue; }
      try {
        const method = op && op.method ? String(op.method).toUpperCase() : 'POST';
        const attempts = Number(op && op.attempts) || 0;

        if (op && op.path === '/settings') {
          const bytes = approxJsonBytes(op.payload);
          if (bytes > (2.5 * 1024 * 1024)) {
            continue;
          }
        }

        if (method === 'PUT') {
          await window.apiPut(op.path, op.payload);
        } else {
          await window.apiPost(op.path, op.payload);
        }
      } catch (err) {
        const status = parseStatusFromError(err);
        const nextAttempts = (Number(op && op.attempts) || 0) + 1;
        if (op && op.path === '/settings' && status && status >= 500) {
          continue;
        }
        if (nextAttempts >= 3) {
          continue;
        }
        remaining.push({ ...(op || {}), method: op.method || 'POST', attempts: nextAttempts });
      }
    }
    saveQueue(remaining);
    return { flushed: q.length - remaining.length, pending: remaining.length };
  }

  async function refreshApiStatus() {
    const ok = await (window.pingApi ? window.pingApi() : Promise.resolve(false));
    if (ok) {
        const res = await flushQueue();
        if (res && res.flushed > 0) {
            window.dispatchEvent(new CustomEvent('offline-data-flushed', { detail: res }));
        }
    }
    return ok;
  }

  // Exponer utilidades globales
  window.safeApiGet = safeApiGet;
  window.safeApiPost = safeApiPost;
  window.flushQueue = flushQueue;
  window.refreshApiStatus = refreshApiStatus;
  window.hasRole = function(roles){ try { const r = (window.currentUser && window.currentUser.role) || 'cashier'; return Array.isArray(roles)? roles.includes(r): false; } catch(_) { return false; } };
  window.guardAction = function(roles, fn){ if (window.hasRole(roles)) return fn(); try { showToast && showToast('error','Acceso denegado','No tienes permiso'); } catch(_) {} };

  // Wrappers de dominio (puedes usarlos en tu UI)
  window.fetchProducts = () => safeApiGet('/products', LS_KEYS.cacheProducts);
  window.saveProduct = (product) => safeApiPost('/products', product, { cacheKey: LS_KEYS.cacheProducts });
  window.getCashStatus = (store = 'principal') => {
    const acc = window.POS_ACCOUNT_ID;
    return safeApiGet(`/cash/status?store=${encodeURIComponent(store)}&account_id=${encodeURIComponent(acc)}`, LS_KEYS.cacheCash);
  };
  window.openCash = async (data) => {
    try {
      return await window.apiPost('/cash/open', data);
    } catch (e) {
      throw e;
    }
  };
  window.closeCash = async (data) => {
    try {
      return await window.apiPost('/cash/close', data);
    } catch (e) {
      throw e;
    }
  };
  window.saveSale = (sale) => safeApiPost('/sales', sale, { cacheKey: LS_KEYS.cacheSales });
  window.fetchSettings = (store = 'principal') => safeApiGet(`/settings?store=${encodeURIComponent(store)}&_t=${Date.now()}`, LS_KEYS.cacheSettings);
  window.saveSettings = (store, settingsObj) => safeApiPost('/settings', { store, settings: settingsObj }, { cacheKey: LS_KEYS.cacheSettings });

  const numericKeypadIds = new Set([
    'code-price',
    'expense-amount',
    'discount-amount-input',
    'new-product-price',
    'new-product-arrival-price',
    'employee-salary',
    'supplier-amount',
    'order-total',
    'order-initial-abono'
  ]);

  const dotThousandsIds = new Set([
    'order-total',
    'order-initial-abono'
  ]);

  function ensureNumericKeypad(el) {
    if (!el || !el.id || !numericKeypadIds.has(el.id)) return;
    try { el.setAttribute('inputmode', 'numeric'); } catch (_) {}
    try { el.setAttribute('pattern', '[0-9.]*'); } catch (_) {}
    try { el.setAttribute('autocomplete', 'off'); } catch (_) {}
    try { el.setAttribute('autocorrect', 'off'); } catch (_) {}
    try { el.setAttribute('autocapitalize', 'off'); } catch (_) {}
    try { el.setAttribute('spellcheck', 'false'); } catch (_) {}
    try { el.setAttribute('enterkeyhint', 'done'); } catch (_) {}
  }

  function formatDotThousands(raw) {
    const digits = String(raw || '').replace(/\D+/g, '');
    if (!digits) return '';
    const normalized = digits.replace(/^0+(?=\d)/, '');
    return normalized.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }

  document.addEventListener('focusin', (e) => {
    const el = e && e.target;
    if (!el || el.tagName !== 'INPUT') return;
    ensureNumericKeypad(el);
  }, true);

  document.addEventListener('input', (e) => {
    const el = e && e.target;
    if (!el || el.tagName !== 'INPUT') return;
    if (!el.id || !dotThousandsIds.has(el.id)) return;
    ensureNumericKeypad(el);
    const formatted = formatDotThousands(el.value);
    if (el.value !== formatted) {
      el.value = formatted;
      try { el.setSelectionRange(formatted.length, formatted.length); } catch (_) {}
    }
  }, true);

  // Reintentos periódicos y al recuperar conexión
  document.addEventListener('DOMContentLoaded', () => {
    try {
      numericKeypadIds.forEach((id) => {
        const el = document.getElementById(id);
        if (el) ensureNumericKeypad(el);
      });
    } catch (_) {}
    // Intentar cada 30s (era 10s — reducido para mejor fluidez)
    setInterval(refreshApiStatus, 30000);
    // Sync productos periódico para cross-device sync (cada 45s era 15s)
    setInterval(() => {
        if (typeof syncFetchProductsAndReplace === 'function') {
             syncFetchProductsAndReplace().catch(() => {});
        }
    }, 45000);

    // Sync estado de caja periódico (cada 20s)
    setInterval(async () => {
        if (typeof window.getCashStatus === 'function') {
            try {
                let store = 'principal';
                const status = await window.getCashStatus(store);
                if (status && typeof status.is_open !== 'undefined') {
                    // Detectar cambios
                    const changed = cashRegister.isOpen !== Boolean(status.is_open);
                    
                    cashRegister.isOpen = Boolean(status.is_open);
                    cashRegister.initialCash = Number(status.opening_amount) || 0;
                    
                    // Guardar estado sincronizado
                    const key = getAccountStorageKey('pos_cash_register');
                    localStorage.setItem(key, JSON.stringify(cashRegister));
                    
                    // Actualizar UI si hubo cambio o solo para refrescar valores
                    if (changed || cashRegister.isOpen) {
                        if (typeof updateCashRegisterUI === 'function') updateCashRegisterUI();
                        // updateDashboard podría no existir, lo omitimos o lo dejamos con check
                        if (typeof window.updateDashboard === 'function') window.updateDashboard();
                    }
                }
            } catch (e) { /* ignore */ }
        }
    }, 60000); // era 20s — reducido para mejor fluidez

    // Al volver online
    window.addEventListener('online', refreshApiStatus);

    // Sincronización Inicial Crítica (Usuarios y Caja)
    (async () => {
       if (navigator.onLine) {
           // 1. Sincronizar Usuarios
           if (typeof fetchUsers === 'function') {
               fetchUsers().catch(err => console.error('Error sync users:', err));
           }

           // 2. Sincronizar Caja (Forzando store principal para consistencia)
           if (typeof window.getCashStatus === 'function') {
               try {
                   // Normalizar store
                   let store = 'principal';
                   const status = await window.getCashStatus(store);
                   if (status && typeof status.is_open !== 'undefined') {
                       cashRegister.isOpen = Boolean(status.is_open);
                       cashRegister.initialCash = Number(status.opening_amount) || 0;
                       
                       // Guardar estado sincronizado
                       const key = getAccountStorageKey('pos_cash_register');
                       localStorage.setItem(key, JSON.stringify(cashRegister));
                       
                       // Actualizar UI si existe la función
                       if (typeof updateDashboard === 'function') updateDashboard();
                       if (typeof updateCashRegisterUI === 'function') updateCashRegisterUI();
                   }
               } catch (e) {
                   console.error('Error sync cash register:', e);
               }
           }
       }
    })();

    // Sincronizar configuración desde el servidor si está disponible
    (async () => {
      try {
        const store = (window.currentUser && window.currentUser.store) ? window.currentUser.store : 'principal';
        const remote = await (window.fetchSettings ? window.fetchSettings(store) : Promise.resolve(null));
        if (remote && typeof remote === 'object') {
          try {
            const key = typeof getAccountStorageKey === 'function' ? getAccountStorageKey('pos_settings') : 'pos_settings';
            const savedSettings = JSON.parse(localStorage.getItem(key) || '{}');
            const merged = { ...(savedSettings || {}), ...(remote || {}) };
            if (store !== 'principal') {
              try {
                const principal = await (window.fetchSettings ? window.fetchSettings('principal') : Promise.resolve(null));
                if (principal && typeof principal === 'object' && principal.monthlyCertificate) {
                  merged.monthlyCertificate = { ...(merged.monthlyCertificate || {}), ...(principal.monthlyCertificate || {}) };
                }
              } catch (_) { /* ignore */ }
            }
            localStorage.setItem(key, JSON.stringify(merged));
          } catch (_) { /* ignore */ }
        }
      } catch (_) { /* ignore */ }
    })();
  });
})();

// Escuchar cambios de almacenamiento (otra pestaña o usuario) para reflejar UI
window.addEventListener('storage', (e) => {
  try {
    const key = e.key || '';
    const isSettingsKey = key.startsWith('pos_settings_');
    const isCacheSettingsKey = typeof LS_KEYS !== 'undefined' && LS_KEYS && key.startsWith(`${LS_KEYS.cacheSettings}_`);
    if (isSettingsKey || isCacheSettingsKey) {
      const acctKey = typeof getAccountStorageKey === 'function' ? getAccountStorageKey('pos_settings') : 'pos_settings';
      let raw = localStorage.getItem(acctKey) || '{}';
      if ((!raw || raw === '{}') && typeof LS_KEYS !== 'undefined' && LS_KEYS) {
        const accId = window.POS_ACCOUNT_ID || '';
        const cacheKey = `${LS_KEYS.cacheSettings}_${accId}`;
        raw = localStorage.getItem(cacheKey) || raw;
      }
      const s = JSON.parse(raw || '{}');
      if (s && typeof s === 'object') {
        settings = { ...settings, ...s };
        try { updateSettingsUI(); } catch (_) {}
        try { applyAppearanceSettings(); } catch (_) {}
        try { applyBrandName(); } catch (_) {}
      }
    }
  } catch (_) { /* noop */ }
});

// --- Adaptadores de productos entre servidor y cliente ---
function mapApiProductToLocal(p) {
  try {
    let recipe = [];
    try {
      const raw = p.recipe_json !== undefined ? p.recipe_json : (p.recipe !== undefined ? p.recipe : null);
      if (Array.isArray(raw)) recipe = raw;
      else if (typeof raw === 'string' && raw.trim()) recipe = JSON.parse(raw);
    } catch (_) {
      recipe = [];
    }
    if (!Array.isArray(recipe)) recipe = [];

    return {
      id: p.id,
      // El cliente usa 'code'; el servidor usa 'sku'. Si falta, usar id.
      code: p.sku || String(p.id || ''),
      name: p.name,
      category: p.category || 'General',
      price: typeof p.price === 'number' ? p.price : parseFloat(p.price || 0) || 0,
      cost: typeof p.cost === 'number' ? p.cost : parseFloat(p.cost || 0) || 0,
      stock: typeof p.stock === 'number' ? p.stock : parseFloat(p.stock || 0) || 0,
      stockUnit: (p.stock_unit || p.stockUnit || 'unit'),
      isComponent: (p.is_component !== undefined) ? !!p.is_component : !!p.isComponent,
      variablePrice: !!(p.variable_price || p.variablePrice),
      noStockDiscount: !!(p.no_stock_discount || p.noStockDiscount),
      recipe,
      store: p.store || 'principal',
      // El backend actual no gestiona IMEI; mantener si existe en local
      imei: p.imei,
      // Heladería
      heladeriaStructure: Array.isArray(p.heladeriaStructure) ? p.heladeriaStructure : undefined,
      updated_at: p.updated_at // Do not default to new Date() to avoid overwriting local edits with "now"
    };
  } catch (_) {
    return null;
  }
}

function mapLocalProductToApi(lp) {
  let recipeJson = undefined;
  try {
    if (lp && Array.isArray(lp.recipe)) {
      recipeJson = JSON.stringify(lp.recipe);
    } else if (lp && typeof lp.recipe === 'string' && lp.recipe.trim()) {
      recipeJson = lp.recipe.trim();
    }
  } catch (_) {
    recipeJson = undefined;
  }
  return {
    sku: lp.code,
    name: lp.name,
    category: lp.category || 'General',
    price: typeof lp.price === 'number' ? lp.price : parseFloat(lp.price || 0) || 0,
    cost: typeof lp.cost === 'number' ? lp.cost : parseFloat(lp.cost || 0) || undefined,
    stock: typeof lp.stock === 'number' ? lp.stock : parseFloat(lp.stock || 0) || 0,
    stock_unit: (lp.stockUnit || 'unit'),
    is_component: lp.isComponent ? 1 : 0,
    variable_price: lp.variablePrice ? 1 : 0,
    no_stock_discount: lp.noStockDiscount ? 1 : 0,
    recipe_json: recipeJson,
    store: (lp.store && lp.store !== 'all') ? lp.store : 'all',
    updated_at: lp.updated_at
  };
}

function computeRecipeCostForProduct(product) {
  try {
    if (!settings.recipesEnabled) return Number(product && product.cost || 0) || 0;
    if (!product || product.isComponent) return Number(product && product.cost || 0) || 0;
    const recipe = Array.isArray(product.recipe) ? product.recipe : [];
    if (!recipe.length) return Number(product.cost || 0) || 0;
    let sum = 0;
    for (const it of recipe) {
      const code = String((it && (it.code || it.sku || it.productCode)) || '').trim();
      const qty = Number((it && (it.qty || it.quantity)) || 0);
      if (!code || !Number.isFinite(qty) || qty <= 0) continue;
      const comp = products.find(p => p && p.code === code);
      if (!comp) continue;
      const c = Number(comp.cost || 0);
      if (!Number.isFinite(c) || c < 0) continue;
      sum += c * qty;
    }
    return Number.isFinite(sum) ? sum : 0;
  } catch (_) {
    return Number(product && product.cost || 0) || 0;
  }
}

async function syncFetchDevoluciones() {
  if (!window.USE_API || !window.apiGet) return;
  try {
    const serverList = await window.apiGet('/devoluciones');
    if (Array.isArray(serverList)) {
      devoluciones = serverList;
      saveToLocalStorage();
    }
  } catch (e) {
    console.warn('syncFetchDevoluciones error:', e);
  }
}

async function syncFetchProductsAndReplace() {
  try {
    // Refrescar estado de API y cola offline
    if (window.refreshApiStatus) { await window.refreshApiStatus(); }
    const serverProducts = await (window.fetchProducts ? window.fetchProducts() : Promise.resolve([]));
    const mapped = Array.isArray(serverProducts) ? serverProducts.map(mapApiProductToLocal).filter(Boolean) : [];
    
    if (mapped.length) {
      let changed = false;
      const serverCodes = new Set(mapped.map(p => p.code));

      // 1. Update existing or add new
      mapped.forEach(serverProd => {
          // Match by code first, then by server id as fallback (handles old-format local products with sku but no code)
          const localIdx = products.findIndex(p =>
              (p.code && p.code === serverProd.code) ||
              (p.sku && p.sku === serverProd.code) ||
              (p.id && serverProd.id && String(p.id) === String(serverProd.id))
          );
          if (localIdx === -1) {
              products.push(serverProd);
              changed = true;
          } else {
              const localProd = products[localIdx];
              const serverTime = serverProd.updated_at ? new Date(serverProd.updated_at).getTime() : 0;
              const localTime = localProd.updated_at ? new Date(localProd.updated_at).getTime() : 0;
              
              // Check for local lock (debounce) to prevent flickering after edit
              if (localProd._localLockUntil && Date.now() < localProd._localLockUntil) {
                  return; // Skip this product update
              }
              
              // Overwrite only if server is newer or equal (to allow sync), 
              // BUT if local was just edited (localTime > serverTime), keep local.
              // Note: serverTime comes from server, localTime set by client. Clock skew possible.
              // We assume strict > for local preference.
              if (serverTime >= localTime) {
                  // Merge server data into local, but preserve local recipe if server doesn't have one
                  const merged = { ...localProd, ...serverProd };
                  if (!Array.isArray(serverProd.recipe) || serverProd.recipe.length === 0) {
                      merged.recipe = localProd.recipe || [];
                  }
                  // Check for actual changes to avoid unnecessary renders
                  if (JSON.stringify(localProd) !== JSON.stringify(merged)) {
                      products[localIdx] = merged;
                      changed = true;
                  }
              }
          }
      });

      // 2. Handle deletions (optional but good practice)
      // Only if we are sure mapped is the FULL list. 
      // For now, let's NOT delete locally based on absence to avoid losing offline creations.

      if (changed) {
        saveToLocalStorage();
        try { localStorage.setItem(getAccountStorageKey('pos_products'), JSON.stringify(products)); } catch (_) {}
        updateInventoryTable();
        checkLowStockBadge();
        updateProductsGrid();
        updateCategoryFilter();
            updateInventoryCategorySelect();
        checkLowStockBadge();
      }
    }
    return mapped;
  } catch (e) {
    // Mantener inventario local si falla
    return products;
  }
}

async function syncFetchEmployees() {
    if (!currentUser) return;
    try {
        const response = await apiGet(`/employees?store=all&_t=${Date.now()}`);
        if (Array.isArray(response)) {
            employees = response;
            if (typeof updateEmployeesPanel === 'function') updateEmployeesPanel();
            if (typeof updateEmployeesAttendancePanel === 'function') updateEmployeesAttendancePanel();
            renderStaffAttendanceTable(); // Update Ingreso Personal table
            if (typeof populateEmployeeDropdown === 'function') populateEmployeeDropdown();
        }
    } catch (e) {
        console.error('Error fetching employees:', e);
    }
}

async function syncFetchSupplierPaymentsFromServer() {
  if (!window.USE_API || !currentUser) return;
  try {
    const list = await window.apiGet('/suppliers-payments');
    if (Array.isArray(list)) {
      supplierPayments = list.map(mapSupplierPaymentFromApi);
      saveToLocalStorage();
      try { updateSuppliersPanel(); } catch (_) {}
    }
  } catch (_) {}
}

async function syncFetchPaymentRemindersFromServer() {
  if (!window.USE_API || !currentUser) return;
  try {
    const list = await window.apiGet('/payment-reminders');
    if (Array.isArray(list)) {
      paymentReminders = list.map(mapReminderFromApi);
      saveToLocalStorage();
      try { updateRemindersPanel(); } catch (_) {}
    }
  } catch (_) {}
}


async function syncSaveProduct(localProduct) {
  try {
    const payload = mapLocalProductToApi(localProduct);
    const res = await (window.saveProduct ? window.saveProduct(payload) : Promise.resolve({ ok: true }));
    // Cuando el backend responde con el producto creado, asegurar consistencia local
    if (res && res.id) {
      const updated = mapApiProductToLocal(res);
      if (updated) {
        const idx = products.findIndex(p => p.code === updated.code);
        if (idx !== -1) {
          // Preservar receta local si el servidor no la devuelve
          if (!Array.isArray(updated.recipe) || updated.recipe.length === 0) {
            updated.recipe = products[idx].recipe || [];
          }
          products[idx] = updated;
        } else {
          products.push(updated);
        }
        saveToLocalStorage();
        updateInventoryTable();
        updateProductsGrid();
      }
    }
    return res;
  } catch (e) {
    // En modo offline, saveProduct encola la operación; mantenemos UX fluida
    return { ok: true, queued: true };
  }
}

// Datos iniciales
        let users = [
            { username: 'admin', password: 'admin123', name: 'Administrador', role: 'admin', store: 'principal' },
            { username: 'local', password: 'local1234', name: 'Usuario Local', role: 'local', store: 'principal' },
            { username: 'cajero', password: 'cajero123', name: 'Cajero', role: 'cashier', store: 'principal' }
        ];

        let products = [
            { code: '1001', name: 'Laptop HP', price: 3500000, cost: 2800000, stock: 10, category: 'Electrónicos', store: 'principal' },
            { code: '1002', name: 'Mouse Logitech', price: 89900, cost: 60000, stock: 30, category: 'Accesorios', store: 'principal' },
            { code: '1003', name: 'Teclado Inalámbrico', price: 129900, cost: 90000, stock: 15, category: 'Accesorios', store: 'principal' },
            { code: '1004', name: 'Monitor 24"', price: 850000, cost: 680000, stock: 8, category: 'Electrónicos', store: 'principal' },
            { code: '1005', name: 'Impresora', price: 450000, cost: 360000, stock: 5, category: 'Oficina', store: 'principal' }
        ];

        let customers = [
            { id: '1', name: 'Cliente General', email: '', phone: '', address: '', purchases: 0, totalSpent: 0 },
            { id: '2', name: 'Juan Pérez', email: 'juan@example.com', phone: '555-1234', address: 'Calle 123', purchases: 5, totalSpent: 1250000 },
            { id: '3', name: 'María García', email: 'maria@example.com', phone: '555-5678', address: 'Avenida 456', purchases: 3, totalSpent: 750000 }
        ];

        let sales = [];
        let devoluciones = [];
        let currentCart = [];
        let stockMovements = [];
        let currentUser = null; // window.__PRELOADED_USER__ || null; // Forzar inicio limpio
        // delete window.__PRELOADED_USER__;
        window.currentUser = currentUser;

// Forzar inicio sin ventas locales si estamos usando servidor centralizado
if (window.USE_API) {
    try {
        localStorage.removeItem('sales');
        localStorage.removeItem('sale_items');
        sales = [];
    } catch (_) {}
}

if (currentUser) {
    // Auto-restore UI session
    document.addEventListener('DOMContentLoaded', () => {
        console.log('Restoring session for:', currentUser.username);
        document.getElementById('sidebar').classList.remove('hidden');
        showScreen('pos-screen');
        
        // Load data first
        loadFromLocalStorage();

        // Initialize UI components
        try { updateSettingsUI(); } catch(e) {}
        try { updateCashRegisterUI(); } catch(e) {}
        try { updateEmployeeSelect(); } catch(e) {}
        try { updateAttendanceUI(); } catch(e) {}
        try { updateDiscountsList(); } catch(e) {}
        try { updateRoleBadges(); } catch(e) {}
        try { checkAdminFeatures(); } catch(e) {}
        try { showAdminNotificationsIfAny(); } catch(e) {}
        try { applyAppearanceSettings(); } catch(e) {}
        
            // Sync
            if (window.navigator.onLine) {
                try { syncFetchProductsAndReplace(); } catch (_) {}
                try { syncFetchEmployees(); } catch (_) {}
                try { syncFetchAttendance(); } catch (_) {}
                try { syncFetchSupplierPaymentsFromServer(); } catch (_) {}
                try { syncFetchPaymentRemindersFromServer(); } catch (_) {}
            }
    });
}
        let selectedCustomer = null;
        let selectedEmployee = null;
let selectedPaymentMethod = null;
let selectedTransferApp = null;
let selectedCreditApp = null;
let selectedMixedApp = null;
        let salesChart, categoryChart, topProductsChart, profitDistributionChart, profitTrendChart, salesDistributionChart;
        
        // Nuevos datos para funcionalidades solicitadas
let cashRegister = {
    isOpen: false,
    initialCash: 0,
    currentCash: 0,
    movements: []
};

// Historial de caja por día/sesión
let cashHistory = [];
// Pagos a proveedores
let supplierPayments = [];
// Recordatorios de pagos (servicios, arriendo, etc.)
let paymentReminders = [];
        
        let expenses = [];
        let employees = [];
        let employeeLoans = [];
        let vouchers = [];
        let ingredientGroups = []; // { id, name, color }
        let timeAttendance = [];
        let productDiscounts = [];
        let manualDiscount = { amount: 0, percentage: 0, reason: '' };
        let commissions = [];
        let loyaltyProgram = {
            enabled: true,
            pointsPerPurchase: 1, // 1 punto por cada $1000
            pointValue: 100 // Cada punto vale $100
        };
        
        // Configuración del sistema
        let settings = {
            imeiEnabled: false,
            ivaEnabled: false,
            ivaPercentage: 19,
            alertsEnabled: true,
            alertThreshold: 5,
            currency: 'COP',
            exchangeRate: 4000,
            priceNegotiationEnabled: true,
            recipesEnabled: false,
            primaryColor: '#369703',
            darkMode: false,
            debugLogs: false,
            storeName: 'TecnologyMaps',
            invoiceBusinessName: '',
            invoiceNit: '',
            invoiceAddress: '',
            invoiceFooterMessage: '',
            // Modo Bar
            barModeEnabled: false,
            barTablesCount: 8,
            barSeatsPerTable: 4,
            barTablesConfig: [],
            // Modo Heladería
            heladeriaEnabled: false
        };

        // ── ESTADO MODO BAR ───────────────────────────────────────────────
        let barOpenTabs = {};    // { tableId: { tableId, tableName, items[], openedAt, waiter } }
        let currentBarTable = null; // { id, name, seats } — mesa activa en el POS
        // ─────────────────────────────────────────────────────────────────

        // Desactivar logs de depuración si debugLogs está en false
        if (!settings.debugLogs && typeof console !== 'undefined') {
            try {
                console.log = function(){};
            } catch(e) {}
        }

        // Helper: clave de almacenamiento por cuenta
        function getAccountStorageKey(base, accOverride) {
            try {
                const acc = accOverride !== undefined ? accOverride : (currentUser && currentUser.account ? String(currentUser.account) : null);
                return acc ? `${base}_${acc}` : base;
            } catch (_) {
                return base;
            }
        }

        // Formatos de moneda
        const currencyFormats = {
            COP: {
                symbol: '$',
                locale: 'es-CO',
                options: {
                    style: 'currency',
                    currency: 'COP',
                    minimumFractionDigits: 0,
                    maximumFractionDigits: 0
                }
            },
            USD: {
                symbol: 'US$',
                locale: 'en-US',
                options: {
                    style: 'currency',
                    currency: 'USD',
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2
                }
            },
            EUR: {
                symbol: '€',
                locale: 'de-DE',
                options: {
                    style: 'currency',
                    currency: 'EUR',
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2
                }
            },
            MXN: {
                symbol: '$',
                locale: 'es-MX',
                options: {
                    style: 'currency',
                    currency: 'MXN',
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2
                }
            },
            BRL: {
                symbol: 'R$',
                locale: 'pt-BR',
                options: {
                    style: 'currency',
                    currency: 'BRL',
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2
                }
            }
        };

        // Función para convertir un string de precio a número
        function parsePriceInput(priceStr) {
            // Eliminar todos los caracteres que no sean números, puntos o comas
            const cleaned = priceStr.replace(/[^0-9.,]/g, '');
            
            // Si tiene punto como separador de miles y coma como decimal
            if (cleaned.indexOf('.') > -1 && cleaned.indexOf(',') > -1) {
                // Eliminar puntos de miles y reemplazar coma decimal por punto
                return parseFloat(cleaned.replace(/\./g, '').replace(',', '.'));
            }
            // Si solo tiene comas, asumir que son decimales
            else if (cleaned.indexOf(',') > -1) {
                return parseFloat(cleaned.replace(',', '.'));
            }
            // Si solo tiene puntos, asumir que son separadores de miles
            else if (cleaned.indexOf('.') > -1) {
                return parseFloat(cleaned.replace(/\./g, ''));
            }
            // Si no tiene ni puntos ni comas, convertir directamente
            else {
                return parseFloat(cleaned);
            }
        }

        function toMoneyNumber(value) {
            if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
            if (typeof value === 'string') return parsePriceInput(value) || 0;
            return Number(value) || 0;
        }

        // Helpers de formato de hora en 12 horas
        function formatTimeHM(dt) {
            try {
                const d = typeof dt === 'string' ? new Date(dt) : dt;
                if (!d || isNaN(d)) return '--';
                const h = d.getHours();
                const m = d.getMinutes();
                const h12 = h % 12 || 12;
                const suffix = h >= 12 ? 'PM' : 'AM';
                return `${h12}:${m.toString().padStart(2, '0')} ${suffix}`;
            } catch (e) {
                return '--';
            }
        }

        function formatTimeHMS(dt) {
            try {
                const d = typeof dt === 'string' ? new Date(dt) : dt;
                if (!d || isNaN(d)) return '--';
                const h = d.getHours();
                const m = d.getMinutes();
                const s = d.getSeconds();
                const h12 = h % 12 || 12;
                const suffix = h >= 12 ? 'PM' : 'AM';
                return `${h12}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')} ${suffix}`;
            } catch (e) {
                return '--';
            }
        }

        // ===== ACTUALIZAR INFO DEBUG =====
        function updateAccountDebugInfo() {
            const el = document.getElementById('account-debug-info');
            if (el) {
                const acc = window.POS_ACCOUNT_ID || 'N/A';
                const user = currentUser ? currentUser.username : 'N/A';
                el.innerHTML = `Acc: <b>${acc}</b><br>User: ${user}<br>v1.0.2`;
            }
        }

        // Llamar en loadFromLocalStorage y login
        
        // Timestamp del último load — evita recargar si los datos son frescos
        let _lastLocalStorageLoad = 0;
        let _lastProductSyncTime = 0;

        function loadFromLocalStorage() {
            _lastLocalStorageLoad = Date.now();
            try {
                // Determinar si hay cuenta activa para aislar datos
                const hasAccount = currentUser && currentUser.account && String(currentUser.account) !== 'default';
                
                // Helper para cargar datos con aislamiento estricto
                const loadKey = (baseKey, globalDefault, emptyDefault) => {
                    const accKey = getAccountStorageKey(baseKey);
                    const accVal = localStorage.getItem(accKey);
                    if (accVal) return JSON.parse(accVal);
                    
                    // Si el usuario tiene cuenta específica, devolver vacío por defecto (aislamiento)
                    if (hasAccount) return emptyDefault !== undefined ? emptyDefault : globalDefault;
                    
                    // Fallback legacy (sin cuenta): intenta cargar clave global
                    const baseVal = localStorage.getItem(baseKey);
                    return baseVal ? JSON.parse(baseVal) : globalDefault;
                };

                // Cargar usuarios con aislamiento de cuenta (antes cargaba siempre global)
                users = loadKey('pos_users', users, []);

                products = loadKey('pos_products', products, []);
                // Normalizar: si un producto tiene 'sku' pero no 'code' (formato antiguo del servidor), migrar
                if (Array.isArray(products)) {
                    products = products.map(p => {
                        if (!p) return p;
                        if (p.code === undefined || p.code === null || p.code === '') {
                            return { ...p, code: p.sku || String(p.id || '') };
                        }
                        return p;
                    });
                }
                sales = loadKey('pos_sales', sales, []);
                try {
                    let changed = false;
                    if (!Array.isArray(sales)) sales = [];
                    sales.forEach(sale => {
                        if (!sale || typeof sale !== 'object') return;
                        const method = String(sale.paymentMethod || sale.payment_method || '').toLowerCase().trim();
                        const b = (sale.paymentBreakdown && typeof sale.paymentBreakdown === 'object') ? sale.paymentBreakdown : null;
                        if (!Array.isArray(sale.payments) || !sale.payments.length) {
                            if (b) {
                                if (b.transfer !== undefined) {
                                    sale.payments = [{ method: String(b.app || 'nequi').toLowerCase(), amount: Number(b.transfer) || 0 }];
                                    changed = true;
                                } else if (b.credit !== undefined) {
                                    sale.payments = [{ method: String(b.app || 'sistecredito').toLowerCase(), amount: Number(b.credit) || 0 }];
                                    changed = true;
                                } else if (b.cash !== undefined || b.digital !== undefined) {
                                    const arr = [];
                                    const cash = Number(b.cash) || 0;
                                    const digital = Number(b.digital) || 0;
                                    if (cash > 0) arr.push({ method: 'cash', amount: cash });
                                    if (digital > 0) arr.push({ method: String(b.app || 'nequi').toLowerCase(), amount: digital });
                                    if (arr.length) {
                                        sale.payments = arr;
                                        changed = true;
                                    }
                                }
                            }
                        }

                        if ((method === 'transferencia' || method === 'transfer') && b && b.app) {
                            sale.paymentMethod = String(b.app).toLowerCase();
                            changed = true;
                        }
                        if ((method === 'credito' || method === 'credito_unspecified') && b && b.app) {
                            sale.paymentMethod = String(b.app).toLowerCase();
                            changed = true;
                        }
                        if ((method === 'mixto' || method === 'mixed') && b && b.app) {
                            sale.paymentMethod = 'mixto';
                            changed = true;
                        }
                        if ((method === 'transferencia' || method === 'transfer') && Array.isArray(sale.payments) && sale.payments.length) {
                            const nonCash = sale.payments.find(p => p && String(p.method || '').toLowerCase() !== 'cash' && String(p.method || '').toLowerCase() !== 'efectivo');
                            if (nonCash && nonCash.method) {
                                sale.paymentMethod = String(nonCash.method).toLowerCase();
                                changed = true;
                            }
                        }
                    });
                    if (changed) saveToLocalStorage();
                } catch (_) {}
                stockMovements = loadKey('pos_movements', stockMovements, []);
                customers = []; // No cargar clientes desde localStorage; siempre desde servidor
                cashRegister = loadKey('pos_cash_register', cashRegister, { 
                    isOpen: false,
                    initialCash: 0,
                    currentCash: 0,
                    movements: []
                });

                // Asegurar estructura de cashRegister
                if (!cashRegister.movements || !Array.isArray(cashRegister.movements)) {
                    cashRegister.movements = [];
                }
                cashHistory = loadKey('pos_cash_history', cashHistory, []);
                supplierPayments = loadKey('pos_supplier_payments', supplierPayments, []);
                paymentReminders = loadKey('pos_payment_reminders', paymentReminders, []);
                expenses = loadKey('pos_expenses', expenses, []);
                employees = [];
                vouchers = loadKey('pos_vouchers', vouchers, []);
                employeeLoans = loadKey('pos_loans', employeeLoans, []);
                // timeAttendance se carga del servidor
                timeAttendance = []; 
                productDiscounts = loadKey('pos_discounts', productDiscounts, []);
                commissions = loadKey('pos_commissions', commissions, []);
                loyaltyProgram = loadKey('pos_loyalty_program', loyaltyProgram, { enabled: true, pointsPerPurchase: 1, pointValue: 100 });
                devoluciones = loadKey('pos_devoluciones', devoluciones, []);
                ingredientGroups = loadKey('pos_ingredient_groups', ingredientGroups, []);
                const savedSettings = loadKey('pos_settings', {}, {});
                
                // Fallback for branding if specific account settings are empty/default
                let fallbackColor = '#369703';
                let fallbackName = 'TecnologyMaps';
                try {
                     const globalSettings = JSON.parse(localStorage.getItem('pos_settings') || '{}');
                     if (globalSettings.primaryColor) fallbackColor = globalSettings.primaryColor;
                     if (globalSettings.storeName) fallbackName = globalSettings.storeName;
                } catch (_) {}
                
                // Cargar configuración con valores por defecto si no existen
                settings = {
                    imeiEnabled: savedSettings.imeiEnabled !== undefined ? savedSettings.imeiEnabled : false,
                    ivaEnabled: savedSettings.ivaEnabled !== undefined ? savedSettings.ivaEnabled : false,
                    ivaPercentage: savedSettings.ivaPercentage !== undefined && savedSettings.ivaPercentage !== null && savedSettings.ivaPercentage !== ''
                        ? Number(savedSettings.ivaPercentage)
                        : 19,
                    alertsEnabled: savedSettings.alertsEnabled !== undefined ? savedSettings.alertsEnabled : true,
                    alertThreshold: savedSettings.alertThreshold || 5,
                    currency: savedSettings.currency || 'COP',
                    exchangeRate: savedSettings.exchangeRate || 4000,
                    priceNegotiationEnabled: savedSettings.priceNegotiationEnabled !== undefined ? savedSettings.priceNegotiationEnabled : true,
                    recipesEnabled: savedSettings.recipesEnabled !== undefined ? !!savedSettings.recipesEnabled : false,
                    primaryColor: savedSettings.primaryColor || fallbackColor,
                    darkMode: savedSettings.darkMode !== undefined ? savedSettings.darkMode : false,
                    storeName: savedSettings.storeName || fallbackName,
                    invoiceBusinessName: savedSettings.invoiceBusinessName || '',
                    invoiceNit: savedSettings.invoiceNit || '',
                    invoiceAddress: savedSettings.invoiceAddress || '',
                    invoiceFooterMessage: savedSettings.invoiceFooterMessage || '',
                    monthlyCertificate: (savedSettings.monthlyCertificate && typeof savedSettings.monthlyCertificate === 'object') ? savedSettings.monthlyCertificate : undefined,
                    // Modo Bar
                    barModeEnabled: savedSettings.barModeEnabled !== undefined ? !!savedSettings.barModeEnabled : false,
                    barTablesCount: savedSettings.barTablesCount || 8,
                    barSeatsPerTable: savedSettings.barSeatsPerTable || 4,
                    barTablesConfig: Array.isArray(savedSettings.barTablesConfig) ? savedSettings.barTablesConfig : [],
                    // Modo Heladería
                    heladeriaEnabled: savedSettings.heladeriaEnabled !== undefined ? !!savedSettings.heladeriaEnabled : false
                };
                // Sanitizar y asegurar IVA en rango válido
                if (isNaN(settings.ivaPercentage) || settings.ivaPercentage < 0) {
                    settings.ivaPercentage = 19;
                }

                // Normalizar clientes: asegurar campos numéricos básicos
                if (Array.isArray(customers)) {
                    customers = customers.map(c => ({
                        ...c,
                        purchases: (typeof c.purchases === 'number' && !isNaN(c.purchases)) ? c.purchases : 0,
                        totalSpent: (typeof c.totalSpent === 'number' && !isNaN(c.totalSpent)) ? c.totalSpent : 0
                    }));
                }
                updateAccountDebugInfo();
            } catch (e) {
                console.error("Error al cargar datos desde localStorage:", e);
                // Si hay error, inicializar con valores por defecto
                initializeData();
            }
        }

        // Timer de debounce para saves no críticos
        let _saveLocalStorageTimer = null;

        function _doSaveToLocalStorage() {
            try {
                localStorage.setItem(getAccountStorageKey('pos_users'), JSON.stringify(users));
                localStorage.setItem(getAccountStorageKey('pos_products'), JSON.stringify(products));
                localStorage.setItem(getAccountStorageKey('pos_sales'), JSON.stringify(sales));
                localStorage.setItem(getAccountStorageKey('pos_movements'), JSON.stringify(stockMovements));
                localStorage.setItem(getAccountStorageKey('pos_cash_register'), JSON.stringify(cashRegister));
                localStorage.setItem(getAccountStorageKey('pos_cash_history'), JSON.stringify(cashHistory));
                localStorage.setItem(getAccountStorageKey('pos_supplier_payments'), JSON.stringify(supplierPayments));
                localStorage.setItem(getAccountStorageKey('pos_payment_reminders'), JSON.stringify(paymentReminders));
                localStorage.setItem(getAccountStorageKey('pos_expenses'), JSON.stringify(expenses));
                localStorage.setItem(getAccountStorageKey('pos_vouchers'), JSON.stringify(vouchers));
                localStorage.setItem(getAccountStorageKey('pos_loans'), JSON.stringify(employeeLoans));
                localStorage.setItem(getAccountStorageKey('pos_discounts'), JSON.stringify(productDiscounts));
                localStorage.setItem(getAccountStorageKey('pos_commissions'), JSON.stringify(commissions));
                localStorage.setItem(getAccountStorageKey('pos_loyalty_program'), JSON.stringify(loyaltyProgram));
                localStorage.setItem(getAccountStorageKey('pos_devoluciones'), JSON.stringify(devoluciones));
                localStorage.setItem(getAccountStorageKey('pos_ingredient_groups'), JSON.stringify(ingredientGroups));
                localStorage.setItem(getAccountStorageKey('pos_settings'), JSON.stringify(settings));
            } catch (e) {
                console.error("Error al guardar en localStorage:", e);
            }
        }

        // saveToLocalStorage: debounced 400ms — agrupa múltiples cambios en un solo write
        // Así no bloquea el hilo principal en cada tecla/carrito/update
        function saveToLocalStorage() {
            if (_saveLocalStorageTimer) clearTimeout(_saveLocalStorageTimer);
            _saveLocalStorageTimer = setTimeout(_doSaveToLocalStorage, 400);
        }

        // ====== Utilidades de Pagos a Proveedores ======
        function generateId(prefix = 'sp') {
            const ts = Date.now();
            const rand = Math.floor(Math.random() * 100000);
            return `${prefix}-${ts}-${rand}`;
        }

        function mapSupplierPaymentFromApi(row) {
            return {
                id: String(row.id),
                serverId: row.id,
                supplierName: row.supplier_name,
                totalAmount: Number(row.amount || 0),
                createdAt: row.date ? new Date(row.date).toISOString() : new Date().toISOString(),
                status: row.status || 'pending',
                installments: [],
                notes: ''
            };
        }

        function mapSupplierPaymentToApi(payment) {
            return {
                id: payment.serverId || null,
                supplierName: payment.supplierName,
                totalAmount: Number(payment.totalAmount || 0),
                status: payment.status || 'pending',
                date: payment.installments && payment.installments[0] && payment.installments[0].dueDate ? payment.installments[0].dueDate : new Date().toISOString().slice(0, 10)
            };
        }

        function mapReminderFromApi(row) {
            return {
                id: String(row.id),
                serverId: row.id,
                title: row.title,
                dueDate: row.due_date ? String(row.due_date).slice(0, 10) : '',
                amount: Number(row.amount || 0),
                createdAt: new Date().toISOString(),
                status: row.is_paid ? 'paid' : 'pending',
                paidAmount: row.is_paid ? Number(row.amount || 0) : 0,
                paidDate: row.is_paid ? new Date().toISOString() : null,
                recurringMonthly: false,
                recurringDay: null
            };
        }

        function mapReminderToApi(reminder) {
            return {
                id: reminder.serverId || null,
                title: reminder.title,
                amount: Number(reminder.amount || 0),
                dueDate: reminder.dueDate,
                status: reminder.status
            };
        }

        function parseNumber(n) {
            if (typeof n === 'number') return n;
            const s = String(n || '');
            // Usa el parser de precios que entiende puntos (miles) y comas (decimales)
            const num = parsePriceInput(s);
            return isNaN(num) ? 0 : num;
        }

        function daysUntil(dateStr) {
            try {
                const today = new Date();
                today.setHours(0,0,0,0);
                const d = new Date(dateStr);
                d.setHours(0,0,0,0);
                const diffMs = d.getTime() - today.getTime();
                return Math.round(diffMs / (1000 * 60 * 60 * 24));
            } catch(e) { return null; }
        }

        // Recurrencia mensual: calcula el mismo día del próximo mes
        function nextMonthSameDay(dateStr, preferredDay) {
            try {
                const d = new Date(dateStr + 'T00:00:00');
                const baseDay = preferredDay || d.getDate();
                const nextMonth = new Date(d.getFullYear(), d.getMonth() + 1, 1);
                const lastDay = new Date(nextMonth.getFullYear(), nextMonth.getMonth() + 1, 0).getDate();
                const day = Math.min(baseDay, lastDay);
                const yyyy = nextMonth.getFullYear();
                const mm = String(nextMonth.getMonth() + 1).padStart(2, '0');
                const dd = String(day).padStart(2, '0');
                return `${yyyy}-${mm}-${dd}`;
            } catch (e) {
                return dateStr;
            }
        }

        function nextUnpaidInstallment(payment) {
            if (!payment || !Array.isArray(payment.installments)) return null;
            return payment.installments.find(inst => !inst.paid);
        }

        function remainingBalance(payment) {
            const total = parseNumber(payment.totalAmount);
            const paid = (Array.isArray(payment.installments) ? payment.installments.reduce((s,i)=> s + parseNumber(i.paidAmount||0), 0) : 0);
            return Math.max(0, total - paid);
        }

        function recalcStatus(payment) {
            const rem = remainingBalance(payment);
            payment.status = rem <= 0 ? 'paid' : (rem < parseNumber(payment.totalAmount) ? 'partial' : 'pending');
        }

        async function addSupplierPayment() {
            const nameEl = document.getElementById('supplier-name');
            const amountEl = document.getElementById('supplier-amount');
            const dueEl = document.getElementById('supplier-due-date');
            const name = (nameEl && nameEl.value || '').trim();
            const amount = parseNumber(amountEl && amountEl.value);
            const dueDate = dueEl && dueEl.value ? dueEl.value : '';

            if (!name) { showError('Error', 'Ingrese el nombre del proveedor'); return; }
            if (!amount || amount <= 0) { showError('Error', 'Ingrese un monto válido'); return; }
            if (!dueDate) { showError('Error', 'Seleccione la fecha de pago'); return; }

            const payment = {
                id: generateId(),
                supplierName: name,
                totalAmount: amount,
                createdAt: new Date().toISOString(),
                status: 'pending',
                // Por defecto, una cuota única en la fecha indicada
                installments: [
                    { id: generateId('inst'), dueDate, amount, paidAmount: 0, paid: false }
                ],
                notes: ''
            };
            supplierPayments.unshift(payment);
            saveToLocalStorage();
            if (window.USE_API) {
                try {
                    const payload = mapSupplierPaymentToApi(payment);
                    const res = await window.apiPost('/suppliers-payments', payload);
                    if (res && res.id) {
                        payment.serverId = res.id;
                        payment.id = payment.id || String(res.id);
                        saveToLocalStorage();
                    }
                } catch (_) {}
            }
            showSuccess('Pago creado', `Proveedor: ${name}, Vence: ${dueDate}`);
            // Limpiar inputs
            if (nameEl) nameEl.value = '';
            if (amountEl) amountEl.value = '';
            if (dueEl) dueEl.value = '';
            updateSuppliersPanel();
            checkSupplierPaymentReminders();
        }

        async function paySupplier(paymentId) {
            const payment = supplierPayments.find(p => p.id === paymentId);
            if (!payment) return;
            const nextInst = nextUnpaidInstallment(payment);
            const baseRemaining = remainingBalance(payment);
            const promptMsg = nextInst ?
                `Monto a pagar (cuota próxima: ${formatCurrency(nextInst.amount)}, saldo: ${formatCurrency(baseRemaining)})` :
                `Monto a pagar (saldo: ${formatCurrency(baseRemaining)})`;
            const amtStr = prompt(promptMsg, String(baseRemaining));
            const amount = parseNumber(amtStr);
            if (!amount || amount <= 0) { showError('Error', 'Ingrese un monto válido'); return; }

            let remaining = amount;
            // Aplicar el pago en orden sobre cuotas
            for (const inst of payment.installments) {
                if (remaining <= 0) break;
                const instRemaining = Math.max(0, parseNumber(inst.amount) - parseNumber(inst.paidAmount||0));
                if (instRemaining > 0) {
                    const toPay = Math.min(instRemaining, remaining);
                    inst.paidAmount = parseNumber(inst.paidAmount||0) + toPay;
                    if (inst.paidAmount >= parseNumber(inst.amount)) inst.paid = true;
                    remaining -= toPay;
                }
            }

            recalcStatus(payment);
            saveToLocalStorage();
            if (window.USE_API && payment.serverId) {
                try {
                    const payload = mapSupplierPaymentToApi(payment);
                    await window.apiPost(`/suppliers-payments/${payment.serverId}`, payload);
                } catch (_) {}
            }
            showSuccess('Pago registrado', `${payment.supplierName}: ${formatCurrency(amount)}${remaining>0?' (excedente ignorado)':''}`);

            // Registrar gasto en caja si está abierta
            if (cashRegister && cashRegister.isOpen) {
                const movement = {
                    date: new Date().toISOString(),
                    type: 'expense',
                    income: 0,
                    expense: amount,
                    description: `Pago a proveedor: ${payment.supplierName}`,
                    user: currentUser ? currentUser.username : 'Sistema'
                };
                cashRegister.movements.push(movement);
                cashRegister.currentCash -= amount;
                saveToLocalStorage();
                updateCashRegisterUI();
            }

            updateSuppliersPanel();
        }

        async function markSupplierPaid(paymentId) {
            const payment = supplierPayments.find(p => p.id === paymentId);
            if (!payment) return;
            payment.installments.forEach(inst => { inst.paid = true; inst.paidAmount = parseNumber(inst.amount); });
            recalcStatus(payment);
            saveToLocalStorage();
            if (window.USE_API && payment.serverId) {
                try {
                    const payload = mapSupplierPaymentToApi(payment);
                    await window.apiPost(`/suppliers-payments/${payment.serverId}`, payload);
                } catch (_) {}
            }
            showInfo('Pagado', `Se marcó como pagado: ${payment.supplierName}`);
            updateSuppliersPanel();
        }

        async function deleteSupplierPayment(paymentIdRaw) {
            const paymentId = String(paymentIdRaw || '').trim();
            const idx = supplierPayments.findIndex(p => String(p.id) === paymentId);
            if (idx === -1) {
                showError('Error', 'No se encontró el pago de proveedor');
                return;
            }
            const payment = supplierPayments[idx];
            supplierPayments.splice(idx, 1);
            saveToLocalStorage();
            if (window.USE_API && payment && payment.serverId) {
                try {
                    await window.apiDelete(`/suppliers-payments/${payment.serverId}`);
                } catch (_) {}
            }
            showWarning('Eliminado', 'Pago de proveedor eliminado');
            updateSuppliersPanel();
        }

        function editSupplierInstallments(paymentId) {
            const payment = supplierPayments.find(p => p.id === paymentId);
            if (!payment) return;
            const numStr = prompt('Número de cuotas (mensuales, reparto igual):', String(payment.installments.length));
            const num = parseInt(numStr, 10);
            if (!num || num <= 0) { showError('Error', 'Número de cuotas inválido'); return; }
            const firstDue = prompt('Fecha de primera cuota (YYYY-MM-DD):', payment.installments[0]?.dueDate || '');
            if (!firstDue) { showError('Error', 'Ingrese fecha válida'); return; }
            const total = parseNumber(payment.totalAmount);
            const per = Math.round((total / num) * 100) / 100;
            const newInst = [];
            const startDate = new Date(firstDue);
            for (let i=0;i<num;i++) {
                const d = new Date(startDate);
                d.setMonth(d.getMonth() + i);
                const yyyy = d.getFullYear();
                const mm = String(d.getMonth()+1).padStart(2,'0');
                const dd = String(d.getDate()).padStart(2,'0');
                newInst.push({ id: generateId('inst'), dueDate: `${yyyy}-${mm}-${dd}`, amount: per, paidAmount: 0, paid: false });
            }
            payment.installments = newInst;
            recalcStatus(payment);
            saveToLocalStorage();
            showSuccess('Cuotas actualizadas', `${payment.supplierName}: ${num} cuotas desde ${firstDue}`);
            updateSuppliersPanel();
            checkSupplierPaymentReminders();
        }

        function checkSupplierPaymentReminders() {
            try {
                supplierPayments.forEach(p => {
                    const nextInst = nextUnpaidInstallment(p);
                    if (!nextInst) return;
                    const d = daysUntil(nextInst.dueDate);
                    if (d === 2) {
                        showWarning('Recordatorio de Proveedor', `${p.supplierName}: vence en 2 días (${nextInst.dueDate})`);
                    } else if (d === 0) {
                        showInfo('Vence hoy', `${p.supplierName}: cuota de ${formatCurrency(nextInst.amount)} vence hoy (${nextInst.dueDate})`);
                    }
                });
            } catch(e) { /* noop */ }
        }

        let supplierReminderTimer = null;
        function startSupplierPaymentReminderTimer() {
            if (supplierReminderTimer) return;
            // Chequeo cada hora para evitar spam; toasts se deduplican
            supplierReminderTimer = setInterval(() => {
                checkSupplierPaymentReminders();
            }, 60 * 60 * 1000);
        }

        function initializeData() {
            // Verificar si ya existen datos en localStorage
            const hasData = localStorage.getItem('pos_users') !== null;
            
            if (!hasData) {
                // Solo inicializar si no hay datos existentes
                saveToLocalStorage();
            }
            
            // Cargar datos existentes
            loadFromLocalStorage();
        }

        // ===== SISTEMA DE NOTIFICACIONES TOAST =====
        let toastCounter = 0;

        function showToast(type, title, message, duration = 5000) {
            const container = document.getElementById('toast-container');
            const toastId = `toast-${++toastCounter}`;
            const dedupeKey = `${type}:${String(title)}:${String(message)}`;
            // Dedupe: si hay un toast idéntico visible, eliminarlo antes de crear uno nuevo
            if (container) {
                const existing = Array.from(container.querySelectorAll('.toast')).find(t => t.dataset && t.dataset.key === dedupeKey);
                if (existing) {
                    try { existing.remove(); } catch (_) {}
                }
            }
            
            const icons = {
                success: 'fas fa-check-circle',
                error: 'fas fa-exclamation-circle',
                warning: 'fas fa-exclamation-triangle',
                info: 'fas fa-info-circle'
            };

            const toast = document.createElement('div');
            toast.className = `toast ${type}`;
            toast.id = toastId;
            toast.dataset.key = dedupeKey;
            
            toast.innerHTML = `
                <div class="toast-icon">
                    <i class="${icons[type]}"></i>
                </div>
                <div class="toast-content">
                    <div class="toast-title">${title}</div>
                    <div class="toast-message">${message}</div>
                </div>
                <button class="toast-close" onclick="closeToast('${toastId}')">
                    <i class="fas fa-times"></i>
                </button>
                <div class="toast-progress" style="width: 100%;"></div>
            `;

            container.appendChild(toast);

            // Mostrar toast con animación
            setTimeout(() => {
                toast.classList.add('show');
            }, 100);

            // Animar barra de progreso
            const progress = toast.querySelector('.toast-progress');
            progress.style.transition = `width ${duration}ms linear`;
            setTimeout(() => {
                progress.style.width = '0%';
            }, 100);

            // Auto-cerrar después del tiempo especificado
            setTimeout(() => {
                closeToast(toastId);
            }, duration);

            return toastId;
        }

        function closeToast(toastId) {
            const toast = document.getElementById(toastId);
            if (toast) {
                toast.classList.remove('show');
                setTimeout(() => {
                    toast.remove();
                }, 300);
            }
        }

        // Funciones de conveniencia para diferentes tipos de toast
        function showSuccess(title, message, duration) {
            return showToast('success', title, message, duration);
        }

        function showError(title, message, duration) {
            return showToast('error', title, message, duration);
        }

        function showWarning(title, message, duration) {
            return showToast('warning', title, message, duration);
        }

        function showInfo(title, message, duration) {
            return showToast('info', title, message, duration);
        }

        // ===== SISTEMA DE PAGINACIÓN =====
        class PaginationManager {
            constructor(containerId, data, renderFunction, itemsPerPage = 10) {
                this.containerId = containerId;
                this.data = data;
                this.renderFunction = renderFunction;
                this.itemsPerPage = itemsPerPage;
                this.currentPage = 1;
                this.filteredData = [...data];
            }

            setData(data) {
                this.data = data;
                this.filteredData = [...data];
                this.currentPage = 1;
                this.render();
            }

            setFilter(filterFunction) {
                this.filteredData = this.data.filter(filterFunction);
                this.currentPage = 1;
                this.render();
            }

            clearFilter() {
                this.filteredData = [...this.data];
                this.currentPage = 1;
                this.render();
            }

            getTotalPages() {
                return Math.ceil(this.filteredData.length / this.itemsPerPage);
            }

            getCurrentPageData() {
                const startIndex = (this.currentPage - 1) * this.itemsPerPage;
                const endIndex = startIndex + this.itemsPerPage;
                return this.filteredData.slice(startIndex, endIndex);
            }

            goToPage(page) {
                const totalPages = this.getTotalPages();
                if (page >= 1 && page <= totalPages) {
                    this.currentPage = page;
                    this.render();
                }
            }

            nextPage() {
                this.goToPage(this.currentPage + 1);
            }

            prevPage() {
                this.goToPage(this.currentPage - 1);
            }

            setItemsPerPage(items) {
                this.itemsPerPage = items;
                this.currentPage = 1;
                this.render();
            }

            render() {
                const container = document.getElementById(this.containerId);
                if (!container) return;

                // Renderizar datos de la página actual
                const pageData = this.getCurrentPageData();
                this.renderFunction(pageData);

                // Renderizar controles de paginación
                this.renderPaginationControls();
            }

            renderPaginationControls() {
                const container = document.getElementById(this.containerId);
                let paginationContainer = container.querySelector('.pagination-container');
                
                if (!paginationContainer) {
                    paginationContainer = document.createElement('div');
                    paginationContainer.className = 'pagination-container';
                    container.appendChild(paginationContainer);
                }

                const totalPages = this.getTotalPages();
                const startItem = (this.currentPage - 1) * this.itemsPerPage + 1;
                const endItem = Math.min(this.currentPage * this.itemsPerPage, this.filteredData.length);

                paginationContainer.innerHTML = `
                    <div class="pagination-info">
                        Mostrando ${startItem}-${endItem} de ${this.filteredData.length} elementos
                    </div>
                    <div class="pagination-controls">
                        <button class="pagination-btn" ${this.currentPage === 1 ? 'disabled' : ''} 
                                onclick="paginationManagers['${this.containerId}'].prevPage()">
                            <i class="fas fa-chevron-left"></i>
                        </button>
                        ${this.renderPageNumbers()}
                        <button class="pagination-btn" ${this.currentPage === totalPages ? 'disabled' : ''} 
                                onclick="paginationManagers['${this.containerId}'].nextPage()">
                            <i class="fas fa-chevron-right"></i>
                        </button>
                    </div>
                    <div class="page-size-selector">
                        <span>Elementos por página:</span>
                        <select onchange="paginationManagers['${this.containerId}'].setItemsPerPage(parseInt(this.value))">
                            <option value="10" ${this.itemsPerPage === 10 ? 'selected' : ''}>10</option>
                            <option value="25" ${this.itemsPerPage === 25 ? 'selected' : ''}>25</option>
                            <option value="50" ${this.itemsPerPage === 50 ? 'selected' : ''}>50</option>
                            <option value="100" ${this.itemsPerPage === 100 ? 'selected' : ''}>100</option>
                        </select>
                    </div>
                `;
            }

            renderPageNumbers() {
                const totalPages = this.getTotalPages();
                let pages = '';
                
                // Mostrar máximo 5 números de página
                let startPage = Math.max(1, this.currentPage - 2);
                let endPage = Math.min(totalPages, startPage + 4);
                
                if (endPage - startPage < 4) {
                    startPage = Math.max(1, endPage - 4);
                }

                for (let i = startPage; i <= endPage; i++) {
                    pages += `
                        <button class="pagination-btn ${i === this.currentPage ? 'active' : ''}" 
                                onclick="paginationManagers['${this.containerId}'].goToPage(${i})">
                            ${i}
                        </button>
                    `;
                }

                return pages;
            }
        }

        // Almacenar instancias de paginación
        const paginationManagers = {};

        // ===== SISTEMA DE BÚSQUEDA CON SUGERENCIAS =====
        class SearchSuggestions {
            constructor(inputId, suggestionsId, searchFunction, selectFunction) {
                this.input = document.getElementById(inputId);
                this.suggestionsContainer = document.getElementById(suggestionsId);
                this.searchFunction = searchFunction;
                this.selectFunction = selectFunction;
                this.currentIndex = -1;
                this.suggestions = [];
                
                this.init();
            }

            init() {
                this.input.addEventListener('input', (e) => {
                    this.handleInput(e.target.value);
                });

                this.input.addEventListener('keydown', (e) => {
                    this.handleKeydown(e);
                });

                document.addEventListener('click', (e) => {
                    if (!this.input.contains(e.target) && !this.suggestionsContainer.contains(e.target)) {
                        this.hideSuggestions();
                    }
                });
            }

            handleInput(query) {
                if (query.length < 2) {
                    this.hideSuggestions();
                    return;
                }

                this.suggestions = this.searchFunction(query);
                this.renderSuggestions();
            }

            handleKeydown(e) {
                if (!this.suggestionsContainer.classList.contains('show')) return;

                switch (e.key) {
                    case 'ArrowDown':
                        e.preventDefault();
                        this.currentIndex = Math.min(this.currentIndex + 1, this.suggestions.length - 1);
                        this.updateHighlight();
                        break;
                    case 'ArrowUp':
                        e.preventDefault();
                        this.currentIndex = Math.max(this.currentIndex - 1, -1);
                        this.updateHighlight();
                        break;
                    case 'Enter':
                        e.preventDefault();
                        if (this.currentIndex >= 0) {
                            this.selectSuggestion(this.suggestions[this.currentIndex]);
                        }
                        break;
                    case 'Escape':
                        this.hideSuggestions();
                        break;
                }
            }

            renderSuggestions() {
                if (this.suggestions.length === 0) {
                    this.hideSuggestions();
                    return;
                }

                this.suggestionsContainer.innerHTML = this.suggestions.map((suggestion, index) => `
                    <div class="suggestion-item" data-index="${index}" onclick="searchSuggestions['${this.input.id}'].selectSuggestion(${JSON.stringify(suggestion).replace(/"/g, '&quot;')})">
                        <div class="suggestion-icon">
                            <i class="${suggestion.icon || 'fas fa-search'}"></i>
                        </div>
                        <div class="suggestion-content">
                            <div class="suggestion-title">${suggestion.title}</div>
                            ${suggestion.subtitle ? `<div class="suggestion-subtitle">${suggestion.subtitle}</div>` : ''}
                        </div>
                    </div>
                `).join('');

                this.suggestionsContainer.classList.add('show');
                this.currentIndex = -1;
            }

            updateHighlight() {
                const items = this.suggestionsContainer.querySelectorAll('.suggestion-item');
                items.forEach((item, index) => {
                    item.classList.toggle('highlighted', index === this.currentIndex);
                });
            }

            selectSuggestion(suggestion) {
                this.selectFunction(suggestion);
                this.hideSuggestions();
                // Mantener foco en PC para pistola USB; en móvil táctil sí hacer blur
                const isTouch = window.matchMedia('(pointer: coarse)').matches;
                if (isTouch) {
                    this.input.blur();
                }
            }

            hideSuggestions() {
                this.suggestionsContainer.classList.remove('show');
                this.currentIndex = -1;
            }
        }

        // Almacenar instancias de búsqueda con sugerencias
        const searchSuggestions = {};

        // ===== SISTEMA DE DRAG AND DROP =====
        let draggedProduct = null;
        let dropIndicator = null;

        function initializeDragAndDrop() {
            // Crear indicador de drop
            dropIndicator = document.createElement('div');
            dropIndicator.className = 'drop-indicator';
            dropIndicator.textContent = 'Soltar aquí para agregar al carrito';
            dropIndicator.style.display = 'none';
            document.body.appendChild(dropIndicator);
        }

        function makeDraggable(element, product) {
            element.draggable = true;
            
            element.addEventListener('dragstart', (e) => {
                draggedProduct = product;
                element.classList.add('dragging');
                dropIndicator.style.display = 'block';
                
                // Configurar datos de transferencia
                e.dataTransfer.setData('text/plain', JSON.stringify(product));
                e.dataTransfer.effectAllowed = 'copy';
            });

            element.addEventListener('dragend', (e) => {
                element.classList.remove('dragging');
                dropIndicator.style.display = 'none';
                draggedProduct = null;
            });
        }

        function setupDropZone(element) {
            element.addEventListener('dragover', (e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'copy';
                element.classList.add('cart-drop-zone');
                
                // Actualizar posición del indicador
                dropIndicator.style.left = e.clientX + 'px';
                dropIndicator.style.top = e.clientY + 'px';
            });

            element.addEventListener('dragleave', (e) => {
                element.classList.remove('cart-drop-zone');
            });

            element.addEventListener('drop', (e) => {
                e.preventDefault();
                element.classList.remove('cart-drop-zone');
                
                if (draggedProduct) {
                    addToCart(draggedProduct);
                    // ⚠️ NOTIFICACIÓN ELIMINADA - La notificación se muestra en addToCart
                }
            });
        }

        // ===== SISTEMA DE ATAJOS DE TECLADO =====
        function initializeKeyboardShortcuts() {
            document.addEventListener('keydown', (e) => {
                // Solo procesar si no estamos en un input
                if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') {
                    return;
                }

                switch (e.key) {
                    case 'F2':
                        e.preventDefault();
                        resetSale();
                        showInfo('Nueva venta', 'Carrito reiniciado para nueva venta');
                        break;
                    case 'F3':
                        e.preventDefault();
                        document.getElementById('product-search').focus();
                        break;
                    case 'F5':
                        e.preventDefault();
                        showInvoicePreview();
                        break;
                    case 'F8':
                        e.preventDefault();
                        if (currentCart.length > 0) {
                            completeSale();
                        }
                        break;
                    case 'F9':
                        e.preventDefault();
                        toggleFullscreen();
                        break;
                    case 'F11':
                        e.preventDefault();
                        toggleDarkMode();
                        break;
                    case 'Escape':
                        e.preventDefault();
                        if (document.getElementById('invoice-preview-container').style.display !== 'none') {
                            document.getElementById('invoice-preview-container').style.display = 'none';
                        }
                        break;
                }

                // Atajos con Ctrl
                if (e.ctrlKey) {
                    switch (e.key) {
                        case '1':
                            e.preventDefault();
                            showScreen('pos-screen');
                            break;
                        case '2':
                            e.preventDefault();
                            showScreen('inventory-screen');
                            break;
                        case '3':
                            e.preventDefault();
                            showScreen('utilities-screen');
                            break;
                        case '4':
                            e.preventDefault();
                            showScreen('cash-control-screen');
                            break;
                        case '5':
                            e.preventDefault();
                            showScreen('reports-screen');
                            break;
                        case '6':
                            e.preventDefault();
                            showScreen('settings-screen');
                            break;
                        case 'n':
                            e.preventDefault();
                            resetSale();
                            break;
                        case 's':
                            e.preventDefault();
                            if (currentCart.length > 0) {
                                completeSale();
                            }
                            break;
                    }
                }
            });
        }

        // ===== MODO PANTALLA COMPLETA =====
        function toggleFullscreen() {
            if (!document.fullscreenElement) {
                document.documentElement.requestFullscreen().then(() => {
                    showInfo('Pantalla completa', 'Presiona F9 o Escape para salir');
                });
            } else {
                document.exitFullscreen();
            }
        }

        // ===== BÚSQUEDA MEJORADA CON SUGERENCIAS =====
        function initializeProductSearch() {
            searchSuggestions['product-search'] = new SearchSuggestions(
                'product-search',
                'product-suggestions',
                searchProductSuggestions,
                selectProductSuggestion
            );
        }

        function searchProductSuggestions(query) {
            const suggestions = [];
            const lowerQuery = query.toLowerCase();
            
            // Buscar productos que coincidan
            const matchingProducts = products.filter(product => 
                product.name.toLowerCase().includes(lowerQuery) ||
                product.code.toLowerCase().includes(lowerQuery) ||
                product.category.toLowerCase().includes(lowerQuery)
            ).slice(0, 8); // Limitar a 8 sugerencias

            matchingProducts.forEach(product => {
                suggestions.push({
                    type: 'product',
                    icon: 'fas fa-box',
                    title: product.name,
                    subtitle: `${product.code} - ${formatCurrency(product.price)} - Stock: ${product.stock}`,
                    data: product
                });
            });

            // Agregar sugerencias de categorías si hay coincidencias
            const categories = [...new Set(products.map(p => p.category))];
            const matchingCategories = categories.filter(cat => 
                cat.toLowerCase().includes(lowerQuery)
            ).slice(0, 3);

            matchingCategories.forEach(category => {
                suggestions.push({
                    type: 'category',
                    icon: 'fas fa-tags',
                    title: `Categoría: ${category}`,
                    subtitle: `Ver todos los productos de ${category}`,
                    data: { category }
                });
            });

            return suggestions;
        }

        function selectProductSuggestion(suggestion) {
            if (suggestion.type === 'product') {
                addToCart(suggestion.data);
                // ⚠️ NOTIFICACIÓN ELIMINADA - La notificación se muestra en addToCart
                document.getElementById('product-search').value = '';
            } else if (suggestion.type === 'category') {
                document.getElementById('category-filter').value = suggestion.data.category;
                filterByCategory();
                document.getElementById('product-search').value = '';
                showInfo('Filtro aplicado', `Mostrando productos de ${suggestion.data.category}`);
            }
        }

        // ===== SISTEMA DE COMISIONES =====
        function calculateCommission(sale, userId) {
            const user = users.find(u => u.username === userId);
            if (!user || !user.commissionRate) return 0;

            return sale.total * (user.commissionRate / 100);
        }

        function registerCommission(saleId, userId, amount) {
            const commission = {
                id: Date.now(),
                saleId: saleId,
                userId: userId,
                amount: amount,
                date: new Date().toISOString(),
                paid: false
            };

            commissions.push(commission);
            saveToLocalStorage();
            return commission;
        }

        // ===== SISTEMA DE FIDELIZACIÓN =====
        function addLoyaltyPoints(customerId, purchaseAmount) {
            const customer = customers.find(c => c.id === customerId);
            if (!customer) return;

            const pointsEarned = Math.floor(purchaseAmount / 1000); // 1 punto por cada $1000
            customer.loyaltyPoints = (customer.loyaltyPoints || 0) + pointsEarned;
            
            saveToLocalStorage();
            
            if (pointsEarned > 0) {
                showSuccess('Puntos ganados', `${customer.name} ganó ${pointsEarned} puntos de fidelidad`);
            }
        }

        function redeemLoyaltyPoints(customerId, points) {
            const customer = customers.find(c => c.id === customerId);
            if (!customer || (customer.loyaltyPoints || 0) < points) {
                showError('Error', 'Puntos insuficientes');
                return false;
            }

            customer.loyaltyPoints -= points;
            const discount = points * 100; // Cada punto vale $100
            
            saveToLocalStorage();
            showSuccess('Puntos canjeados', `Se aplicó un descuento de ${formatCurrency(discount)}`);
            
            return discount;
        }

        // ===== INICIALIZACIÓN DE MEJORAS =====
        function initializeEnhancements() {
            // Inicializar drag and drop
            initializeDragAndDrop();
            
            // Inicializar atajos de teclado
            initializeKeyboardShortcuts();
            
            // Inicializar búsqueda con sugerencias
            initializeProductSearch();
            
            // Configurar zona de drop en el carrito
            const cartCard = document.querySelector('.cart-card');
            if (cartCard) {
                setupDropZone(cartCard);
            }
            
            // Inicializar paginación para inventario
            if (!paginationManagers['inventory-table']) {
                paginationManagers['inventory-table'] = new PaginationManager(
                    'inventory-table',
                    products,
                    renderInventoryPage,
                    25
                );
            }
            
            // Inicializar paginación para clientes
            if (!paginationManagers['customers-table']) {
                paginationManagers['customers-table'] = new PaginationManager(
                    'customers-table',
                    customers,
                    renderCustomersPage,
                    25
                );
            }
            
            // Inicializar múltiples cajas registradoras
            initializeMultipleCashRegisters();
            
            // Agregar comisiones a usuarios si no existen
            users.forEach(user => {
                if (!user.commissionRate) {
                    user.commissionRate = user.role === 'admin' ? 0 : 2; // 2% para vendedores
                }
            });
            
            // Agregar puntos de fidelidad a clientes si no existen
            customers.forEach(customer => {
                if (!customer.loyaltyPoints) {
                    customer.loyaltyPoints = 0;
                }
            });
            
            // Inicializar scroll virtual para listas grandes
            if (products.length > 100) {
                initializeVirtualScroll('inventory-items', products, renderInventoryRow);
            }
            if (customers.length > 100) {
                initializeVirtualScroll('customers-list', customers, renderCustomerRow);
            }
            
            saveToLocalStorage();
        }

        // ===== GESTIÓN DE USUARIOS =====
        function updateUsersList() {
            const tbody = document.getElementById('users-list-body');
            if (!tbody) return;
            const rows = users.map(u => `
                <tr>
                    <td>${u.name || ''}</td>
                    <td>${u.username}</td>
                    <td>${u.role}</td>
                    <td>${u.store || ''}</td>
                    <td>${typeof u.commissionRate === 'number' ? u.commissionRate + '%' : (u.role === 'admin' ? '0%' : '2%')}</td>
                    <td>${u.status || 'activo'}</td>
                    <td>
                        <div class="action-buttons">
                            ${(u.status === 'activo' || u.status === 'active') ? `<button class="warning" onclick="disableUser('${u.username}')"><i class="fas fa-ban"></i></button>` : ''}
                            ${(u.status !== 'activo' && u.status !== 'active') ? `<button class="success" onclick="enableUser('${u.username}')"><i class="fas fa-check"></i></button>` : ''}
                            <button class="secondary" onclick="closeUser('${u.username}')"><i class="fas fa-door-closed"></i></button>
                            <button class="secondary" onclick="editUser('${u.username}')"><i class="fas fa-edit"></i></button>
                            <button class="danger" onclick="deleteUser('${u.username}')"><i class="fas fa-trash"></i></button>
                        </div>
                    </td>
                </tr>
            `).join('');
            tbody.innerHTML = rows || '<tr><td colspan="7" style="text-align:center">No hay usuarios</td></tr>';
        }

        async function fetchUsers() {
            // Permitir intento si hay API, aunque navigator diga offline (a veces falso negativo en local)
            if (!navigator.onLine && !window.USE_API) return;
            // No intentar si no hay token de sesión (evita 403 Forbidden al inicio)
            if (!window.POS_SESSION_TOKEN) return;
            
            // Restrict fetching users to admins
            if (currentUser && currentUser.role !== 'admin' && currentUser.role !== 'super_admin') return;

            try {
                console.log('Fetching users from server...');
                const fetchedUsers = await apiGet('/users');
                console.log('Fetched users:', fetchedUsers);
                if (Array.isArray(fetchedUsers)) {
                    users = fetchedUsers;
                    saveToLocalStorage();
                    updateUsersList();
                }
            } catch (err) {
                if (err.message && err.message.includes('403')) {
                    console.warn('Acceso denegado a /users (403). Ignorando.');
                    return;
                }
                console.error('Error fetching users:', err);
            }
        }
        window.fetchUsers = fetchUsers;

        async function createUser() {
            // Solo admin
            if (!(currentUser && currentUser.role === 'admin')) {
                showToast('error', 'Acceso restringido', 'Solo administradores pueden crear usuarios');
                return;
            }
            const nameEl = document.getElementById('new-user-name');
            const usernameEl = document.getElementById('new-user-username');
            const passwordEl = document.getElementById('new-user-password');
            const roleEl = document.getElementById('new-user-role');
            const storeEl = document.getElementById('new-user-store');
            const commissionEl = document.getElementById('new-user-commission');
            const accountIdEl = document.getElementById('new-user-account-id');

            const name = (nameEl?.value || '').trim();
            const username = (usernameEl?.value || '').trim();
            const password = (passwordEl?.value || '').trim();
            const role = roleEl?.value || 'cashier';
            // Normalizar tienda por defecto a 'principal' en lugar de 'store1'
            const rawStore = (storeEl?.value || '').trim();
            const store = (rawStore === '' || rawStore === 'default') ? 'principal' : rawStore;
            
            const commissionRateRaw = (commissionEl?.value || '').trim();
            const commissionRate = commissionRateRaw ? Math.max(0, Math.min(100, Number(commissionRateRaw))) : undefined;

            if (!name || !username || !password) {
                showToast('error', 'Datos incompletos', 'Llena nombre, usuario y contraseña');
                return;
            }
            if (users.find(u => u.username.toLowerCase() === username.toLowerCase())) {
                showToast('error', 'Usuario existente', 'El usuario ya está registrado');
                return;
            }

            // Incluir account_id para asegurar consistencia
            // Permitir override desde UI si existe (para Super Admin)
            const customAccountId = accountIdEl?.value?.trim();
            const accId = customAccountId || window.POS_ACCOUNT_ID;
            
            const newUser = { username, password, name, role, store, status: 'activo', account_id: accId };
            
            if (typeof commissionRate === 'number') newUser.commissionRate = commissionRate;
            // Default comisión si no se especifica
            if (!newUser.commissionRate) newUser.commissionRate = role === 'admin' ? 0 : 2;

            try {
                if (navigator.onLine) {
                    await apiPost('/users', newUser);
                    showToast('success', 'Usuario creado', `${name} (${role}) en cuenta ${accId}`);
                    
                    if (nameEl) nameEl.value = '';
                    if (usernameEl) usernameEl.value = '';
                    if (passwordEl) passwordEl.value = '';
                    if (storeEl) storeEl.value = '';
                    if (commissionEl) commissionEl.value = '';
                    if (accountIdEl) accountIdEl.value = '';
                    
                    await fetchUsers();
                } else {
                    users.push(newUser);
                    saveToLocalStorage();
                    showToast('warning', 'Modo Offline', `Usuario creado localmente en cuenta ${accId}`);
                    
                    if (nameEl) nameEl.value = '';
                    if (usernameEl) usernameEl.value = '';
                    if (passwordEl) passwordEl.value = '';
                    if (storeEl) storeEl.value = '';
                    if (commissionEl) commissionEl.value = '';
                    if (accountIdEl) accountIdEl.value = '';
                    
                    updateUsersList();
                }
            } catch (err) {
                console.error('Error creando usuario:', err);
                showToast('error', 'Error', 'No se pudo crear: ' + err.message);
            }
        }

        async function setUserStatus(username, status) {
            // Solo admin
            if (!(currentUser && currentUser.role === 'admin')) {
                showToast('error', 'Acceso restringido', 'Solo administradores pueden cambiar estado de usuarios');
                return;
            }
            
            if (String(username).toLowerCase() === 'admin' && status !== 'activo') {
                showToast('warning', 'Protegido', 'No puedes deshabilitar o cerrar el admin');
                return;
            }

            try {
                if (navigator.onLine) {
                    const u = users.find(x => x.username === username);
                    if (!u) { showToast('error', 'No encontrado', 'Usuario no existe localmente'); return; }
                    
                    const updateData = { ...u, status };
                    if (status === 'cerrado') {
                        updateData.closedAt = new Date().toISOString();
                    } else {
                        delete updateData.closedAt;
                    }
                    
                    await apiPut(`/users/by-username/${username}`, updateData);
                    
                    const msg = (status === 'activo' || status === 'active') ? 'Perfil habilitado' : status === 'deshabilitado' ? 'Perfil deshabilitado' : 'Perfil cerrado';
                    showToast('success', msg, `Usuario ${username}`);
                    await fetchUsers();
                } else {
                    const u = users.find(x => x.username === username);
                    if (!u) { showToast('error', 'No encontrado', 'Usuario no existe'); return; }
                    u.status = status;
                    if (status === 'cerrado') {
                        u.closedAt = new Date().toISOString();
                    } else {
                        delete u.closedAt;
                    }
                    saveToLocalStorage();
                    const msg = (status === 'activo' || status === 'active') ? 'Perfil habilitado' : status === 'deshabilitado' ? 'Perfil deshabilitado' : 'Perfil cerrado';
                    showToast('success', msg, `Usuario ${u.username} (Offline)`);
                    updateUsersList();
                }
            } catch (err) {
                console.error('Error actualizando estado:', err);
                showToast('error', 'Error', 'No se pudo actualizar estado: ' + err.message);
            }
        }

        function disableUser(username) { setUserStatus(username, 'deshabilitado'); }
        function enableUser(username) { setUserStatus(username, 'activo'); }
        function closeUser(username) { setUserStatus(username, 'cerrado'); }

        function normalizeUsers() {
            let changed = false;
            users.forEach(u => {
                if (!u.status) { u.status = 'activo'; changed = true; }
            });
            if (changed) saveToLocalStorage();
        }

        async function deleteUser(username) {
            // No permitir borrar al admin por defecto
            if (String(username).toLowerCase() === 'admin') {
                showToast('warning', 'Protegido', 'No puedes eliminar el usuario admin');
                return;
            }
            if (!confirm(`¿Eliminar usuario ${username}?`)) return;

            try {
                if (navigator.onLine) {
                    // Intentar obtener el account_id del usuario si está disponible localmente
                    const userObj = users.find(u => u.username === username);
                    const accId = (userObj && (userObj.account_id || userObj.account)) 
                        ? (userObj.account_id || userObj.account) 
                        : (window.POS_ACCOUNT_ID);

                    await apiDelete(`/users/by-username/${username}?account_id=${accId}`);
                    showToast('success', 'Eliminado', `Usuario ${username} eliminado`);
                    await fetchUsers();

                    // Actualizar lista de admin si existe
                    if (typeof loadAdminUsers === 'function' && document.getElementById('admin-users-list')) {
                        loadAdminUsers();
                    }
                } else {
                    const idx = users.findIndex(u => u.username === username);
                    if (idx === -1) {
                        showToast('error', 'No encontrado', 'Usuario no existe');
                        return;
                    }
                    users.splice(idx, 1);
                    saveToLocalStorage();
                    showToast('success', 'Eliminado', `Usuario ${username} eliminado (Offline)`);
                    updateUsersList();

                    // Actualizar lista de admin si existe
                    if (typeof loadAdminUsers === 'function' && document.getElementById('admin-users-list')) {
                        loadAdminUsers();
                    }
                }
            } catch (err) {
                console.error('Error eliminando usuario:', err);
                showToast('error', 'Error', 'No se pudo eliminar: ' + err.message);
            }
        }

        async function editUser(username) {
            const u = users.find(x => x.username === username);
            if (!u) { showToast('error', 'No encontrado', 'Usuario no existe'); return; }
            const newName = prompt('Nombre', u.name || '');
            if (newName === null) return;
            const newRole = prompt('Rol (admin/local/cashier)', u.role || 'cashier');
            if (newRole === null) return;
            const newStore = prompt('Tienda', u.store || 'store1');
            if (newStore === null) return;
            const newCommissionStr = prompt('% Comisión', String(typeof u.commissionRate === 'number' ? u.commissionRate : (u.role === 'admin' ? 0 : 2)));
            const newCommission = newCommissionStr ? Math.max(0, Math.min(100, Number(newCommissionStr))) : undefined;

            const updatedData = { ...u, 
                name: (newName || '').trim(),
                role: (newRole || u.role).trim(),
                store: (newStore || '').trim()
            };
            if (typeof newCommission === 'number') updatedData.commissionRate = newCommission;

            try {
                if (navigator.onLine) {
                    await apiPut(`/users/by-username/${username}`, updatedData);
                    showToast('success', 'Actualizado', `Usuario ${username} actualizado`);
                    await fetchUsers();
                } else {
                    u.name = updatedData.name;
                    u.role = updatedData.role;
                    u.store = updatedData.store;
                    if (updatedData.commissionRate !== undefined) u.commissionRate = updatedData.commissionRate;
                    
                    saveToLocalStorage();
                    showToast('success', 'Actualizado', `Usuario ${u.username} actualizado (Offline)`);
                    updateUsersList();
                }
            } catch (err) {
                console.error('Error editando usuario:', err);
                showToast('error', 'Error', 'No se pudo editar: ' + err.message);
            }
        }

        // Funciones de renderizado para scroll virtual
        function renderInventoryRow(product, index) {
            const productKey = product.code || String(product.id || '');
            const row = document.createElement('tr');
            // Mostrar grupo de ingrediente si aplica (heladería)
            let categoryDisplay = product.category || '';
            if (product.ingredientGroupId) {
                const grp = ingredientGroups.find(g => g.id === product.ingredientGroupId);
                if (grp) {
                    categoryDisplay = `<span style="display:inline-flex;align-items:center;gap:5px;">
                        <span style="width:9px;height:9px;border-radius:50%;background:${grp.color};flex-shrink:0;"></span>
                        ${grp.name}
                    </span>`;
                }
            }
            row.innerHTML = `
                <td>${product.code || ''}</td>
                <td>${product.name}</td>
                <td>${categoryDisplay}</td>
                <td>${formatCurrency(product.price)}</td>
            <td class="${product.variablePrice ? '' : (product.stock <= settings.alertThreshold ? 'low-stock' : '')}">${product.variablePrice ? '∞' : product.stock}</td>
                <td>
                    <div class="action-buttons">
                        <button class="secondary" onclick="editProduct('${productKey}')">
                            <i class="fas fa-edit"></i>
                        </button>
                        <button class="danger" onclick="deleteProduct('${productKey}')">
                            <i class="fas fa-trash"></i>
                        </button>
                    </div>
                </td>
            `;
            return row;
        }

        function renderCustomerRow(customer, index) {
            const row = document.createElement('tr');
            row.innerHTML = `
                <td>
                    ${customer.name}
                    ${customer.loyaltyPoints > 0 ? `<span class="loyalty-badge">${customer.loyaltyPoints} pts</span>` : ''}
                </td>
                <td>${customer.phone}</td>
                <td>${customer.email}</td>
                <td>${customer.purchases || 0}</td>
                <td>
                    <button class="secondary" onclick="editCustomer('${customer.id}')">
                        <i class="fas fa-edit"></i>
                    </button>
                    <button class="danger" onclick="deleteCustomer('${customer.id}')">
                        <i class="fas fa-trash"></i>
                    </button>
                </td>
            `;
            return row;
        }

        let lastSearchTermProcessed = '';
        let lastSearchTermProcessedAt = 0;
        let productSearchDebounceTimer = null;

        // Función para manejar búsqueda de productos
        function handleProductSearch(searchTerm) {
            const raw = String(searchTerm || '');
            const term = raw.trim().toLowerCase();
            const now = Date.now();
            if (raw === lastSearchTermProcessed && (now - lastSearchTermProcessedAt) < 150) return;
            lastSearchTermProcessed = raw;
            lastSearchTermProcessedAt = now;

            if (productSearchDebounceTimer) clearTimeout(productSearchDebounceTimer);
            productSearchDebounceTimer = setTimeout(() => {
                if (!term) {
                    updateProductsGrid();
                    return;
                }

                let productsToFilter = products;
                if (currentUser && currentUser.role !== 'admin') {
                    const store = currentUser.store;
                    productsToFilter = products.filter(p => (p.store === store) || (p.store === 'all') || !p.store);
                }

                const filtered = productsToFilter.filter(p => {
                    if (p.isComponent) return false;
                    const name = (p.name || '').toLowerCase();
                    const code = (p.code || '').toLowerCase();
                    return name.includes(term) || code.includes(term);
                });

                updateProductsGrid(filtered);
            }, 120);
        }

        function handleSearchKeydown(event) {
            try {
                const e = event || window.event;
                if (!e) return;
                if (e.key !== 'Enter') return;
                const input = document.getElementById('product-search');
                const term = String((input && input.value) || '').trim().toLowerCase();
                if (!term) return;
                try { e.preventDefault(); } catch (_) {}

                let productsToFilter = products;
                if (currentUser && currentUser.role !== 'admin') {
                    const store = currentUser.store;
                    productsToFilter = products.filter(p => (p.store === store) || (p.store === 'all') || !p.store);
                }

                const exact = productsToFilter.find(p => {
                    if (p.isComponent) return false;
                    return String(p.code || '').toLowerCase() === term;
                });
                if (exact) {
                    addProductToCart(exact.code);
                    if (input) input.value = '';
                    updateProductsGrid();
                    return;
                }
            } catch (_) {}
        }

        // Función para agregar productos al carrito
        function addToCart(product) {
            if (!product) return;

            // Heladería: si el producto tiene estructura, procesar
            if (settings.heladeriaEnabled && Array.isArray(product.heladeriaStructure) && product.heladeriaStructure.length > 0) {
                const struct = _normalizeStructure(product.heladeriaStructure);
                const hasCategories = struct.some(s => s.type === 'category');
                if (hasCategories) {
                    openHeladeriaArmadoModal(product);
                    return;
                }
                // Solo fijos: agregar automáticamente con customIngredients
                const customIngredients = struct
                    .filter(s => s.type === 'fixed')
                    .map(s => ({ code: s.code, name: s.name, qty: s.qty }));
                const existing = currentCart.find(i => i.code === product.code);
                if (existing) {
                    existing.quantity += 1;
                } else {
                    currentCart.push({ ...product, quantity: 1, customIngredients });
                }
                updateCartTable();
                updateProductsGrid();
                showToast(`${product.name} agregado`, 'success');
                return;
            }

            // Si el producto tiene precio variable, pedir el valor antes de agregar
            if (product.variablePrice) {
                showVariablePricePopup(product);
                return;
            }

            // Verificar si el producto ya está en el carrito
            const existingItem = currentCart.find(item => item.code === product.code);
            
            if (existingItem) {
                // Si ya existe, incrementar cantidad
            existingItem.quantity += 1;
            } else {
                // Si no existe, agregarlo al carrito
                currentCart.push({
                    ...product,
              quantity: 1
                });
            }
            
            // Actualizar la interfaz del carrito
            updateCartDisplay();
            
            // Mostrar notificación de éxito
            showSuccess('Producto agregado', `${product.name} agregado al carrito`, 2000);
            
            // Deslizar al botón "Finalizar Venta" (siempre al fondo de la pantalla)
            setTimeout(() => {
                try {
                    const target = document.querySelector('.cart-actions') ||
                                   document.querySelector('.payment-methods');
                    if (target) target.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                } catch (_) {}
            }, 200);
        }

        function showVariablePricePopup(product) {
            const existing = document.getElementById('variable-price-overlay');
            if (existing) existing.remove();

            const overlay = document.createElement('div');
            overlay.id = 'variable-price-overlay';
            overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.5);display:flex;align-items:center;justify-content:center;z-index:9999;';
            overlay.innerHTML = `
                <div style="background:var(--card-bg,#fff);border-radius:12px;padding:24px;width:300px;box-shadow:0 8px 32px rgba(0,0,0,0.25);">
                    <div style="font-weight:600;font-size:1.1em;margin-bottom:6px;"><i class="fas fa-tag"></i> ${product.name}</div>
                    <div style="color:var(--text-muted,#888);font-size:0.9em;margin-bottom:16px;">Ingresa el valor</div>
                    <input type="text" id="variable-price-input" placeholder="Ej: 5000" inputmode="numeric"
                        style="width:100%;padding:10px;border:2px solid var(--border-color,#ddd);border-radius:8px;font-size:1.2em;text-align:center;box-sizing:border-box;outline:none;">
                    <div style="display:flex;gap:8px;margin-top:16px;">
                        <button id="vp-cancel-btn" style="flex:1;padding:10px;border:1px solid var(--border-color,#ddd);border-radius:8px;background:transparent;cursor:pointer;font-size:0.95em;">Cancelar</button>
                        <button id="vp-confirm-btn" style="flex:1;padding:10px;border:none;border-radius:8px;background:#28a745;color:#fff;font-weight:600;cursor:pointer;font-size:0.95em;">Agregar</button>
                    </div>
                </div>`;
            document.body.appendChild(overlay);

            const input = overlay.querySelector('#variable-price-input');
            input.focus();

            // Auto-formato con puntos de miles mientras escribe
            input.addEventListener('input', () => {
                const digits = input.value.replace(/\D/g, '');
                if (!digits) { input.value = ''; return; }
                input.value = Number(digits).toLocaleString('es-CO');
            });

            const confirm = () => {
                const val = parsePriceInput(input.value);
                if (isNaN(val) || val <= 0) {
                    input.style.borderColor = 'red';
                    input.focus();
                    return;
                }
                overlay.remove();
                // Para precio variable, cada precio diferente es un ítem separado en el carrito
                const existingItem = currentCart.find(item => item.code === product.code && item.price === val);
                if (existingItem) {
                    existingItem.quantity += 1;
                } else {
                    currentCart.push({ ...product, price: val, quantity: 1 });
                }
                updateCartDisplay();
                showSuccess('Producto agregado', `${product.name} - ${formatCurrency(val)} agregado al carrito`, 2000);
                setTimeout(() => {
                    try {
                        const target = document.querySelector('.cart-actions') || document.querySelector('.payment-methods');
                        if (target) target.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                    } catch (_) {}
                }, 200);
            };

            overlay.querySelector('#vp-confirm-btn').onclick = confirm;
            overlay.querySelector('#vp-cancel-btn').onclick = () => overlay.remove();
            input.addEventListener('keydown', e => {
                if (e.key === 'Enter') confirm();
                if (e.key === 'Escape') overlay.remove();
            });
            overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
        }

        // Función para actualizar la visualización del carrito
        function updateCartDisplay() {
            const cartItems = document.getElementById('cart-items');
            const cartCount = document.getElementById('cart-count');
            const cartSubtotal = document.getElementById('cart-subtotal');
            const cartTotal = document.getElementById('cart-total');
            
            if (!cartItems) return;
            
            // Actualizar contador de items
            if (cartCount) {
                cartCount.textContent = currentCart.reduce((sum, item) => sum + item.quantity, 0);
            }
            
            // Renderizar items del carrito
            cartItems.innerHTML = currentCart.map(item => `
                <tr>
                    <td>${item.name}</td>
                    <td>${formatCurrency(toMoneyNumber(item.price))}</td>
                    <td>
                        <button onclick="updateCartQuantity('${item.code}', -1)">-</button>
                        <span>${item.quantity}</span>
                        <button onclick="updateCartQuantity('${item.code}', 1)">+</button>
                    </td>
                    <td>${formatCurrency(toMoneyNumber(item.price) * Number(item.quantity || 0))}</td>
                    <td>
                        <button class="danger" onclick="removeFromCart('${item.code}')">
                            <i class="fas fa-trash"></i>
                        </button>
                    </td>
                </tr>
            `).join('');
            
            // Calcular totales
            const subtotal = currentCart.reduce((sum, item) => sum + (toMoneyNumber(item.price) * Number(item.quantity || 0)), 0);
            
            if (cartSubtotal) {
                cartSubtotal.textContent = formatCurrency(subtotal);
            }
            
            if (cartTotal) {
                cartTotal.textContent = formatCurrency(subtotal);
            }
        }

        // Función para actualizar cantidad de items en el carrito
        function updateCartQuantity(productCode, change) {
            const item = currentCart.find(item => item.code === productCode);
            if (!item) return;
          item.quantity += change;
            
            if (item.quantity <= 0) {
                removeFromCart(productCode);
            } else {
                updateCartDisplay();
            }
        }

        // Función para remover items del carrito
        function removeFromCart(productCode) {
            currentCart = currentCart.filter(item => item.code !== productCode);
            updateCartDisplay();
            showSuccess('Producto removido', 'Producto eliminado del carrito', 2000);
        }

        // Funciones de renderizado para paginación
        function renderInventoryPage(pageData) {
            const tbody = document.getElementById('inventory-items');
            if (!tbody) return;

            tbody.innerHTML = pageData.map(product => {
                const productKey = product.code || String(product.id || '');
                return `
                <tr>
                    <td>${product.code || ''}</td>
                    <td>${product.name}</td>
                    <td>${product.category}</td>
                    <td>${formatCurrency(product.price)}</td>
              <td class="${product.variablePrice ? '' : (product.stock <= settings.alertThreshold ? 'low-stock' : '')}">${product.variablePrice ? '∞' : product.stock}</td>
                    <td>
                        <div class="action-buttons">
                            <button class="secondary" onclick="editProduct('${productKey}')">
                                <i class="fas fa-edit"></i>
                            </button>
                            <button class="danger" onclick="deleteProduct('${productKey}')">
                                <i class="fas fa-trash"></i>
                            </button>
                        </div>
                    </td>
                </tr>`;
            }).join('');
        }

        function renderCustomersPage(pageData) {
            const tbody = document.getElementById('customers-list');
            if (!tbody) return;
            
            tbody.innerHTML = pageData.map(customer => `
                <tr>
                    <td>
                        ${customer.name}
                        ${customer.loyaltyPoints > 0 ? `<span class="loyalty-badge">${customer.loyaltyPoints} pts</span>` : ''}
                    </td>
                    <td>${customer.phone}</td>
                    <td>${customer.email}</td>
                    <td>${customer.purchases || 0}</td>
                    <td>
                        <button class="secondary" onclick="editCustomer('${customer.id}')">
                            <i class="fas fa-edit"></i>
                        </button>
                        <button class="danger" onclick="deleteCustomer('${customer.id}')">
                            <i class="fas fa-trash"></i>
                        </button>
                    </td>
                </tr>
            `).join('');
        }

        // ===== SCROLL VIRTUAL =====
        class VirtualScroll {
            constructor(container, items, renderItem, itemHeight = 50) {
                this.container = container;
                this.items = items;
                this.renderItem = renderItem;
                this.itemHeight = itemHeight;
                this.visibleItems = Math.ceil(container.clientHeight / itemHeight) + 5;
                this.scrollTop = 0;
                this.startIndex = 0;
                this.endIndex = this.visibleItems;
                
                this.setupContainer();
                this.bindEvents();
                this.render();
            }
            
            setupContainer() {
                this.container.style.overflow = 'auto';
                this.container.style.position = 'relative';
                
                // Crear contenedor virtual
                this.virtualContainer = document.createElement('div');
                this.virtualContainer.style.height = `${this.items.length * this.itemHeight}px`;
                this.virtualContainer.style.position = 'relative';
                
                // Crear contenedor visible
                this.visibleContainer = document.createElement('div');
                this.visibleContainer.style.position = 'absolute';
                this.visibleContainer.style.top = '0';
                this.visibleContainer.style.width = '100%';
                
                this.virtualContainer.appendChild(this.visibleContainer);
                this.container.appendChild(this.virtualContainer);
            }
            
            bindEvents() {
                let _scrollRaf = null;
                this.container.addEventListener('scroll', () => {
                    if (_scrollRaf) return;
                    _scrollRaf = requestAnimationFrame(() => {
                        this.scrollTop = this.container.scrollTop;
                        this.updateVisibleRange();
                        this.render();
                        _scrollRaf = null;
                    });
                }, { passive: true });
            }
            
            updateVisibleRange() {
                this.startIndex = Math.floor(this.scrollTop / this.itemHeight);
                this.endIndex = Math.min(
                    this.startIndex + this.visibleItems,
                    this.items.length
                );
            }
            
            render() {
                const visibleItems = this.items.slice(this.startIndex, this.endIndex);
                
                this.visibleContainer.innerHTML = '';
                this.visibleContainer.style.transform = `translateY(${this.startIndex * this.itemHeight}px)`;
                
                visibleItems.forEach((item, index) => {
                    const element = this.renderItem(item, this.startIndex + index);
                    element.style.height = `${this.itemHeight}px`;
                    this.visibleContainer.appendChild(element);
                });
            }
            
            updateItems(newItems) {
                this.items = newItems;
                this.virtualContainer.style.height = `${this.items.length * this.itemHeight}px`;
                this.updateVisibleRange();
                this.render();
            }
        }

        // Instancias de scroll virtual
        let virtualScrollInstances = {};

        function initializeVirtualScroll(containerId, items, renderFunction, itemHeight = 50) {
            const container = document.getElementById(containerId);
            if (container && items.length > 100) { // Solo usar scroll virtual para listas grandes
                virtualScrollInstances[containerId] = new VirtualScroll(
                    container,
                    items,
                    renderFunction,
                    itemHeight
                );
            }
        }

        // ===== SISTEMA DE MÚLTIPLES CAJAS =====
        let cashRegisters = [
            {
                id: 'caja-1',
                name: 'Caja Principal',
                isActive: true,
                currentUser: null,
                openingBalance: 0,
                currentBalance: 0,
                transactions: [],
                openedAt: null,
                closedAt: null
            }
        ];

        function initializeMultipleCashRegisters() {
            // Agregar cajas adicionales si no existen
            if (cashRegisters.length === 1) {
                cashRegisters.push(
                    {
                        id: 'caja-2',
                        name: 'Caja Secundaria',
                        isActive: false,
                        currentUser: null,
                        openingBalance: 0,
                        currentBalance: 0,
                        transactions: [],
                        openedAt: null,
                        closedAt: null
                    },
                    {
                        id: 'caja-3',
                        name: 'Caja Express',
                        isActive: false,
                        currentUser: null,
                        openingBalance: 0,
                        currentBalance: 0,
                        transactions: [],
                        openedAt: null,
                        closedAt: null
                    }
                );
            }
            updateCashRegisterSelector();
        }

        function updateCashRegisterSelector() {
            const selector = document.getElementById('cash-register-selector');
            if (selector) {
                selector.innerHTML = cashRegisters.map(register => `
                    <option value="${register.id}" ${register.isActive ? 'selected' : ''}>
                        ${register.name} ${register.currentUser ? `(${register.currentUser})` : '(Cerrada)'}
                    </option>
                `).join('');
            }
        }

        function switchCashRegister(registerId) {
            const register = cashRegisters.find(r => r.id === registerId);
            if (register && !register.currentUser) {
                // Cerrar caja actual
                const currentRegister = cashRegisters.find(r => r.isActive);
                if (currentRegister) {
                    currentRegister.isActive = false;
                    currentRegister.closedAt = new Date().toISOString();
                }
                
                // Abrir nueva caja
                register.isActive = true;
                register.currentUser = currentUser.username;
                register.openedAt = new Date().toISOString();
                
                updateCashRegisterSelector();
                showSuccess('Caja cambiada', `Ahora operando en ${register.name}`);
            } else if (register && register.currentUser && register.currentUser !== currentUser.username) {
                showError('Caja ocupada', `${register.name} está siendo usada por ${register.currentUser}`);
            }
        }

        // ===== COMPARATIVAS PERÍODO VS PERÍODO =====
        function generatePeriodComparison(startDate1, endDate1, startDate2, endDate2) {
            const period1Sales = sales.filter(sale => {
                const saleDate = new Date(sale.date);
                return saleDate >= new Date(startDate1) && saleDate <= new Date(endDate1);
            });
            
            const period2Sales = sales.filter(sale => {
                const saleDate = new Date(sale.date);
                return saleDate >= new Date(startDate2) && saleDate <= new Date(endDate2);
            });
            
            const comparison = {
                period1: {
                    sales: period1Sales.length,
                    revenue: period1Sales.reduce((sum, sale) => sum + sale.total, 0),
                    avgTicket: period1Sales.length > 0 ? period1Sales.reduce((sum, sale) => sum + sale.total, 0) / period1Sales.length : 0,
                    topProducts: getTopProductsForPeriod(period1Sales)
                },
                period2: {
                    sales: period2Sales.length,
                    revenue: period2Sales.reduce((sum, sale) => sum + sale.total, 0),
                    avgTicket: period2Sales.length > 0 ? period2Sales.reduce((sum, sale) => sum + sale.total, 0) / period2Sales.length : 0,
                    topProducts: getTopProductsForPeriod(period2Sales)
                }
            };
            
            // Calcular variaciones porcentuales
            comparison.variations = {
                sales: calculatePercentageChange(comparison.period2.sales, comparison.period1.sales),
                revenue: calculatePercentageChange(comparison.period2.revenue, comparison.period1.revenue),
                avgTicket: calculatePercentageChange(comparison.period2.avgTicket, comparison.period1.avgTicket)
            };
            
            return comparison;
        }

        function getTopProductsForPeriod(salesData) {
            const productCount = {};
            salesData.forEach(sale => {
                sale.items.forEach(item => {
                    if (productCount[item.code]) {
                        productCount[item.code].quantity += item.quantity;
                        productCount[item.code].revenue += item.price * item.quantity;
                    } else {
                        productCount[item.code] = {
                            name: item.name,
                            quantity: item.quantity,
                            revenue: item.price * item.quantity
                        };
                    }
                });
            });
            
            return Object.entries(productCount)
                .sort(([,a], [,b]) => b.quantity - a.quantity)
                .slice(0, 5);
        }

        function calculatePercentageChange(current, previous) {
            if (previous === 0) return current > 0 ? 100 : 0;
            return ((current - previous) / previous * 100).toFixed(1);
        }

        function displayPeriodComparison(comparison) {
            const container = document.getElementById('period-comparison-results');
            if (!container) return;
            
            container.innerHTML = `
                <div class="comparison-grid">
                    <div class="comparison-card">
                        <h3>Período 1</h3>
                        <div class="metric">
                            <span class="label">Ventas:</span>
                            <span class="value">${comparison.period1.sales}</span>
                        </div>
                        <div class="metric">
                            <span class="label">Ingresos:</span>
                            <span class="value">${formatCurrency(comparison.period1.revenue)}</span>
                        </div>
                        <div class="metric">
                            <span class="label">Ticket Promedio:</span>
                            <span class="value">${formatCurrency(comparison.period1.avgTicket)}</span>
                        </div>
                    </div>
                    
                    <div class="comparison-card">
                        <h3>Período 2</h3>
                        <div class="metric">
                            <span class="label">Ventas:</span>
                            <span class="value">${comparison.period2.sales}</span>
                            <span class="change ${comparison.variations.sales >= 0 ? 'positive' : 'negative'}">
                                ${comparison.variations.sales >= 0 ? '+' : ''}${comparison.variations.sales}%
                            </span>
                        </div>
                        <div class="metric">
                            <span class="label">Ingresos:</span>
                            <span class="value">${formatCurrency(comparison.period2.revenue)}</span>
                            <span class="change ${comparison.variations.revenue >= 0 ? 'positive' : 'negative'}">
                                ${comparison.variations.revenue >= 0 ? '+' : ''}${comparison.variations.revenue}%
                            </span>
                        </div>
                        <div class="metric">
                            <span class="label">Ticket Promedio:</span>
                            <span class="value">${formatCurrency(comparison.period2.avgTicket)}</span>
                            <span class="change ${comparison.variations.avgTicket >= 0 ? 'positive' : 'negative'}">
                                ${comparison.variations.avgTicket >= 0 ? '+' : ''}${comparison.variations.avgTicket}%
                            </span>
                        </div>
                    </div>
                </div>
            `;
        }


        // ===== ESCÁNER DE CÓDIGO DE BARRAS CON HTML5-QRCODE =====
        let html5QrCode = null;
        let scannerTargetField = null;
        let isScanning = false;
        let scanProcessLock = false;
        // Evitar procesar el mismo código más de una vez en una ventana corta
        let lastProcessed = { code: null, at: 0 };
        let scanHistory = [];
        let audioContext = null;
        let lastScannedCode = null;
        let lastScanTime = 0;
        // Cooldown para evitar spam de avisos de "no encontrado"
        let lastNotFound = { code: null, at: 0 };
        // Último agregado al carrito para evitar duplicados por ráfagas
        let lastCartAdd = { code: null, at: 0 };
        let debounceConfig = {
            tiempoMinimo: 1000, // 1 segundo mínimo entre lecturas del mismo código
            codigosRecientes: new Map(),
            maxCacheSize: 15,
            tiempoCache: 5000, // 5 segundos de cache
            // Configuración adaptativa según dispositivo
            adaptativo: true,
            tiempoMinimoGamaBaja: 800, // Menos tiempo para gama baja
            tiempoMinimoGamaAlta: 1200 // Más tiempo para gama alta
        };
        // Configuración de confirmación por frecuencia - OPTIMIZADA PARA VELOCIDAD
        let confirmationConfig = {
            enabled: false,
            windowMs: 600,
            minRepeats: 1,
            maxBuffer: 10,       // tamaño máximo del buffer reducido
            countWindow: 5,       // considerar las últimas 5 lecturas
            strictMode: false,   // modo normal para mayor velocidad
            consecutiveRequired: 1, // requiere solo 1 aparición consecutiva
            fastMode: true       // modo rápido activado
        };
        let detectionBuffer = [];
        let scanMode = 'amplio'; // 'cercano' o 'amplio'
        let torchEnabled = false;
        let torchSupported = false;
        let currentVideoTrack = null;
        
        // Sistema de detección adaptativa
        let adaptiveDetection = {
            enabled: true,
            lastCodeSize: 'medium', // 'small', 'medium', 'large'
            detectionHistory: [],
            currentSensitivity: 0.5,
            autoAdjustQRBox: true
        };
        
        // Sistema de detección de capacidades del dispositivo
        let deviceCapabilities = null;
        let adaptiveConfig = null;
        let performanceMonitor = {
            fpsActual: 0,
            fpsObjetivo: 30,
            nivelRendimiento: 'normal', // 'bajo', 'normal', 'alto'
            ajustesAplicados: 0,
            ultimaLecturaExitosa: 0,
            erroresConsecutivos: 0,
            ultimoAjuste: 0
        };
        
        let performanceInterval = null;
        
        // Perfiles de dispositivos ultra optimizados - VERSIÓN MEJORADA
        const deviceProfiles = {
            gama_baja: {
                fps: 15, // Aumentado ligeramente para mejor fluidez
                resolucion: { width: 640, height: 480 },
                qrbox: { 
                    cercano: { width: 0.35, height: 0.35 }, // Más pequeño para códigos cercanos
                    amplio: { width: 0.55, height: 0.55 },  // Más pequeño para mejor rendimiento
                    adaptativo: { min: 0.3, max: 0.7 }     // Rango adaptativo
                },
                autofocus: true,
                zoom: 1.0,
                efectos: false,
                // Optimizaciones específicas para Android gama baja
                androidOptimizations: {
                    frameSkip: 1, // Procesar más frames para mejor detección
                    lowLatency: true,
                    simpleDetection: false, // Mejor detección
                    bufferSize: 2,
                    videoBitsPerSecond: 500000, // Calidad reducida para fluidez
                    latencyReduction: true
                }
            },
            gama_media: {
                fps: 30,
                resolucion: { width: 1280, height: 720 },
                qrbox: { 
                    cercano: { width: 0.4, height: 0.4 }, 
                    amplio: { width: 0.65, height: 0.65 },
                    adaptativo: { min: 0.25, max: 0.8 }
                },
                autofocus: true,
                zoom: 1.5,
                efectos: true,
                // Optimizaciones para gama media
                mediumOptimizations: {
                    multiScaleDetection: true,
                    adaptiveSensitivity: true,
                    smartFocus: true
                }
            },
            gama_alta: {
                fps: 60,
                resolucion: { width: 1920, height: 1080 },
                qrbox: { 
                    cercano: { width: 0.25, height: 0.25 }, // Muy pequeño para códigos pequeños
                    amplio: { width: 0.55, height: 0.55 },
                    adaptativo: { min: 0.2, max: 0.9 }     // Rango amplio para adaptación
                },
                autofocus: true,
                zoom: 2.0, // Zoom por defecto más conservador para iPhone
                efectos: true,
                // Optimizaciones específicas para iPhone gama alta
                iosOptimizations: {
                    smallCodeDetection: true,
                    multiScaleDetection: true,
                    enhancedFocus: true,
                    highResolutionScan: true,
                    continuousZoom: true,
                    ultraPrecision: true
                }
            }
        };

        // Función para detectar capacidades del dispositivo
        async function detectDeviceCapabilities() {
            try {
                const userAgent = navigator.userAgent.toLowerCase();
                const isIOS = /iphone|ipad|ipod/.test(userAgent);
                const isAndroid = /android/.test(userAgent);
                const isMobile = /mobile/.test(userAgent);
                
                // Detectar capacidades de hardware
                const memoria = navigator.deviceMemory || 4;
                const nucleos = navigator.hardwareConcurrency || 4;
                const conexion = navigator.connection?.effectiveType || '4g';
                
                // Detectar capacidades de cámara
                const devices = await navigator.mediaDevices.enumerateDevices();
                const cameras = devices.filter(device => device.kind === 'videoinput');
                
                // Detectar resolución de pantalla
                const screenWidth = screen.width;
                const screenHeight = screen.height;
                const pixelRatio = window.devicePixelRatio || 1;
                
                // Calcular puntuación del dispositivo ultra precisa
                let puntuacion = 0;
                puntuacion += memoria * 15; // Más peso a la memoria
                puntuacion += nucleos * 8;  // Más peso a los núcleos
                puntuacion += cameras.length * 12; // Más peso a las cámaras
                
                // Puntuación por densidad de pantalla
                const screenDensity = (screenWidth * screenHeight * pixelRatio) / 1000000;
                puntuacion += Math.min(screenDensity * 2, 30);
                
                // Puntuación por conexión
                if (conexion === '5g') puntuacion += 25;
                else if (conexion === '4g') puntuacion += 15;
                else if (conexion === '3g') puntuacion += 5;
                
                // Puntuación por plataforma
                if (isIOS) puntuacion += 20; // iOS generalmente más optimizado
                else if (isAndroid) puntuacion += 10; // Android variable
                else puntuacion += 30; // Escritorio más potente
                
                // Puntuación por características del navegador
                const hasWebGL = !!document.createElement('canvas').getContext('webgl');
                const hasWebGL2 = !!document.createElement('canvas').getContext('webgl2');
                if (hasWebGL2) puntuacion += 15;
                else if (hasWebGL) puntuacion += 8;
                
                // Determinar perfil del dispositivo
                let perfil;
                if (puntuacion >= 100) perfil = 'gama_alta';
                else if (puntuacion >= 60) perfil = 'gama_media';
                else perfil = 'gama_baja';
                
                deviceCapabilities = {
                    perfil,
                    puntuacion,
                    isIOS,
                    isAndroid,
                    isMobile,
                    memoria,
                    nucleos,
                    cameras: cameras.length,
                    conexion,
                    screenWidth,
                    screenHeight,
                    pixelRatio
                };
                
                adaptiveConfig = deviceProfiles[perfil];

                // Forzar zoom x2 en móviles al iniciar cámara
                if (isMobile) {
                    adaptiveConfig = Object.assign({}, adaptiveConfig, { zoom: 2.0 });
                }

                if (perfil === 'gama_baja') {
                    confirmationConfig.enabled = true;
                    confirmationConfig.windowMs = 900;
                    confirmationConfig.minRepeats = 2;
                } else {
                    confirmationConfig.enabled = false;
                    confirmationConfig.windowMs = 600;
                    confirmationConfig.minRepeats = 1;
                }

                // Limpieza: evitar logs de depuración en producción
                
                return true;
                
            } catch (error) {
                console.warn('Error al detectar capacidades, usando configuración por defecto:', error);
                deviceCapabilities = { perfil: 'gama_media' };
                adaptiveConfig = deviceProfiles.gama_media;
                confirmationConfig.enabled = false;
                confirmationConfig.windowMs = 600;
                confirmationConfig.minRepeats = 1;
                return false;
            }
        }

        // Función para verificar si un código ya fue leído recientemente (debounce adaptativo)
        function esCodigoRepetido(codigo, tiempoActual) {
            // Obtener tiempo mínimo adaptativo según dispositivo
            let tiempoMinimo = debounceConfig.tiempoMinimo;
            
            if (debounceConfig.adaptativo && deviceCapabilities) {
                if (deviceCapabilities.perfil === 'gama_baja') {
                    tiempoMinimo = debounceConfig.tiempoMinimoGamaBaja;
                } else if (deviceCapabilities.perfil === 'gama_alta') {
                    tiempoMinimo = debounceConfig.tiempoMinimoGamaAlta;
                }
            }
            
            // Verificar código anterior simple
            if (codigo === lastScannedCode && (tiempoActual - lastScanTime) < tiempoMinimo) {
                return true;
            }
            
            // Verificar en cache de códigos recientes
            if (debounceConfig.codigosRecientes.has(codigo)) {
                const tiempoUltimaLectura = debounceConfig.codigosRecientes.get(codigo);
                if (tiempoActual - tiempoUltimaLectura < tiempoMinimo) {
                    return true;
                }
            }
            
            return false;
        }

        // Función para registrar código como leído en el sistema de debounce
        function registrarCodigoLeido(codigo, tiempoActual) {
            // Limpiar cache si está lleno
            if (debounceConfig.codigosRecientes.size >= debounceConfig.maxCacheSize) {
                const codigoMasAntiguo = debounceConfig.codigosRecientes.keys().next().value;
                debounceConfig.codigosRecientes.delete(codigoMasAntiguo);
            }
            
            // Limpiar códigos antiguos del cache
            for (const [codigoCache, tiempo] of debounceConfig.codigosRecientes.entries()) {
                if (tiempoActual - tiempo > debounceConfig.tiempoCache) {
                    debounceConfig.codigosRecientes.delete(codigoCache);
                }
            }
            
            // Registrar nuevo código
            debounceConfig.codigosRecientes.set(codigo, tiempoActual);
        }

        // Buffer: registrar una detección cruda para confirmación
        function registrarDeteccionParaConfirmacion(codigo, tiempoActual) {
            detectionBuffer.push({ code: codigo, time: tiempoActual });
            // Limpiar por tiempo
            detectionBuffer = detectionBuffer.filter(entry => tiempoActual - entry.time <= confirmationConfig.windowMs);
            // Limitar tamaño
            if (detectionBuffer.length > confirmationConfig.maxBuffer) {
                detectionBuffer = detectionBuffer.slice(-confirmationConfig.maxBuffer);
            }
        }

        // Verificar si una lectura está confirmada por frecuencia - VERSIÓN RÁPIDA
        function esLecturaConfirmada(codigo, tiempoActual) {
            if (!confirmationConfig.enabled) return true;
            
            // Modo rápido: confirmación más simple y rápida
            if (confirmationConfig.fastMode) {
                // Limpiar buffer de lecturas muy antiguas
                detectionBuffer = detectionBuffer.filter(entry => tiempoActual - entry.time <= confirmationConfig.windowMs);
                
                // Conteo simple en ventana de tiempo
                const countInTime = detectionBuffer.reduce((acc, e) => acc + (e.code === codigo && (tiempoActual - e.time) <= confirmationConfig.windowMs ? 1 : 0), 0);
                
                if (countInTime >= confirmationConfig.minRepeats) {
                    return true;
                }
                
                // Mostrar estado solo si hay al menos una detección
                if (countInTime > 0) {
                    const statusEl = document.getElementById('confirmation-status');
                    const textEl = document.getElementById('confirmation-text');
                    
                    if (statusEl && textEl) {
                        statusEl.style.display = 'block';
                        textEl.textContent = `Confirmando: ${codigo} (${countInTime}/${confirmationConfig.minRepeats})`;
                        textEl.style.color = '#00ff88'; // verde para modo rápido
                    }
                }
                
                return false;
            }
            
            // Modo normal (fallback)
            const recent = detectionBuffer.slice(-confirmationConfig.countWindow);
            const countInRecent = recent.reduce((acc, e) => acc + (e.code === codigo ? 1 : 0), 0);
            return countInRecent >= confirmationConfig.minRepeats;
        }

        // Función para prevenir que la cámara se desactive por inactividad
        function prevenirDesactivacionCamara() {
            // Mantener la página activa para evitar que el navegador pause la cámara
            let keepAliveInterval = setInterval(() => {
                if (isScanning && html5QrCode) {
                    // Simular actividad para mantener la cámara activa
                    const now = Date.now();
                    performanceMonitor.ultimaLecturaExitosa = now;
                    
                    // Verificar que la cámara siga activa
                    const scannerDivs = document.querySelectorAll('[id^="html5-qr-code-scanner-"]');
                    let cameraActive = false;
                    
                    for (let div of scannerDivs) {
                        const video = div.querySelector('video');
                        if (video && video.readyState === 4) {
                            cameraActive = true;
                            break;
                        }
                    }
                    
                    if (!cameraActive) {
                        startBarcodeScanner();
                    }
                } else {
                    // Limpiar el intervalo si no hay escáner activo
                    clearInterval(keepAliveInterval);
                }
            }, 30000); // Verificar cada 30 segundos
            
            // Limpiar el intervalo cuando se cierre el escáner
            const originalClose = closeBarcodeScanner;
            closeBarcodeScanner = async function() {
                clearInterval(keepAliveInterval);
                await originalClose();
            };
        }

        // Función para mantener la cámara activa
        function mantenerCamaraActiva() {
            if (html5QrCode && isScanning) {
                // Buscar el elemento de video del escáner
                const scannerDivs = document.querySelectorAll('[id^="html5-qr-code-scanner-"]');
                let videoElement = null;
                
                for (let div of scannerDivs) {
                    const video = div.querySelector('video');
                    if (video) {
                        videoElement = video;
                        break;
                    }
                }
                
                if (videoElement && videoElement.readyState === 4) {
                    // La cámara está activa, actualizar timestamp
                    performanceMonitor.ultimaLecturaExitosa = Date.now();
                } else {
                    // Solo reiniciar si realmente se perdió la cámara
                    startBarcodeScanner();
                }
            }
        }

        // Función para iniciar monitoreo de rendimiento
        function iniciarMonitoreoRendimiento() {
            if (performanceInterval) {
                clearInterval(performanceInterval);
            }
            
            performanceInterval = setInterval(() => {
                // Solo mantener la cámara activa, NO analizar rendimiento agresivamente
                mantenerCamaraActiva();
            }, 15000); // Verificar cada 15 segundos (muy poco frecuente)
        }

        // Función para analizar rendimiento actual
        function analizarRendimiento() {
            const ahora = Date.now();
            const tiempoDesdeUltimaLectura = ahora - performanceMonitor.ultimaLecturaExitosa;
            
            // Calcular latencia promedio
            if (tiempoDesdeUltimaLectura < 5000) {
                performanceMonitor.latenciaPromedio = tiempoDesdeUltimaLectura;
            }
            
            // Determinar nivel de rendimiento
            const ratioFPS = performanceMonitor.fpsActual / performanceMonitor.fpsObjetivo;
            
            if (ratioFPS < 0.6) {
                performanceMonitor.nivelRendimiento = 'bajo';
                performanceMonitor.erroresConsecutivos++;
            } else if (ratioFPS < 0.8) {
                performanceMonitor.nivelRendimiento = 'normal';
                performanceMonitor.erroresConsecutivos = Math.max(0, performanceMonitor.erroresConsecutivos - 1);
            } else {
                performanceMonitor.nivelRendimiento = 'alto';
                performanceMonitor.erroresConsecutivos = 0;
            }
            
            // Limpieza: remover log de rendimiento para reducir ruido
        }

        // Función para ajustar configuración dinámicamente
        async function ajustarConfiguracionDinamica() {
            const ahora = Date.now();
            
            // Solo ajustar si han pasado al menos 10 segundos desde el último ajuste
            if (ahora - performanceMonitor.ultimoAjuste < 10000) {
                return;
            }
            
            // Solo ajustar si hay problemas de rendimiento MUY persistentes
            if (performanceMonitor.erroresConsecutivos < 5) {
                return;
            }
            
            // Solo ajustar si el rendimiento es realmente bajo
            if (performanceMonitor.nivelRendimiento !== 'bajo') {
                return;
            }
            
            try {
                let necesitaReinicio = false;
                let nuevaConfiguracion = { ...adaptiveConfig };
                
                // Ajustes para rendimiento bajo (Android gama baja)
                if (performanceMonitor.nivelRendimiento === 'bajo') {
                    // Limpieza: remover logs de optimización
                    
                    // Reducir FPS más agresivamente
                    if (nuevaConfiguracion.fps > 10) {
                        nuevaConfiguracion.fps = Math.max(10, nuevaConfiguracion.fps - 2);
                        necesitaReinicio = true;
                    }
                    
                    // Reducir resolución más agresivamente
                    if (nuevaConfiguracion.resolucion.width > 480) {
                        nuevaConfiguracion.resolucion.width = Math.max(480, Math.round(nuevaConfiguracion.resolucion.width * 0.8));
                        nuevaConfiguracion.resolucion.height = Math.max(360, Math.round(nuevaConfiguracion.resolucion.height * 0.8));
                        necesitaReinicio = true;
                    }
                    
                    // Desactivar efectos
                    if (nuevaConfiguracion.efectos) {
                        nuevaConfiguracion.efectos = false;
                        necesitaReinicio = true;
                    }
                }
                
                // Ajustes para rendimiento alto (iPhone gama alta)
                else if (performanceMonitor.nivelRendimiento === 'alto' && performanceMonitor.erroresConsecutivos === 0) {
                    // Limpieza: remover logs de optimización
                    
                    // Aumentar FPS gradualmente
                    if (nuevaConfiguracion.fps < 60) {
                        nuevaConfiguracion.fps = Math.min(60, nuevaConfiguracion.fps + 5);
                        necesitaReinicio = true;
                    }
                    
                    // Aumentar resolución gradualmente
                    if (nuevaConfiguracion.resolucion.width < 1920) {
                        nuevaConfiguracion.resolucion.width = Math.min(1920, Math.round(nuevaConfiguracion.resolucion.width * 1.1));
                        nuevaConfiguracion.resolucion.height = Math.min(1080, Math.round(nuevaConfiguracion.resolucion.height * 1.1));
                        necesitaReinicio = true;
                    }
                    
                    // Aumentar zoom para códigos pequeños
                    if (nuevaConfiguracion.zoom < 3.0) {
                        nuevaConfiguracion.zoom = Math.min(3.0, nuevaConfiguracion.zoom + 0.2);
                        necesitaReinicio = true;
                    }
                }
                
                // Aplicar cambios si es necesario (SIN REINICIAR LA CÁMARA)
                if (necesitaReinicio && html5QrCode) {
                    
                    // Actualizar configuración sin reiniciar
                    adaptiveConfig = nuevaConfiguracion;
                    performanceMonitor.ultimoAjuste = ahora;
                    performanceMonitor.ajustesAplicados++;
                    
                    // Solo actualizar configuración, NO reiniciar la cámara
                    // Limpieza: sin logs
                }
                
            } catch (error) {
                console.error('Error al ajustar configuración:', error);
            }
        }

        // Función para reiniciar escáner con nueva configuración
        async function reiniciarEscannerConNuevaConfiguracion() {
            try {
                await html5QrCode.stop();
                
                // Pequeña pausa para estabilizar
                await new Promise(resolve => setTimeout(resolve, 500));
                
                // Reiniciar con nueva configuración
                await startBarcodeScanner();
                
                // Limpieza: sin logs
                
            } catch (error) {
                console.error('Error al reiniciar escáner:', error);
            }
        }

        // Función para crear sonido de beep
        function playBeepSound() {
            try {
                if (!audioContext) {
                    audioContext = new (window.AudioContext || window.webkitAudioContext)();
                }
                
                const oscillator = audioContext.createOscillator();
                const gainNode = audioContext.createGain();
                
                oscillator.connect(gainNode);
                gainNode.connect(audioContext.destination);
                
                oscillator.frequency.setValueAtTime(800, audioContext.currentTime);
                oscillator.type = 'sine';
                
                gainNode.gain.setValueAtTime(0.3, audioContext.currentTime);
                gainNode.gain.exponentialRampToValueAtTime(0.01, audioContext.currentTime + 0.2);
                
                oscillator.start(audioContext.currentTime);
                oscillator.stop(audioContext.currentTime + 0.2);
            } catch (error) {
                // Silenciar error de sonido para optimizar rendimiento
            }
        }

        // Feedback háptico (vibración) al detectar
        function provideHapticFeedback() {
            try {
                if (navigator && typeof navigator.vibrate === 'function') {
                    navigator.vibrate(30);
                }
            } catch (_) {
                // Ignorar errores de vibración
            }
        }

        // Función para mostrar feedback visual dinámico ultra preciso
        function showDetectionFeedback(overlayId, detalles = null) {
            const overlay = document.getElementById(overlayId);
            if (!overlay) return;

            // Crear marco de detección dinámico
            const frame = document.createElement('div');
            frame.className = 'detection-frame';
            
            // Overlay dinámico ultra preciso - rectángulo exacto sobre el código
            if (detalles && detalles.result) {
                // Intentar usar boundingBox primero (más preciso)
                let location = null;
                if (detalles.result.boundingBox) {
                    location = [
                        { x: detalles.result.boundingBox.x, y: detalles.result.boundingBox.y },
                        { x: detalles.result.boundingBox.x + detalles.result.boundingBox.width, y: detalles.result.boundingBox.y },
                        { x: detalles.result.boundingBox.x + detalles.result.boundingBox.width, y: detalles.result.boundingBox.y + detalles.result.boundingBox.height },
                        { x: detalles.result.boundingBox.x, y: detalles.result.boundingBox.y + detalles.result.boundingBox.height }
                    ];
                } else if (detalles.result.location) {
                    location = detalles.result.location;
                } else if (detalles.result.cornerPoints) {
                    location = detalles.result.cornerPoints;
                }
                
                if (location && location.length >= 4) {
                    const videoElement = overlay.parentElement.querySelector('video');
                    
                    if (videoElement) {
                        const videoRect = videoElement.getBoundingClientRect();
                        const overlayRect = overlay.getBoundingClientRect();
                        
                        // Calcular coordenadas exactas del código
                        const minX = Math.min(...location.map(p => p.x));
                        const maxX = Math.max(...location.map(p => p.x));
                        const minY = Math.min(...location.map(p => p.y));
                        const maxY = Math.max(...location.map(p => p.y));
                        
                        // Convertir a coordenadas del overlay con mayor precisión
                        const scaleX = overlayRect.width / videoElement.videoWidth;
                        const scaleY = overlayRect.height / videoElement.videoHeight;
                        
                        const exactLeft = (minX * scaleX / overlayRect.width) * 100;
                        const exactTop = (minY * scaleY / overlayRect.height) * 100;
                        const exactWidth = ((maxX - minX) * scaleX / overlayRect.width) * 100;
                        const exactHeight = ((maxY - minY) * scaleY / overlayRect.height) * 100;
                        
                        // Aplicar márgenes mínimos para visibilidad
                        const margin = 1; // 1% de margen
                        frame.style.left = `${Math.max(0, exactLeft - margin)}%`;
                        frame.style.top = `${Math.max(0, exactTop - margin)}%`;
                        frame.style.width = `${Math.min(100, exactWidth + (margin * 2))}%`;
                        frame.style.height = `${Math.min(100, exactHeight + (margin * 2))}%`;
                        
                        // Aplicar animación de pulso para códigos pequeños
                        if (exactWidth < 10 || exactHeight < 10) {
                            frame.style.animation = 'pulse 0.5s ease-in-out 3';
                        }
                        
                    } else {
                        // Fallback con coordenadas relativas mejoradas
                        const overlayRect = overlay.getBoundingClientRect();
                        const minX = Math.min(...location.map(p => p.x));
                        const maxX = Math.max(...location.map(p => p.x));
                        const minY = Math.min(...location.map(p => p.y));
                        const maxY = Math.max(...location.map(p => p.y));
                        
                        const relativeLeft = (minX / overlayRect.width) * 100;
                        const relativeTop = (minY / overlayRect.height) * 100;
                        const relativeWidth = ((maxX - minX) / overlayRect.width) * 100;
                        const relativeHeight = ((maxY - minY) / overlayRect.height) * 100;
                        
                        frame.style.left = `${Math.max(0, relativeLeft - 2)}%`;
                        frame.style.top = `${Math.max(0, relativeTop - 2)}%`;
                        frame.style.width = `${Math.min(100, relativeWidth + 4)}%`;
                        frame.style.height = `${Math.min(100, relativeHeight + 4)}%`;
                    }
                } else {
                    // Área por defecto cuando no hay coordenadas exactas
                    frame.style.left = '25%';
                    frame.style.top = '25%';
                    frame.style.width = '50%';
                    frame.style.height = '50%';
                }
            } else {
                // Área por defecto cuando no hay detalles
                frame.style.left = '25%';
                frame.style.top = '25%';
                frame.style.width = '50%';
                frame.style.height = '50%';
            }
            
            overlay.appendChild(frame);
            
            // Remover el marco después de la animación
            setTimeout(() => {
                if (frame.parentNode) {
                    frame.parentNode.removeChild(frame);
                }
            }, 800); // Tiempo aumentado para mejor visibilidad
        }

        // Función para agregar al historial
        function addToScanHistory(code, historyListId) {
            const now = new Date();
            const timeString = formatTimeHMS(now);
            
            scanHistory.unshift({
                code: code,
                timestamp: now,
                timeString: timeString
            });
            
            // Mantener solo los últimos 10 escaneos
            if (scanHistory.length > 10) {
                scanHistory = scanHistory.slice(0, 10);
            }
            
            updateScanHistoryDisplay(historyListId);
        }

        // Función para actualizar la visualización del historial
        function updateScanHistoryDisplay(historyListId) {
            const historyList = document.getElementById(historyListId);
            const historyContainer = document.getElementById(historyListId.replace('-list', ''));
            
            if (!historyList || !historyContainer) return;
            
            if (scanHistory.length === 0) {
                historyContainer.classList.add('hidden');
                return;
            }
            
            historyContainer.classList.remove('hidden');
            historyList.innerHTML = '';
            
            scanHistory.forEach(item => {
                const historyItem = document.createElement('div');
                historyItem.className = 'scan-history-item';
                historyItem.innerHTML = `
                    <div>${item.code}</div>
                    <div class="scan-history-time">${item.timeString}</div>
                `;
                historyList.appendChild(historyItem);
            });
        }

        // Función para forzar cierre completo del escáner
        async function forceCloseScanner() {
            
            // Detener html5-qrcode si está activo
            if (html5QrCode && isScanning) {
                try {
                    await html5QrCode.stop().then(() => {}).catch(error => {
                        // ya estaba detenido
                    });
                } catch (error) {
                    console.log('⚠️ Error al detener html5QrCode:', error);
                }
                html5QrCode = null;
                isScanning = false;
            }
            
            // Limpiar monitoreo de rendimiento
            if (performanceInterval) {
                clearInterval(performanceInterval);
                performanceInterval = null;
            }
            
            // Ocultar cuadro de cámara
            const cameraBox = document.getElementById('camera-box');
            if (cameraBox) {
                cameraBox.classList.add('hidden');
            }
            
            // Limpiar todos los divs de escáner
            const scannerDivs = document.querySelectorAll('[id^="html5-qr-code-scanner-"]');
            scannerDivs.forEach(div => {
                if (div.parentNode) {
                    div.parentNode.removeChild(div);
                }
            });
            
            // Restablecer variables
            scannerTargetField = null;
            currentVideoTrack = null;
            torchEnabled = false;
            detectionBuffer = [];
            
            // Limpieza: sin logs informativos
        }

        async function openBarcodeScanner() {
            await forceCloseScanner(); // Cerrar cualquier escáner activo primero
            scannerTargetField = 'product-search';
            await startBarcodeScanner();
        }

        async function openBarcodeScannerForNewProduct() {
            await forceCloseScanner(); // Cerrar cualquier escáner activo primero
            scannerTargetField = 'new-product-code';
            await startBarcodeScanner();
        }
        async function openBarcodeScannerForCodeContent() {
            await forceCloseScanner();
            scannerTargetField = 'code-content';
            await startBarcodeScanner();
        }

        async function openBarcodeScannerForInventory() {
            await forceCloseScanner(); // Cerrar cualquier escáner activo primero
            scannerTargetField = 'inventory-search';
            await startBarcodeScanner();
        }

        async function openBarcodeScannerForPromoProduct() {
            await forceCloseScanner(); // Cerrar cualquier escáner activo primero
            scannerTargetField = 'promo-product-code';
            await startBarcodeScanner();
        }

        // Función para detectar soporte de linterna
        async function detectTorchSupport() {
            try {
                const devices = await navigator.mediaDevices.enumerateDevices();
                const videoDevices = devices.filter(device => device.kind === 'videoinput');
                
                if (videoDevices.length === 0) return false;
                
                // Intentar obtener capacidades de la cámara trasera
                const constraints = {
                    video: {
                        facingMode: "environment",
                        width: { ideal: 640 },
                        height: { ideal: 480 }
                    }
                };
                
                const stream = await navigator.mediaDevices.getUserMedia(constraints);
                const track = stream.getVideoTracks()[0];
                const capabilities = track.getCapabilities();
                
                // Limpiar stream de prueba
                stream.getTracks().forEach(t => t.stop());
                
                return capabilities.torch || false;
            } catch (error) {
                console.log('No se pudo detectar soporte de linterna:', error);
                return false;
            }
        }

        // Función para alternar linterna
        async function toggleTorch() {
            if (!torchSupported || !currentVideoTrack) return;
            
            try {
                torchEnabled = !torchEnabled;
                await currentVideoTrack.applyConstraints({
                    advanced: [{ torch: torchEnabled }]
                });
                
                // Actualizar botones visualmente
                const btnTorch = document.getElementById('btn-torch');
                
                if (btnTorch) {
                    btnTorch.textContent = torchEnabled ? '🔦 Linterna ON' : '💡 Linterna';
                    btnTorch.style.background = torchEnabled ? '#10b981' : '';
                    btnTorch.style.color = torchEnabled ? 'white' : '';
                }
                // Actualizar botón inline si existe
                const btnInlineTorch = document.getElementById('btn-inline-torch');
                if (btnInlineTorch) {
                    btnInlineTorch.textContent = torchEnabled ? '🔦 Linterna ON' : '💡 Linterna';
                    btnInlineTorch.style.background = torchEnabled ? '#10b981' : '';
                    btnInlineTorch.style.color = torchEnabled ? 'white' : '';
                }
                
                // Limpieza: sin logs de linterna
            } catch (error) {
                console.error('Error al alternar linterna:', error);
                torchEnabled = false;
            }
        }

        // Función para detectar el tamaño del código y ajustar sensibilidad
        function detectCodeSize(detalles) {
            if (!detalles || !detalles.result) return 'medium';
            
            try {
                let points = null;
                if (detalles.result.boundingBox) {
                    points = [
                        { x: detalles.result.boundingBox.x, y: detalles.result.boundingBox.y },
                        { x: detalles.result.boundingBox.x + detalles.result.boundingBox.width, y: detalles.result.boundingBox.y + detalles.result.boundingBox.height }
                    ];
                } else if (detalles.result.location) {
                    const loc = detalles.result.location;
                    points = [{ x: Math.min(...loc.map(p => p.x)), y: Math.min(...loc.map(p => p.y)) }, { x: Math.max(...loc.map(p => p.x)), y: Math.max(...loc.map(p => p.y)) }];
                } else if (detalles.result.cornerPoints) {
                    const loc = detalles.result.cornerPoints;
                    points = [{ x: Math.min(...loc.map(p => p.x)), y: Math.min(...loc.map(p => p.y)) }, { x: Math.max(...loc.map(p => p.x)), y: Math.max(...loc.map(p => p.y)) }];
                }
                
                if (points) {
                    const codeWidth = Math.abs(points[1].x - points[0].x);
                    const codeHeight = Math.abs(points[1].y - points[0].y);
                    const codeArea = codeWidth * codeHeight;
                    
                    // Clasificar por área del código
                    if (codeArea < 1000) return 'small';
                    if (codeArea > 5000) return 'large';
                    return 'medium';
                }
            } catch (error) {
                console.log('Error detectando tamaño del código:', error);
            }
            
            return 'medium';
        }

        // Función para ajustar qrbox dinámicamente - VERSIÓN SIMPLIFICADA
        function getAdaptiveQRBox(viewfinderWidth, viewfinderHeight, codeSize = 'medium') {
            // Configuración simplificada y eficiente
            let widthRatio, heightRatio;
            
            if (scanMode === 'cercano') {
                widthRatio = 0.28;
                heightRatio = 0.28;
            } else {
                widthRatio = 0.5;
                heightRatio = 0.5;
            }
            
            // Ajuste simple según tamaño del código
            if (codeSize === 'small') {
                widthRatio *= 0.7; // reducir más para focalizar
                heightRatio *= 0.7;
            } else if (codeSize === 'large') {
                widthRatio *= 1.2;
                heightRatio *= 1.2;
            }
            
            return {
                width: Math.max(100, Math.min(viewfinderWidth * widthRatio, viewfinderWidth * 0.85)),
                height: Math.max(80, Math.min(viewfinderHeight * heightRatio, viewfinderHeight * 0.85))
            };
        }

        // Detección con "zoom software" multi-escala para códigos pequeños
        async function detectWithSoftwareZoom(canvas, formats) {
            try {
                const detector = new BarcodeDetector({ formats });
                const scales = (deviceCapabilities?.perfil === 'gama_alta')
                    ? [1.0, 1.4, 1.8, 2.2]
                    : (deviceCapabilities?.perfil === 'gama_baja')
                        ? [1.0, 1.5]
                        : [1.0, 1.6, 2.1];
                const tempCanvas = document.createElement('canvas');
                tempCanvas.width = canvas.width;
                tempCanvas.height = canvas.height;
                const tctx = tempCanvas.getContext('2d');

                for (const s of scales) {
                    const srcW = Math.floor(canvas.width / s);
                    const srcH = Math.floor(canvas.height / s);
                    const srcX = Math.floor((canvas.width - srcW) / 2);
                    const srcY = Math.floor((canvas.height - srcH) / 2);
                    tctx.clearRect(0, 0, tempCanvas.width, tempCanvas.height);
                    try { tctx.filter = 'contrast(1.15) brightness(1.05)'; } catch (_) {}
                    tctx.drawImage(canvas, srcX, srcY, srcW, srcH, 0, 0, tempCanvas.width, tempCanvas.height);
                    try {
                        const detections = await detector.detect(tempCanvas);
                        if (detections && detections.length) {
                            return { detections, scale: s };
                        }
                    } catch (_) {}
                }
                return { detections: [], scale: null };
            } catch (e) {
                return { detections: [], scale: null };
            }
        }

        // Fallback con Quagga para 1D barcodes desde canvas
        function detectWithQuagga(canvas) {
            return new Promise((resolve) => {
                if (typeof Quagga === 'undefined') {
                    resolve({ code: null, details: null });
                    return;
                }
                const dataUrl = canvas.toDataURL('image/png');
                Quagga.decodeSingle({
                    src: dataUrl,
                    numOfWorkers: 0,
                    locate: true,
                    halfSample: false,
                    inputStream: { size: 800 },
                    decoder: {
                        readers: [
                            'ean_reader', 'ean_8_reader', 'upc_reader', 'upc_e_reader',
                            'code_128_reader', 'code_39_reader'
                        ]
                    }
                }, (result) => {
                    if (result && result.codeResult && result.codeResult.code) {
                        resolve({ code: result.codeResult.code, details: result });
                    } else {
                        resolve({ code: null, details: result });
                    }
                });
            });
        }

        // Función para cambiar el modo de escaneo
        function changeScanMode(mode) {
            scanMode = mode;
            
            // Actualizar botones visualmente
            document.querySelectorAll('.scan-mode-btn').forEach(btn => {
                btn.classList.remove('active');
            });
            
            // Activar el botón correspondiente
            const btnCercano = document.getElementById('btn-cercano');
            const btnAmplio = document.getElementById('btn-amplio');
            
            if (mode === 'cercano') {
                if (btnCercano) btnCercano.classList.add('active');
            } else {
                if (btnAmplio) btnAmplio.classList.add('active');
            }
            
            // Limpieza: sin logs de cambio de modo
        }

        // Función para crear escáner pequeño inline - AHORA USA EL ESCÁNER UNIFICADO
        function createInlineScanner() {
            // Renderiza el escáner inline cerca del campo objetivo
            renderInlineScannerUI();
        }
        
        // Función para cerrar el escáner inline - AHORA USA LA FUNCIÓN UNIFICADA
        async function closeInlineScanner() {
            // Usar la función unificada de cierre
            await closeBarcodeScanner();
        }

        // Renderizar UI del escáner inline en el DOM
        function renderInlineScannerUI(options = {}) {
            try {
                // Quitar cualquier instancia previa
                const prev = document.getElementById('inline-scanner');
                if (prev) prev.remove();

                const inline = document.createElement('div');
                inline.id = 'inline-scanner';
                inline.className = 'inline-scanner' + (options.overlay ? ' inline-overlay' : '');
                inline.innerHTML = `
                    <div class="inline-scanner-header">
                        <span>📷 Escáner (modo móvil)</span>
                        <button class="inline-scanner-close" onclick="closeBarcodeScanner()">×</button>
                    </div>
                    <div class="inline-scanner-video">
                        <div id="inline-scanner-video"></div>
                    </div>
                    <div class="inline-scanner-controls">
                        <button class="inline-scanner-btn" id="btn-inline-cercano" onclick="changeInlineScanMode('cercano')">🔍 Cercano</button>
                        <button class="inline-scanner-btn active" id="btn-inline-amplio" onclick="changeInlineScanMode('amplio')">📱 Amplio</button>
                        <button class="inline-scanner-btn" id="btn-inline-zoom-out" onclick="decreaseInlineZoom()">➖ Zoom</button>
                        <button class="inline-scanner-btn" id="btn-inline-zoom-in" onclick="increaseInlineZoom()">➕ Zoom</button>
                        <button class="inline-scanner-btn" id="btn-inline-torch" onclick="toggleTorch()" style="display: none;">💡 Linterna</button>
                    </div>
                    <div class="inline-scanner-status">Iniciando...</div>
                    <div class="inline-scanner-tip">💡 Mejor con buena iluminación para evitar lecturas falsas</div>
                `;

                // Si es overlay, siempre anexar al body para no afectar layout
                if (options.overlay) {
                    document.body.appendChild(inline);
                } else {
                    // Seleccionar un ancla cercana al campo objetivo (móvil)
                    let anchorInput = scannerTargetField ? document.getElementById(scannerTargetField) : null;
                    const searchContainer = document.querySelector('.search-container');
                    let inserted = false;

                    if (anchorInput && anchorInput.parentNode) {
                        try {
                            anchorInput.parentNode.insertBefore(inline, anchorInput.nextSibling);
                            inserted = true;
                        } catch (_) {}
                    }
                    if (!inserted && searchContainer && searchContainer.parentNode) {
                        searchContainer.parentNode.insertBefore(inline, searchContainer.nextSibling);
                        inserted = true;
                    }
                    if (!inserted) {
                        document.body.appendChild(inline);
                    }
                }
            } catch (e) {
                console.log('Error renderizando UI inline:', e);
            }
        }

        // --- Controles de zoom inline ---
        async function setInlineZoom(newZoom) {
            try {
                if (!currentVideoTrack) return;
                const caps = currentVideoTrack.getCapabilities ? currentVideoTrack.getCapabilities() : {};
                if (!caps.zoom) {
                    return;
                }
                const minZ = caps.zoom.min ?? 1.0;
                const maxZ = caps.zoom.max ?? 3.0;
                const clamped = Math.max(minZ, Math.min(maxZ, newZoom));
                await currentVideoTrack.applyConstraints({ advanced: [{ zoom: clamped }] });
                adaptiveConfig = adaptiveConfig || {};
                adaptiveConfig.zoom = clamped;
                const status = document.querySelector('.inline-scanner-status');
                if (status) status.textContent = `Zoom aplicado: x${clamped.toFixed(2)}`;
                // Limpieza: sin logs de zoom
            } catch (e) {
                console.warn('No se pudo aplicar zoom:', e);
            }
        }

        function increaseInlineZoom() {
            const current = (adaptiveConfig && adaptiveConfig.zoom) ? adaptiveConfig.zoom : 1.0;
            setInlineZoom(current + 0.5);
        }

        function decreaseInlineZoom() {
            const current = (adaptiveConfig && adaptiveConfig.zoom) ? adaptiveConfig.zoom : 1.0;
            setInlineZoom(current - 0.5);
        }

        // Iniciar escáner inline para móvil
        async function startInlineBarcodeScanner() {
            if (isScanning) return;
            
            try {
                isScanning = true;
                
                // Detectar capacidades y soporte de linterna
                await detectDeviceCapabilities();
                torchSupported = await detectTorchSupport();

                // Decidir si usar overlay fijo (tablets/iPad) o inline anclado (teléfonos)
                let isCoarse = false;
                try { isCoarse = window.matchMedia('(pointer: coarse)').matches; } catch (_) { isCoarse = /Mobi|Android|iPad|iPhone/i.test(navigator.userAgent); }
                const isTablet = isCoarse && window.innerWidth > 768;
                // Renderizar UI inline como overlay centrado en todos los dispositivos
                // Evita que el layout se desplace en Android y unifica apariencia
                renderInlineScannerUI({ overlay: true });

                // Mostrar/ocultar botón de linterna inline
                const btnInlineTorch = document.getElementById('btn-inline-torch');
                if (btnInlineTorch) btnInlineTorch.style.display = torchSupported ? 'inline-block' : 'none';

                const statusEl = document.querySelector('.inline-scanner-status');
                if (statusEl) statusEl.textContent = `Iniciando cámara (${deviceCapabilities?.perfil || 'gama_media'})...`;

                // Configuración adaptativa
                html5QrCode = new Html5Qrcode('inline-scanner-video');
                const config = {
                    fps: adaptiveConfig?.fps || 30,
                    qrbox: function(viewfinderWidth, viewfinderHeight) {
                        return getAdaptiveQRBox(viewfinderWidth, viewfinderHeight, adaptiveDetection.lastCodeSize);
                    },
                    aspectRatio: 1.0,
                    disableFlip: true,
                    rememberLastUsedCamera: true,
                    supportedScanTypes: [Html5QrcodeScanType.SCAN_TYPE_CAMERA],
                    experimentalFeatures: { useBarCodeDetectorIfSupported: true }
                };

                // Iniciar
                await html5QrCode.start(
                    { facingMode: 'environment' },
                    config,
                    (codigo, detalles) => {
                        try {
                            const value = (codigo || '').trim();
                            if (value.length < 4) return;
                            const now = Date.now();

                            registrarDeteccionParaConfirmacion(value, now);
                            if (esCodigoRepetido(value, now)) return;
                            if (!esLecturaConfirmada(value, now)) return;
                            registrarCodigoLeido(value, now);

                            lastScannedCode = codigo; lastScanTime = now;
                            playBeepSound();
                            onBarcodeFound(codigo);
                        } catch (err) {
                            console.log('Error en callback inline:', err);
                        }
                    },
                    () => {}
                );

                if (statusEl) statusEl.textContent = 'Cámara lista - Apunta al código';

                // Intentar obtener el track de video para linterna y ajustes
                try {
                    const container = document.querySelector('#inline-scanner-video');
                    const videoEl = container?.querySelector('video');
                    const ensureTrack = async () => {
                        const maxWaitMs = 1500; const start = performance.now();
                        while (performance.now() - start < maxWaitMs) {
                            const track = videoEl?.srcObject?.getVideoTracks?.()[0];
                            if (track) return track;
                            await new Promise(r => setTimeout(r, 50));
                        }
                        return null;
                    };
                    const track = await ensureTrack();
                    const caps = track?.getCapabilities?.();
                    if (track && caps) {
                        currentVideoTrack = track;
                        const advanced = [];
                        if (caps.focusMode && caps.focusMode.includes('continuous')) advanced.push({ focusMode: 'continuous' });
                        if (caps.frameRate) {
                            const targetFps = Math.min(caps.frameRate.max || 60, Math.max(caps.frameRate.min || 10, adaptiveConfig?.fps || 30));
                            advanced.push({ frameRate: targetFps });
                        }
                        if (caps.zoom && adaptiveConfig?.zoom) {
                            const minZ = caps.zoom.min ?? 1; const maxZ = caps.zoom.max ?? 5; const initZoom = Math.max(minZ, Math.min(maxZ, adaptiveConfig.zoom));
                            advanced.push({ zoom: initZoom });
                        }
                        if (caps.whiteBalanceMode && caps.whiteBalanceMode.includes('continuous')) advanced.push({ whiteBalanceMode: 'continuous' });
                        if (caps.exposureMode && caps.exposureMode.includes('continuous')) advanced.push({ exposureMode: 'continuous' });
                        if (advanced.length > 0) {
                            track.applyConstraints({ advanced }).catch(() => {});
                        }
                    }
                } catch (_) {}

                // Monitoreo de rendimiento y prevención de inactividad
                iniciarMonitoreoRendimiento();
                prevenirDesactivacionCamara();

            } catch (error) {
                console.error('Error iniciando escáner inline:', error);
                const statusEl = document.querySelector('.inline-scanner-status');
                if (statusEl) statusEl.textContent = 'Error: No se pudo acceder a la cámara';
                isScanning = false;
                // Fallback: mostrar video básico
                startFallbackVideo();
            }
        }
        
        // Función para iniciar el escáner inline - ELIMINADA (ahora usa el escáner unificado)
        async function startInlineBarcodeScanner_OLD() {
            if (isScanning) return;
            
            try {
                isScanning = true;
                const status = document.querySelector('.inline-scanner-status');
                
                if (status) status.textContent = 'Solicitando permiso de cámara...';
                
                // Primero solicitar permisos de cámara
                try {
                    const stream = await navigator.mediaDevices.getUserMedia({ 
                        video: { facingMode: "environment" } 
                    });
                    // Detener el stream temporal para liberar la cámara
                    stream.getTracks().forEach(track => track.stop());
                } catch (permError) {
                    console.error('Error de permisos:', permError);
                    if (status) status.textContent = 'Permisos de cámara denegados';
                    isScanning = false;
                    return;
                }
                
                if (status) status.textContent = 'Iniciando escáner...';
                
                // Configuración de la cámara para escáner pequeño - optimizado para códigos de barras
                const config = {
                    fps: 10,
                    qrbox: { width: 250, height: 120 },
                    aspectRatio: 1.0,
                    supportedScanTypes: [Html5QrcodeScanType.SCAN_TYPE_CAMERA],
                    experimentalFeatures: {
                        useBarCodeDetectorIfSupported: true
                    }
                };
                
                // Crear una instancia nueva de html5QrCode
                html5QrCode = new Html5Qrcode("inline-scanner-video");
                
                // Iniciar escáner con configuración optimizada
                await html5QrCode.start(
                    { facingMode: "environment" },
                    config,
                    (decodedText, decodedResult) => {
                        // Limpieza: sin logs de resultados
                        
                        // Llenar el campo de búsqueda
                        const searchField = document.getElementById('product-search');
                        if (searchField) {
                            searchField.value = decodedText;
                            // Disparar evento de input para activar la búsqueda
                            searchField.dispatchEvent(new Event('input', { bubbles: true }));
                        }
                        
                        // Mostrar mensaje de éxito
                        if (status) {
                            status.textContent = '✅ Código detectado!';
                            status.style.color = '#28a745';
                        }
                        
                        // Cerrar el escáner automáticamente después de reconocer el código
                        setTimeout(() => {
                            closeInlineScanner();
                        }, 500); // Pequeño delay para que se vea la notificación
                    },
                    (errorMessage) => {
                        // Esto es normal durante el escaneo - solo log para debug
                        if (status && !status.textContent.includes('✅')) {
                            status.textContent = 'Escaneando...';
                        }
                    }
                );
                
                if (status) status.textContent = 'Escaneando...';
                
                // Verificar que el video esté funcionando y forzar estilos
                setTimeout(() => {
                    const videoElement = document.querySelector('#inline-scanner-video video');
                    if (videoElement && videoElement.srcObject) {
                        // Limpieza: sin log del stream
                        if (status) status.textContent = 'Cámara activa - Escaneando...';
                        
                        // Forzar estilos para asegurar que no se salga del contenedor
                        forceVideoContainment();
                        
                        // Verificar periódicamente que el video se mantenga contenido
                        const containmentInterval = setInterval(() => {
                            forceVideoContainment();
                        }, 2000);
                        
                        // Limpiar el intervalo cuando se cierre el escáner
                        const originalClose = window.closeInlineScanner;
                        window.closeInlineScanner = function() {
                            clearInterval(containmentInterval);
                            return originalClose.apply(this, arguments);
                        };
                    } else {
                        // Intentar fallback con stream directo
                        startFallbackVideo();
                    }
                }, 1000);
                
                // Mostrar/ocultar botón de linterna
                const btnTorch = document.getElementById('btn-inline-torch');
                if (btnTorch) {
                    btnTorch.style.display = torchSupported ? 'inline-block' : 'none';
                }
                
            } catch (error) {
                console.error('Error iniciando escáner inline:', error);
                const status = document.querySelector('.inline-scanner-status');
                if (status) {
                    status.textContent = 'Error: ' + (error.message || 'No se pudo iniciar la cámara');
                }
                
                // Intentar fallback
                startFallbackVideo();
            }
        }
        
        // Función fallback para mostrar video directamente
        async function startFallbackVideo() {
            try {
                const videoElement = document.getElementById('inline-scanner-video');
                const status = document.querySelector('.inline-scanner-status');
                
                if (status) status.textContent = 'Iniciando cámara fallback...';
                
                const stream = await navigator.mediaDevices.getUserMedia({ 
                    video: { facingMode: "environment" } 
                });
                
                // Limpiar el contenido del contenedor
                videoElement.innerHTML = '';
                
                // Crear elemento video
                const video = document.createElement('video');
                video.id = 'fallback-video';
                video.autoplay = true;
                video.playsinline = true;
                video.muted = true;
                video.style.width = '100%';
                video.style.height = '100%';
                video.style.objectFit = 'cover';
                video.style.borderRadius = '12px';
                video.style.maxWidth = '100%';
                video.style.maxHeight = '100%';
                video.style.overflow = 'hidden';
                video.srcObject = stream;
                
                // Agregar línea de escaneo
                const scanLine = document.createElement('div');
                scanLine.className = 'inline-scan-line';
                
                // Agregar indicador rectangular para códigos de barras
                const barcodeIndicator = document.createElement('div');
                barcodeIndicator.className = 'barcode-scan-indicator';
                
                videoElement.appendChild(video);
                videoElement.appendChild(scanLine);
                videoElement.appendChild(barcodeIndicator);
                
                if (status) status.textContent = 'Cámara activa (modo fallback)';
                
                // Detener html5QrCode si estaba activo
                if (html5QrCode) {
                    try {
                        await html5QrCode.stop();
                        html5QrCode = null;
                    } catch (e) {
                        console.warn('Error deteniendo html5QrCode:', e);
                    }
                }
                
                isScanning = true;

                // Bucle de detección automática con BarcodeDetector
                const canvas = document.createElement('canvas');
                const ctx = canvas.getContext('2d');
                const startLoop = () => {
                    if (scannerInterval) clearInterval(scannerInterval);
                    scannerInterval = setInterval(async () => {
                        if (video.readyState === 4) {
                            canvas.width = video.videoWidth;
                            canvas.height = video.videoHeight;
                            ctx.drawImage(video, 0, 0);
                            if ('BarcodeDetector' in window) {
                                try {
                                    const formats = ['code_128','code_39','ean_13','ean_8','upc_a','upc_e'];
                                    const result = await detectWithSoftwareZoom(canvas, formats);
                                    if (result && result.detections && result.detections.length) {
                                        const d = result.detections[0];
                                        // Clasificar tamaño del código según boundingBox
                                        if (d.boundingBox) {
                                            const area = d.boundingBox.width * d.boundingBox.height;
                                            const total = canvas.width * canvas.height; // tempCanvas mantiene tamaño
                                            const ratio = total > 0 ? (area / total) : 0;
                                            let size = 'medium';
                                            if (ratio < 0.015) size = 'small';
                                            else if (ratio > 0.08) size = 'large';
                                            adaptiveDetection.lastCodeSize = size;
                                        }
                                        const code = d.rawValue;
                                        onBarcodeFound(code);
                                    } else {
                                        // Fallback Quagga si no hubo detección
                                        const q = await detectWithQuagga(canvas);
                                        if (q && q.code) {
                                            adaptiveDetection.lastCodeSize = 'small';
                                            onBarcodeFound(q.code);
                                        }
                                    }
                                } catch (e) {}
                            }
                        }
                    }, 150);
                };
                if (video.readyState >= 2) startLoop(); else video.addEventListener('loadeddata', startLoop);
                
            } catch (error) {
                console.error('Error en fallback video:', error);
                const status = document.querySelector('.inline-scanner-status');
                if (status) {
                    status.textContent = 'Error: No se pudo acceder a la cámara';
                }
                isScanning = false;
            }
        }
        
        // Función para cambiar modo de escaneo inline
        function changeInlineScanMode(mode) {
            scanMode = mode;
            
            // Actualizar botones
            const btnCercano = document.getElementById('btn-inline-cercano');
            const btnAmplio = document.getElementById('btn-inline-amplio');
            
            if (btnCercano) btnCercano.classList.remove('active');
            if (btnAmplio) btnAmplio.classList.remove('active');
            
            if (mode === 'cercano') {
                if (btnCercano) btnCercano.classList.add('active');
                // Intentar aplicar zoom más alto para macro
                setInlineZoom(((adaptiveConfig && adaptiveConfig.zoom) ? adaptiveConfig.zoom : 1.5) + 0.5);
            } else {
                if (btnAmplio) btnAmplio.classList.add('active');
                // Bajar zoom para campo amplio
                setInlineZoom(1.5);
            }
            
            // Limpieza: sin logs de cambio de modo inline
            const status = document.querySelector('.inline-scanner-status');
            if (status) status.textContent = mode === 'cercano' ? 'Modo cercano: acércate y mantén estable' : 'Modo amplio: captura códigos grandes rápidamente';
        }
        
        // Función para forzar que el video se mantenga dentro del contenedor
        function forceVideoContainment() {
            const container = document.getElementById('inline-scanner-video');
            if (!container) return;
            
            // Buscar todos los elementos video dentro del contenedor
            const videos = container.querySelectorAll('video');
            videos.forEach(video => {
                video.style.width = '100%';
                video.style.height = '100%';
                video.style.objectFit = 'cover';
                video.style.borderRadius = '12px';
                video.style.maxWidth = '100%';
                video.style.maxHeight = '100%';
                video.style.overflow = 'hidden';
            });
            
            // Buscar todos los divs creados por Html5Qrcode
            const qrDivs = container.querySelectorAll('[id^="html5-qr-code-scanner-"]');
            qrDivs.forEach(div => {
                div.style.width = '100%';
                div.style.height = '100%';
                div.style.borderRadius = '12px';
                div.style.overflow = 'hidden';
                div.style.position = 'relative';
                
                // Aplicar estilos a videos dentro de estos divs
                const innerVideos = div.querySelectorAll('video');
                innerVideos.forEach(video => {
                    video.style.width = '100%';
                    video.style.height = '100%';
                    video.style.objectFit = 'cover';
                    video.style.borderRadius = '12px';
                    video.style.maxWidth = '100%';
                    video.style.maxHeight = '100%';
                    video.style.overflow = 'hidden';
                });
            });
            
            // Asegurar que el contenedor principal tenga overflow hidden
            container.style.overflow = 'hidden';
            
            // Limpieza: sin logs de containment
        }

        // Función para toggle linterna inline
        async function toggleInlineTorch() {
            if (!torchSupported || !html5QrCode) return;
            
            try {
                const video = document.getElementById('inline-scanner-video');
                if (video && video.srcObject) {
                    const track = video.srcObject.getVideoTracks()[0];
                    if (track && track.getCapabilities().torch) {
                        const currentSettings = track.getSettings();
                        await track.applyConstraints({
                            advanced: [{ torch: !currentSettings.torch }]
                        });
                    }
                }
            } catch (error) {
                console.log('Error toggleando linterna inline:', error);
            }
        }

        async function startBarcodeScanner() {
            if (isScanning) return;
            
            try {
                // Detectar capacidades del dispositivo antes de iniciar
                await detectDeviceCapabilities();
                
                // Solo teléfonos (pantalla estrecha y táctil) usan escáner inline; iPad/tablet usan modal
                const esTactil = (() => { try { return window.matchMedia('(pointer: coarse)').matches; } catch (_) { return /Mobi|Android|iPhone/i.test(navigator.userAgent); } })();
                const esMovil = esTactil && (window.innerWidth <= 768);
                if (esMovil) {
                    await startInlineBarcodeScanner();
                    return;
                }
                
                // Detectar soporte de linterna
                torchSupported = await detectTorchSupport();
                
                // Usar el cuadro de cámara unificado (escritorio)
                const cameraBox = document.getElementById('camera-box');
                const videoContainer = document.getElementById('scanner-video');
                const status = document.getElementById('scanner-status');
                
                // Mostrar el cuadro de cámara unificado
                cameraBox.classList.remove('hidden');
                
                // Actualizar estado
                status.textContent = `Iniciando cámara (${deviceCapabilities?.perfil || 'gama_media'})...`;
                status.title = 'Consejo: escanea con buena iluminación para evitar lecturas falsas.';
                
                // Mostrar/ocultar botón de linterna según soporte
                const btnTorch = document.getElementById('btn-torch');
                if (btnTorch) btnTorch.style.display = torchSupported ? 'inline-block' : 'none';
                
                // Crear un div contenedor para html5-qrcode sin reemplazar el video
                const scannerId = 'html5-qr-code-scanner-' + Date.now();
                const scannerDiv = document.createElement('div');
                scannerDiv.id = scannerId;
                scannerDiv.style.width = '100%';
                scannerDiv.style.height = '280px';
                scannerDiv.style.borderRadius = '8px';
                scannerDiv.style.overflow = 'hidden';
                scannerDiv.style.background = '#000';
                scannerDiv.style.position = 'relative';
                
                // Insertar el div después del video en lugar de reemplazarlo
                videoContainer.style.display = 'none'; // Ocultar el video original
                videoContainer.parentNode.insertBefore(scannerDiv, videoContainer.nextSibling);
                
                // Configurar html5-qrcode con configuración adaptativa
                html5QrCode = new Html5Qrcode(scannerId);
                const config = { 
                    fps: adaptiveConfig?.fps || 30, 
                    qrbox: function(viewfinderWidth, viewfinderHeight) {
                        // QRBox adaptativo que se ajusta según el tamaño del código detectado
                        return getAdaptiveQRBox(viewfinderWidth, viewfinderHeight, adaptiveDetection.lastCodeSize);
                    },
                    aspectRatio: 1.0,
                    disableFlip: true,
                    rememberLastUsedCamera: true,
                    supportedScanTypes: [Html5QrcodeScanType.SCAN_TYPE_CAMERA],
                    experimentalFeatures: { useBarCodeDetectorIfSupported: true }
                };
                
                isScanning = true;
                
                // Iniciar la cámara con compatibilidad universal - VERSIÓN CORREGIDA
                try {
                    // Constraints simplificados y compatibles
                    const constraints = {
                        video: {
                            facingMode: "environment",
                            width: { 
                                ideal: adaptiveConfig?.resolucion?.width || 1280, 
                                min: 320,
                                max: 1920
                            },
                            height: { 
                                ideal: adaptiveConfig?.resolucion?.height || 720, 
                                min: 240,
                                max: 1080
                            },
                            frameRate: { 
                                ideal: adaptiveConfig?.fps || 30, 
                                min: 10,
                                max: 60
                            }
                        }
                    };
                    
                    // Agregar autofocus continuo si está disponible
                    if (adaptiveConfig?.autofocus) {
                        constraints.video.focusMode = "continuous";
                        constraints.video.exposureMode = "continuous";
                        constraints.video.whiteBalanceMode = "continuous";
                    }
                    
                    // Agregar zoom si está disponible
                    if (adaptiveConfig?.zoom && adaptiveConfig.zoom > 1.0) {
                        constraints.video.zoom = { 
                            ideal: adaptiveConfig.zoom,
                            min: 1.0,
                            max: Math.min(5.0, adaptiveConfig.zoom * 2)
                        };
                    }
                    
                    // Optimizaciones específicas para Android gama baja
                    if (deviceCapabilities?.isAndroid && adaptiveConfig?.androidOptimizations) {
                        constraints.video.videoBitsPerSecond = adaptiveConfig.androidOptimizations.videoBitsPerSecond || { ideal: 500000, max: 1000000 };
                    }
                    
                    // Optimizaciones específicas para iPhone gama alta
                    if (deviceCapabilities?.isIOS && adaptiveConfig?.iosOptimizations) {
                        constraints.video.videoBitsPerSecond = { ideal: 4000000, max: 8000000 };
                    }
                    
                    await html5QrCode.start(
                        { facingMode: "environment" },
                        config,
                    (codigo, detalles) => {
                        // Procesamiento con debounce adaptativo y confirmación rápida
                        try {
                            const value = (codigo || '').trim();
                            if (value.length < 4) return;

                            const currentTime = Date.now();

                            // Registrar detección cruda para confirmación por frecuencia
                            registrarDeteccionParaConfirmacion(value, currentTime);

                            // Evitar lecturas repetidas según perfil de dispositivo
                            if (esCodigoRepetido(value, currentTime)) return;

                            // Confirmar lectura en ventana de tiempo
                            if (!esLecturaConfirmada(value, currentTime)) return;

                            // El bloqueo se gestiona dentro de onBarcodeFound para evitar doble procesamiento

                            // Registrar lectura confirmada
                            registrarCodigoLeido(value, currentTime);

                            // Feedback inmediato
                            playBeepSound();
                            if (typeof provideHapticFeedback === 'function') {
                                provideHapticFeedback();
                            }

                            // Overlay visual
                            const overlayId = 'detection-overlay';
                            showDetectionFeedback(overlayId, detalles);

                            // Procesamiento del código
                            onBarcodeFound(value);

                        } catch (error) {
                            console.log('Error en callback:', error);
                        }
                    },
                        (error) => {
                            // Frame sin detección - normal, no hacer nada
                        }
                    );
                    status.textContent = 'Cámara lista - Apunta al código';
                    
                    // Iniciar monitoreo de rendimiento
                    iniciarMonitoreoRendimiento();
                    
                    // Prevenir que la cámara se desactive por inactividad
                    prevenirDesactivacionCamara();

                    // Aplicar capacidades de cámara (autofocus continuo, zoom inicial) tras iniciar
                    try {
                        const scannerDiv = document.querySelector(`#${scannerId}`);
                        const videoEl = scannerDiv?.querySelector('video');
                        // Esperar a que el video tenga stream
                        const ensureTrack = async () => {
                            const maxWaitMs = 1500;
                            const start = performance.now();
                            while (performance.now() - start < maxWaitMs) {
                                const track = videoEl?.srcObject?.getVideoTracks?.()[0];
                                if (track) return track;
                                await new Promise(r => setTimeout(r, 50));
                            }
                            return null;
                        };
                        const track = await ensureTrack();
                        const caps = track?.getCapabilities?.();
                        if (track && caps) {
                            // Guardar referencia del track para control de linterna
                            currentVideoTrack = track;
                            const advanced = [];
                            // Autofocus continuo
                            if (caps.focusMode && caps.focusMode.includes('continuous')) {
                                advanced.push({ focusMode: 'continuous' });
                            }
                            // Frame rate objetivo
                            if (caps.frameRate) {
                                const targetFps = Math.min(caps.frameRate.max || 60, Math.max(caps.frameRate.min || 10, adaptiveConfig?.fps || 30));
                                advanced.push({ frameRate: targetFps });
                            }
                            // Zoom inicial
                            if (caps.zoom && adaptiveConfig?.zoom) {
                                const minZ = caps.zoom.min ?? 1;
                                const maxZ = caps.zoom.max ?? 5;
                                const initZoom = Math.max(minZ, Math.min(maxZ, adaptiveConfig.zoom));
                                advanced.push({ zoom: initZoom });
                            }
                            // Balance de blancos y exposición continuos
                            if (caps.whiteBalanceMode && caps.whiteBalanceMode.includes('continuous')) {
                                advanced.push({ whiteBalanceMode: 'continuous' });
                            }
                            if (caps.exposureMode && caps.exposureMode.includes('continuous')) {
                                advanced.push({ exposureMode: 'continuous' });
                            }
                            if (advanced.length > 0) {
                                track.applyConstraints({ advanced }).catch(() => {});
                            }
                        }
                    } catch (_) {}
                } catch (startError) {
                    console.error('Error al iniciar html5QrCode:', startError);
                    
                    // Intentar con configuración más simple
                    try {
                        // Limpieza: sin log informativo
                        await html5QrCode.start(
                            { facingMode: "environment" },
                            { 
                                fps: 15,
                                qrbox: { width: 250, height: 250 },
                                supportedScanTypes: [Html5QrcodeScanType.SCAN_TYPE_CAMERA],
                                experimentalFeatures: { useBarCodeDetectorIfSupported: true }
                            },
                            (codigo, detalles) => {
                                // Procesamiento simplificado
                                if (codigo && codigo.length > 3) {
                                    onBarcodeFound(codigo);
                                }
                            },
                            (error) => {
                                // Error silencioso
                            }
                        );
                        status.textContent = 'Cámara lista - Apunta al código';
                    } catch (fallbackError) {
                        console.error('Error en fallback:', fallbackError);
                        status.textContent = 'Error: No se pudo acceder a la cámara';
                        isScanning = false;
                        
                        // Limpiar el div creado si hay error
                        if (scannerDiv && scannerDiv.parentNode) {
                            scannerDiv.parentNode.removeChild(scannerDiv);
                        }
                        videoContainer.style.display = 'block';
                        // Intentar fallback de video nativo en escritorio
                        try {
                            await startDesktopFallbackVideo();
                        } catch (e) {
                            console.warn('Fallback de video nativo no disponible:', e);
                        }
                    }
                }
                
            } catch (error) {
                console.error('Error al acceder a la cámara:', error);
                isScanning = false;
                
                const status = document.getElementById('scanner-status');
                
                if (error.name === 'NotAllowedError') {
                    status.textContent = 'Permisos de cámara denegados';
                } else if (error.name === 'NotFoundError') {
                    status.textContent = 'No se encontró cámara';
                } else {
                    status.textContent = 'Error al iniciar cámara';
                }
                // Intentar fallback de video nativo en escritorio
                try {
                    await startDesktopFallbackVideo();
                } catch (e) {
                    console.warn('Fallback de video nativo no disponible tras error:', e);
                }
            }
        }

        function startScanning() {
            // Determinar qué video usar según el contexto
            let video;
                if (scannerTargetField === 'inventory-search' || scannerTargetField === 'new-product-code') {
                    video = document.getElementById('scanner-video');
                } else {
                    video = document.getElementById('scanner-video');
                }
            
            const canvas = document.createElement('canvas');
            const context = canvas.getContext('2d');
            
            scannerInterval = setInterval(() => {
                if (video.readyState === 4) {
                    canvas.width = video.videoWidth;
                    canvas.height = video.videoHeight;
                    context.drawImage(video, 0, 0);
                    
                    // Usar BarcodeDetector si está disponible
                    if ('BarcodeDetector' in window) {
                        const formats = ['code_128', 'code_39', 'ean_13', 'ean_8', 'upc_a', 'upc_e'];
                        detectWithSoftwareZoom(canvas, formats)
                            .then(async result => {
                                const barcodes = result?.detections || [];
                                if (barcodes.length > 0) {
                                    const d = barcodes[0];
                                    if (d.boundingBox) {
                                        const area = d.boundingBox.width * d.boundingBox.height;
                                        const total = canvas.width * canvas.height;
                                        const ratio = total > 0 ? (area / total) : 0;
                                        let size = 'medium';
                                        if (ratio < 0.015) size = 'small';
                                        else if (ratio > 0.08) size = 'large';
                                        adaptiveDetection.lastCodeSize = size;
                                    }
                                    const code = d.rawValue;
                                    onBarcodeFound(code);
                                } else {
                                    // Fallback Quagga
                                    const q = await detectWithQuagga(canvas);
                                    if (q && q.code) {
                                        adaptiveDetection.lastCodeSize = 'small';
                                        onBarcodeFound(q.code);
                                    }
                                }
                            })
                            .catch(err => {});
                    } else {
                        // Fallback básico
                        detectBarcodeSimple(context, canvas.width, canvas.height);
                    }
                }
            }, 100);
        }

        async function startDesktopFallbackVideo() {
            const video = document.getElementById('scanner-video');
            if (!video) {
                throw new Error('No se encontró elemento de video para escritorio');
            }
            try {
                const stream = await navigator.mediaDevices.getUserMedia({
                    video: { facingMode: 'environment' },
                    audio: false
                });
                video.srcObject = stream;
                await video.play();
                isScanning = true;
                startScanning();
                const status = document.getElementById('scanner-status');
                if (status) status.textContent = 'Cámara lista - Fallback activo';
            } catch (e) {
                console.error('No se pudo iniciar fallback de escritorio:', e);
                throw e;
            }
        }

        // Determinar campo objetivo por pantalla activa cuando no se estableció explícitamente
        function getActiveScannerTargetField() {
            try {
                const isPos = !document.getElementById('pos-screen')?.classList.contains('hidden');
                const isInventory = !document.getElementById('inventory-screen')?.classList.contains('hidden');
                const isSettings = !document.getElementById('settings-screen')?.classList.contains('hidden');
                if (isPos) return 'product-search';
                if (isInventory) {
                    if (document.getElementById('new-product-code')) return 'new-product-code';
                    return 'inventory-search';
                }
                if (isSettings) {
                    if (document.getElementById('promo-product-code')) return 'promo-product-code';
                }
            } catch (_) {}
            return 'product-search';
        }

        function onBarcodeFound(code) {
            const normalized = String(code || '').trim();
            if (!normalized) return;
            // Deduplicación por código y tiempo para impedir doble agregado
            const now = Date.now();
            if (lastProcessed.code === normalized && (now - lastProcessed.at) < 1500) {
                return;
            }

            // Evitar procesar más de una vez por sesión de escaneo
            if (scanProcessLock) return;
            scanProcessLock = true;
            lastProcessed = { code: normalized, at: now };

            if (html5QrCode && isScanning) {
                html5QrCode.stop().catch(() => {});
            }

            const targetField = scannerTargetField || getActiveScannerTargetField();
            const targetElement = document.getElementById(targetField);

            const isPosSearch = targetField === 'product-search';

            if (targetElement && !isPosSearch) {
                try {
                    targetElement.value = normalized;
                    targetElement.dispatchEvent(new Event('input', { bubbles: true }));
                    targetElement.dispatchEvent(new Event('change', { bubbles: true }));
                    try { targetElement.focus({ preventScroll: true }); } catch (_) { try { targetElement.focus(); } catch (_) {} }
                } catch (_) {}
            }

            if (isPosSearch) {
                const product = products.find(p => p.code === normalized || p.name.toLowerCase().includes(normalized.toLowerCase()));
                if (product) {
                    addProductToCart(product.code);
                } else {
                    // Dejar que el flujo de búsqueda maneje el aviso si el usuario teclea; aquí no duplicar mensajes
                }
            } else if (targetField === 'new-product-code') {
                showSuccess('Código escaneado', `Código: ${normalized}`, 2000);
            } else if (targetField === 'inventory-search') {
                searchInventory();
                showSuccess('Código escaneado', `Buscando: ${normalized}`, 2000);
            } else if (targetField === 'promo-product-code') {
                const product = products.find(p => p.code === normalized || p.name.toLowerCase().includes(normalized.toLowerCase()));
                if (product) {
                    showSuccess('Producto encontrado', `${product.name}`, 2000);
                } else {
                    const now = Date.now();
                    if (!(lastNotFound.code === normalized && (now - lastNotFound.at) < 2000)) {
                        showWarning('Producto no encontrado', `No se encontró código: ${normalized}`, 2500);
                        lastNotFound = { code: normalized, at: now };
                    }
                }
            }

            setTimeout(() => {
                closeBarcodeScanner();
            }, 100);
        }

        async function closeBarcodeScanner() {
            
            try {
                // Detener html5-qrcode si está activo
                if (html5QrCode && isScanning) {
                    // Limpieza: sin log informativo
                    await html5QrCode.stop();
                    html5QrCode = null;
                    isScanning = false;
                }
                // Detener intervalos de escaneo
                if (typeof scannerInterval !== 'undefined' && scannerInterval) {
                    clearInterval(scannerInterval);
                    scannerInterval = null;
                }
                
                // Limpiar monitoreo de rendimiento
                if (performanceInterval) {
                    clearInterval(performanceInterval);
                    performanceInterval = null;
                }
            } catch (error) {
                console.error('Error deteniendo escáner:', error);
            }

            // Liberar bloqueo para futuras sesiones
            scanProcessLock = false;
            // Resetear dedupe tras cerrar el escáner para próxima sesión
            lastProcessed = { code: null, at: 0 };
            
            // Cerrar escáner inline si existe
            const inlineScanner = document.getElementById('inline-scanner');
            if (inlineScanner) {
                inlineScanner.remove();
            }
            
            // Cerrar el cuadro de cámara unificado
            const cameraBox = document.getElementById('camera-box');
            
            if (cameraBox) {
                cameraBox.classList.add('hidden');
            } else {
                console.error('❌ No se encontró el cuadro de cámara!');
            }
            
            // Limpiar contenedores de video y divs de escáner
            const video = document.getElementById('scanner-video');
            
            // Remover todos los divs de escáner creados dinámicamente
            const scannerDivs = document.querySelectorAll('[id^="html5-qr-code-scanner-"]');
            scannerDivs.forEach(div => {
                if (div.parentNode) {
                    div.parentNode.removeChild(div);
                }
            });
            
            // Mostrar los elementos de video originales
            if (video) {
                video.style.display = 'block';
            }
            if (video) {
                video.innerHTML = '';
            }

            // Detener cualquier stream de cámara residual
            const videoIdsToStop = ['scanner-video', 'fallback-video'];
            videoIdsToStop.forEach(id => {
                const v = document.getElementById(id);
                const stream = v && v.srcObject;
                if (stream && typeof stream.getTracks === 'function') {
                    stream.getTracks().forEach(t => {
                        try { t.stop(); } catch (e) {}
                    });
                    v.srcObject = null;
                }
            });
            
            // Resetear campo objetivo y variables de linterna
            scannerTargetField = null;
            currentVideoTrack = null;
            torchEnabled = false;
            
            // Limpiar indicadores de confirmación
            const statusEl = document.getElementById('confirmation-status');
            if (statusEl) statusEl.style.display = 'none';
            
            // Limpiar buffer de detecciones
            detectionBuffer = [];
            
            // Limpieza: sin logs informativos
        }

        // ===== DASHBOARD EJECUTIVO =====
        function refreshDashboard() {
            updateKPIs();
            updateRealtimeCharts();
            updateTopProducts();
            updateRecentActivity();
            showSuccess('Dashboard actualizado', 'Los datos se han actualizado correctamente');
        }

        function updateKPIs() {
            const today = new Date().toDateString();
            const yesterday = new Date(Date.now() - 86400000).toDateString();
            
            // Ventas de hoy
            const salesToday = sales.filter(sale => new Date(sale.date).toDateString() === today);
            const salesYesterday = sales.filter(sale => new Date(sale.date).toDateString() === yesterday);
            
            // Ingresos de hoy
            const revenueToday = salesToday.reduce((sum, sale) => sum + sale.total, 0);
            const revenueYesterday = salesYesterday.reduce((sum, sale) => sum + sale.total, 0);
            
            // Clientes nuevos hoy
            const newCustomersToday = customers.filter(customer => 
                new Date(customer.createdAt || customer.date || Date.now()).toDateString() === today
            ).length;
            const newCustomersYesterday = customers.filter(customer => 
                new Date(customer.createdAt || customer.date || Date.now()).toDateString() === yesterday
            ).length;
            
            // Productos vendidos hoy
            const productsSoldToday = salesToday.reduce((sum, sale) => 
                sum + sale.items.reduce((itemSum, item) => itemSum + item.quantity, 0), 0
            );
            const productsSoldYesterday = salesYesterday.reduce((sum, sale) => 
                sum + sale.items.reduce((itemSum, item) => itemSum + item.quantity, 0), 0
            );
            
            // Actualizar KPIs
            document.getElementById('kpi-sales-today').textContent = salesToday.length;
            document.getElementById('kpi-revenue-today').textContent = formatCurrency(revenueToday);
            document.getElementById('kpi-new-customers').textContent = newCustomersToday;
            document.getElementById('kpi-products-sold').textContent = productsSoldToday;
            
            // Calcular y mostrar cambios porcentuales
            updateKPIChange('kpi-sales-change', salesToday.length, salesYesterday.length);
            updateKPIChange('kpi-revenue-change', revenueToday, revenueYesterday);
            updateKPIChange('kpi-customers-change', newCustomersToday, newCustomersYesterday);
            updateKPIChange('kpi-products-change', productsSoldToday, productsSoldYesterday);
        }

        function updateKPIChange(elementId, current, previous) {
            const element = document.getElementById(elementId);
            if (!element) return;
            
            let change = 0;
            let changeClass = 'neutral';
            let icon = 'fas fa-minus';
            
            if (previous > 0) {
                change = ((current - previous) / previous * 100).toFixed(1);
                if (change > 0) {
                    changeClass = 'positive';
                    icon = 'fas fa-arrow-up';
                } else if (change < 0) {
                    changeClass = 'negative';
                    icon = 'fas fa-arrow-down';
                }
            } else if (current > 0) {
                change = 100;
                changeClass = 'positive';
                icon = 'fas fa-arrow-up';
            }
            
            element.className = `kpi-change ${changeClass}`;
            element.innerHTML = `
                <i class="${icon}"></i>
                <span>${Math.abs(change)}% vs ayer</span>
            `;
        }

        // ===== OPTIMIZACIÓN DE GRÁFICOS =====
        class ChartOptimizer {
            static optimizeDataset(data, maxPoints = 100) {
                if (data.length <= maxPoints) return data;
                
                const step = Math.ceil(data.length / maxPoints);
                const optimized = [];
                
                for (let i = 0; i < data.length; i += step) {
                    const chunk = data.slice(i, i + step);
                    const avg = chunk.reduce((sum, val) => sum + (val.value || val), 0) / chunk.length;
                    optimized.push({
                        ...chunk[0],
                        value: avg,
                        originalCount: chunk.length
                    });
                }
                
                return optimized;
            }
            
            static createProgressiveChart(canvasId, data, options = {}) {
                const canvas = document.getElementById(canvasId);
                if (!canvas) return null;
                
                const ctx = canvas.getContext('2d');
                const optimizedData = this.optimizeDataset(data, options.maxPoints || 100);
                
                // Implementación básica de gráfico optimizado
                return {
                    data: optimizedData,
                    render: () => this.renderOptimizedChart(ctx, optimizedData, options),
                    update: (newData) => {
                        const newOptimized = this.optimizeDataset(newData, options.maxPoints || 100);
                        this.renderOptimizedChart(ctx, newOptimized, options);
                    }
                };
            }
            
            static renderOptimizedChart(ctx, data, options) {
                const { width, height } = ctx.canvas;
                ctx.clearRect(0, 0, width, height);
                
                if (data.length === 0) return;
                
                const maxValue = Math.max(...data.map(d => d.value || d));
                const stepX = width / (data.length - 1);
                const stepY = height / maxValue;
                
                ctx.beginPath();
                ctx.strokeStyle = options.color || '#3b82f6';
                ctx.lineWidth = 2;
                
                data.forEach((point, index) => {
                    const x = index * stepX;
                    const y = height - (point.value || point) * stepY;
                    
                    if (index === 0) {
                        ctx.moveTo(x, y);
                    } else {
                        ctx.lineTo(x, y);
                    }
                });
                
                ctx.stroke();
            }
        }

        function updateRealtimeCharts() {
            const today = new Date().toDateString();
            const salesData = sales
                .filter(sale => new Date(sale.date).toDateString() === today)
                .map((sale, index) => ({
                    time: new Date(sale.date).getHours(),
                    value: sale.total
                }));
            
            // Crear gráfico optimizado para ventas en tiempo real
            const chart = ChartOptimizer.createProgressiveChart('realtime-sales-chart', salesData, {
                maxPoints: 50,
                color: '#10b981'
            });
            
            if (chart) {
                chart.render();
            }
        }

        function updateTopProducts() {
            const today = new Date().toDateString();
            const salesToday = sales.filter(sale => new Date(sale.date).toDateString() === today);
            
            // Contar productos vendidos
            const productCount = {};
            salesToday.forEach(sale => {
                sale.items.forEach(item => {
                    if (productCount[item.code]) {
                        productCount[item.code].quantity += item.quantity;
                    } else {
                        productCount[item.code] = {
                            name: item.name,
                            quantity: item.quantity,
                            revenue: item.price * item.quantity
                        };
                    }
                });
            });
            
            // Ordenar por cantidad vendida
            const topProducts = Object.entries(productCount)
                .sort(([,a], [,b]) => b.quantity - a.quantity)
                .slice(0, 5);
            
            const container = document.getElementById('top-products-today');
            if (container) {
                container.innerHTML = topProducts.length > 0 ? 
                    topProducts.map(([code, data], index) => `
                        <div class="top-product-item">
                            <div class="product-rank">${index + 1}</div>
                            <div class="product-info">
                                <div class="product-name">${data.name}</div>
                                <div class="product-stats">${data.quantity} vendidos • ${formatCurrency(data.revenue)}</div>
                            </div>
                        </div>
                    `).join('') :
                    '<div class="empty-state">No hay ventas hoy</div>';
            }
        }

        function updateRecentActivity() {
            const recentSales = sales
                .sort((a, b) => new Date(b.date) - new Date(a.date))
                .slice(0, 10);
            
            const container = document.getElementById('recent-activity');
            if (container) {
                container.innerHTML = recentSales.length > 0 ?
                    recentSales.map(sale => `
                        <div class="activity-item">
                            <div class="activity-icon">
                                <i class="fas fa-shopping-cart"></i>
                            </div>
                            <div class="activity-info">
                                <div class="activity-title">Venta #${sale.id}</div>
                                <div class="activity-details">
                                    ${formatCurrency(sale.total)} • ${formatTimeHM(sale.date)}
                                </div>
                            </div>
                        </div>
                    `).join('') :
                    '<div class="empty-state">No hay actividad reciente</div>';
            }
        }

        // Funciones de autenticación
        window._login_deprecated = async function() {
            const accountInput = document.getElementById('account-id');
            const accountIdInput = accountInput ? accountInput.value.trim() : '';
            const username = document.getElementById('username').value.trim();
            const password = document.getElementById('password').value;

            if (!username || !password || !accountIdInput) {
                showToast('error', 'Error', 'Por favor ingresa número de cuenta, usuario y contraseña');
                return;
            }

            const loginBtn = document.querySelector('#login-screen button[type="submit"]');
            const originalBtnText = loginBtn ? loginBtn.innerHTML : 'Ingresar';
            if (loginBtn) {
                loginBtn.disabled = true;
                loginBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Verificando...';
            }

            try {
                let authenticatedUser = null;
                let targetAccountId = accountIdInput;
                let serverAuthSuccess = false;

                // 1. Intentar autenticación remota (Obligatoria)
                {
                    try {
                        const apiBase = window.API_BASE;
                        // Usar fetch directo para controlar headers específicamente para login
                        const res = await fetch(`${apiBase}/login`, {
                            method: 'POST',
                            headers: {
                                'Content-Type': 'application/json',
                                // Si no se especifica cuenta, enviamos 'default' pero el servidor
                                // buscará globalmente si no encuentra en default
                                'X-Account-ID': targetAccountId 
                            },
                            body: JSON.stringify({ username, password })
                        });

                        if (res.ok) {
                            const data = await res.json();
                            if (data.success) {
                                authenticatedUser = data.user;
                                targetAccountId = data.account_id; // El servidor nos dice dónde está el usuario
                                serverAuthSuccess = true;
                                if (localStorage.getItem('pos_force_local') !== '1') window.USE_API = true;
                                if (data.token) {
                                    localStorage.setItem('POS_SESSION_TOKEN', data.token);
                                    window.POS_SESSION_TOKEN = data.token;
                                }
                            }
                        } else if (res.status === 401) {
                            const errData = await res.json().catch(() => ({}));
                            throw new Error(errData.message || 'Usuario o contraseña incorrectos');
                        } else {
                            const errText = await res.text().catch(() => '');
                            throw new Error(`Error del servidor (${res.status}): ${errText}`);
                        }
                    } catch (e) {
                        console.error("Error en login remoto:", e);
                        throw e;
                    }
                }

                // Sin fallback local: solo servidor

                if (!authenticatedUser) {
                    throw new Error('Usuario no encontrado o contraseña incorrecta');
                }

                // 3. Establecer sesión
                const user = authenticatedUser;
                const status = user.status || 'activo';
                if (status !== 'activo' && status !== 'active') {
                    throw new Error(status === 'deshabilitado' ? 'Perfil deshabilitado' : 'Perfil cerrado');
                }

                // Establecer contexto global
                window.POS_ACCOUNT_ID = targetAccountId;
                localStorage.setItem('POS_ACCOUNT_ID', targetAccountId);
                currentUser = { ...user, account: targetAccountId, store: user.store || 'principal' };
                window.currentUser = currentUser;
                localStorage.setItem('POS_CURRENT_USER', JSON.stringify(currentUser));
                
                // Actualizar users array global con los de esta cuenta si es posible
                if (window.USE_API && serverAuthSuccess) {
                    // Only sync users if admin to avoid 403 errors
                    if (user.role === 'admin' || user.role === 'super_admin') {
                        // Background fetch de usuarios de la cuenta
                        window.apiGet('/users').then(fetchedUsers => {
                            if (Array.isArray(fetchedUsers)) {
                                users = fetchedUsers;
                                localStorage.setItem(`pos_users_${targetAccountId}`, JSON.stringify(users));
                            }
                        }).catch(() => {});
                    }
                } else if (!serverAuthSuccess) {
                     // Si es login local, asegurar que 'users' tenga los datos correctos
                     const key = `pos_users_${targetAccountId}`;
                     const localUsers = JSON.parse(localStorage.getItem(key) || '[]');
                     if (localUsers.length > 0) users = localUsers;
                }

                // Recargar datos
                loadFromLocalStorage();
                updateAccountDebugInfo();

                // UI setup
                document.getElementById('login-error').textContent = '';
                try { if (document.activeElement) document.activeElement.blur(); } catch (_) {}
                document.getElementById('sidebar').classList.remove('hidden');
                showScreen('pos-screen');
                
                // Inicializar UI components
                updateSettingsUI();
                updateCashRegisterUI();
                updateEmployeeSelect();
                updateAttendanceUI();
                updateDiscountsList();
                updateRoleBadges();
                checkAdminFeatures();
                // Mostrar notificaciones pendientes si el usuario es admin
                showAdminNotificationsIfAny();
                
                // Aplicar configuración de apariencia
                applyAppearanceSettings();
                try { syncFetchProductsAndReplace(); } catch (_) {}
                try { window.apiGet('/auth/me'); } catch (_) {}
                
                showToast('success', 'Bienvenido', `Hola ${user.name || user.username}!`);

            } catch (error) {
                // DEBUG: Alert for immediate visibility
                alert(`Error al conectar: ${error.message}\nIntentando conectar a: ${window.API_BASE}`);
                const errorEl = document.getElementById('login-error');
                if (errorEl) errorEl.textContent = error.message;
                showToast('error', 'Error de acceso', error.message);
            } finally {
                if (loginBtn) {
                    loginBtn.disabled = false;
                    loginBtn.innerHTML = originalBtnText;
                }
            }
        }

        function logout() {
            currentUser = null;
            window.currentUser = null;
            localStorage.removeItem('POS_CURRENT_USER');
            localStorage.removeItem('POS_SESSION_TOKEN');
            window.POS_SESSION_TOKEN = null;
            window.POS_ACCOUNT_ID = 'default';
            localStorage.removeItem('POS_ACCOUNT_ID');
            document.getElementById('sidebar').classList.add('hidden');
            currentCart = [];
            showScreen('login-screen');
            document.querySelectorAll('.sidebar button').forEach(btn => btn.classList.remove('active'));
        }

        // Funciones de navegación
        // Detección de dispositivo táctil (móvil/tablet)
        function isTouchDevice() {
            try {
                // navigator.maxTouchPoints > 0 detecta pantallas táctiles de Windows
                // any-pointer: coarse detecta si CUALQUIER puntero es táctil (incluso si también hay mouse)
                return navigator.maxTouchPoints > 0 ||
                       window.matchMedia('(any-pointer: coarse)').matches ||
                       window.matchMedia('(pointer: coarse)').matches ||
                       /Mobi|Android|iPad|iPhone/i.test(navigator.userAgent);
            } catch (_) {
                return navigator.maxTouchPoints > 0 || /Mobi|Android|iPad|iPhone/i.test(navigator.userAgent);
            }
        }

        function showScreen(screenId) {
            
            // Cerrar el escáner si está abierto al cambiar de pantalla
            if (isScanning) {
                forceCloseScanner();
            }

            // Permitir acceso a "Ingreso a personal" para usuarios locales; otras acciones permanecen restringidas por UI
            
            document.querySelectorAll('#login-screen, #pos-screen, #bar-screen, #inventory-screen, #cash-control-screen, #expenses-screen, #reports-screen, #staff-screen, #settings-screen, #utilities-screen, #admin-screen').forEach(el => {
                el.classList.add('hidden');
            });
            
            const targetScreen = document.getElementById(screenId);
            if (targetScreen) {
                targetScreen.classList.remove('hidden');
                // Animación de entrada: slide-up + fade
                targetScreen.classList.remove('screen-enter');
                void targetScreen.offsetWidth; // forzar reflow para reiniciar animación
                targetScreen.classList.add('screen-enter');
                setTimeout(() => { try { targetScreen.classList.remove('screen-enter'); } catch (_) {} }, 280);
                // Marcar estado de login para ajustar layout en iPad vertical sin invadir
                try { document.body.classList.toggle('login-active', screenId === 'login-screen'); } catch (_) {}
                try { updateRoleBadges(); } catch (_) {}
            } else {
                console.error('No se encontró la pantalla:', screenId);
            }

            document.querySelectorAll('.sidebar button').forEach(btn => btn.classList.remove('active'));

            // Animación del botón del menú: press + ripple + icon pop
            const _sidebarBtnMap = {
                'pos-screen': 'pos-btn',
                'inventory-screen': 'inventory-btn',
                'bar-screen': 'bar-btn',
                'cash-control-screen': 'cash-control-btn',
                'staff-screen': 'staff-btn',
                'utilities-screen': 'utilities-btn',
                'settings-screen': 'settings-btn',
                'admin-screen': 'admin-btn',
            };
            try {
                const activeBtn = document.getElementById(_sidebarBtnMap[screenId]);
                if (activeBtn) {
                    // Press bounce
                    activeBtn.classList.remove('btn-pressed');
                    void activeBtn.offsetWidth;
                    activeBtn.classList.add('btn-pressed');
                    setTimeout(() => { try { activeBtn.classList.remove('btn-pressed'); } catch (_) {} }, 280);
                    // Ripple
                    const ripple = document.createElement('span');
                    ripple.className = 'sidebar-ripple';
                    activeBtn.appendChild(ripple);
                    setTimeout(() => { try { ripple.remove(); } catch (_) {} }, 550);
                }
            } catch (_) {}
            if (screenId === 'pos-screen') document.getElementById('pos-btn').classList.add('active');
            if (screenId === 'bar-screen') {
                const barBtn = document.getElementById('bar-btn');
                if (barBtn) barBtn.classList.add('active');
                renderBarTablesGrid();
            }
            if (screenId === 'inventory-screen') document.getElementById('inventory-btn').classList.add('active');
            if (screenId === 'cash-control-screen') document.getElementById('cash-control-btn').classList.add('active');
            if (screenId === 'expenses-screen') {
                const expensesBtn = document.getElementById('expenses-btn');
                if (expensesBtn) expensesBtn.classList.add('active');
            }
            if (screenId === 'reports-screen') {
                const reportsBtn = document.getElementById('reports-btn');
                if (reportsBtn) reportsBtn.classList.add('active');
            }
            if (screenId === 'utilities-screen') document.getElementById('utilities-btn').classList.add('active');
            if (screenId === 'staff-screen') {
                const staffBtn = document.getElementById('staff-btn');
                if (staffBtn) staffBtn.classList.add('active');
            }
            if (screenId === 'settings-screen') document.getElementById('settings-btn').classList.add('active');
            
            // Solo recargar localStorage si los datos tienen más de 30s de antigüedad
            if (Date.now() - _lastLocalStorageLoad > 30000) loadFromLocalStorage();

            if (screenId === 'inventory-screen') {
                // Solo sincronizar productos si el último sync fue hace más de 45s
                if (Date.now() - _lastProductSyncTime > 45000) {
                    try { syncFetchProductsAndReplace().then(() => { _lastProductSyncTime = Date.now(); }).catch(() => {}); } catch (_) {}
                }
                // Sincronizar tabs con configuración actual
                _applyInventoryTabsUI();
                updateInventoryTable();
                updateInventoryForm();
                if (inventoryActiveTab === 'productos') populateNewProductInsumoSelect();
                updateInventoryCategorySelect();
                try {
                    const catSel = document.getElementById('new-product-category');
                    if (catSel && !catSel.__bound) {
                        catSel.addEventListener('change', handleInventoryCategoryChange);
                        catSel.addEventListener('input', handleInventoryCategoryChange);
                        catSel.__bound = true;
                    }
                } catch (_) {}
                try {
                    const chk = document.getElementById('new-product-is-component');
                    if (chk && !chk.__bound) {
                        chk.addEventListener('change', () => {
                            try { updateInventoryForm(); } catch (_) {}
                        });
                        chk.__bound = true;
                    }
                } catch (_) {}
            } else if (screenId === 'pos-screen') {
                // Solo sincronizar si el último sync fue hace más de 45s
                if (Date.now() - _lastProductSyncTime > 45000) {
                    try { syncFetchProductsAndReplace().then(() => { _lastProductSyncTime = Date.now(); }).catch(() => {}); } catch (_) {}
                }
                // Poblar/actualizar dropdown de empleados
                try { populateEmployeeDropdown(); } catch (_) {}
                try {
                    const titleEl = document.querySelector('#pos-screen .header-title h1');
                    const brand = (settings && settings.storeName) ? String(settings.storeName).trim() : 'TecnologyMaps';
                    if (titleEl) titleEl.innerHTML = `<span class="brand-name">${brand}</span> <span>Ventas</span>`;
                } catch (_) {}
                updateProductsGrid();
                updateCartTable();
                updateCategoryFilter();
                try {
                    if (!window.__posCategoryOrientHook) {
                        const refreshCategories = () => { updateCategoryFilter(); };
                        window.addEventListener('orientationchange', refreshCategories, { passive: true });
                        window.addEventListener('resize', refreshCategories, { passive: true });
                        window.__posCategoryOrientHook = refreshCategories;
                    }
                } catch (_) {}
                // Evitar abrir el teclado en móvil/tablet al entrar a POS
                const ps = document.getElementById('product-search');
                if (ps && !isTouchDevice()) {
                    try { ps.focus({ preventScroll: true }); } catch (_) { try { ps.focus(); } catch (_) {} }
                }
            } else if (screenId === 'cash-control-screen') {
                updateCashRegisterUI();
                updateAdminMetrics();
            } else if (screenId === 'expenses-screen') {
                updateExpensesList();
                updateLoansList();
                updateAttendanceList();
            } else if (screenId === 'reports-screen') {
                updateReports();
            } else if (screenId === 'staff-screen') {
                updateStaffAttendanceScreen();
                syncFetchEmployees(); // Forzar actualización de empleados al entrar
            } else if (screenId === 'settings-screen') {
                try { displayMovements(); } catch (_) {}
                try { syncFetchStockMovementsFromServer({ force: true }).then(() => { try { displayMovements(); } catch (_) {} }).catch(() => {}); } catch (_) {}
                updateDiscountsList();
            } else if (screenId === 'utilities-screen') {
                syncFetchEmployees(); // Forzar actualización de empleados al entrar
                if (typeof syncFetchAttendance === 'function') syncFetchAttendance(); // Fetch attendance for admin reports
                try { displayMovements(); } catch (_) {}
                try { syncFetchStockMovementsFromServer({ force: true }).then(() => { try { displayMovements(); } catch (_) {} }).catch(() => {}); } catch (_) {}

                // Asegurar que las tarjetas de utilidades estén visibles
                const grid = document.querySelector('.utilities-cards-grid');
                if (grid) grid.classList.remove('hidden');

                // Mostrar tarjeta de crear perfil solo para super admin
                const createProfileCard = document.getElementById('create-profile-card');
                if (createProfileCard) {
                    // Verificar si es super admin (role 'super_admin' o usuario 'andres')
                    if (currentUser && (currentUser.role === 'super_admin' || currentUser.username === 'andres')) {
                        createProfileCard.style.display = 'flex';
                    } else {
                        createProfileCard.style.display = 'none';
                    }
                }

                // Ocultar modal si estuviera abierto
                const modal = document.getElementById('utility-modal');
                if (modal) {
                    modal.classList.remove('open');
                    modal.classList.add('hidden');
                }
            }
            
            // Verificar características de administrador
            checkAdminFeatures();
            
            // Mostrar sidebar solo si no es la pantalla de login
            if (screenId !== 'login-screen') {
                document.getElementById('sidebar').classList.remove('hidden');
                // Actualizar visibilidad del botón de menú móvil según estado y tamaño
                updateMobileMenuButtonVisibility();
            } else {
                document.getElementById('sidebar').classList.add('hidden');
                document.getElementById('mobile-menu-btn').classList.add('hidden');
            }
            
            // Cerrar el menú principal si está abierto (incluye iPad en vertical)
            const sidebar = document.getElementById('sidebar');
            const overlay = document.getElementById('mobile-overlay');
            const isMenuOpen = !!(sidebar && sidebar.classList.contains('open'));
            const isOverlayVisible = !!(overlay && !overlay.classList.contains('hidden'));
            if (isMenuOpen || isOverlayVisible) {
                closeMobileMenu();
            }
        }

        function toggleMobileMenu() {
            const sidebar = document.getElementById('sidebar');
            const overlay = document.getElementById('mobile-overlay');
            const mobileBtn = document.getElementById('mobile-menu-btn');

            // Press animation en el hamburger antes de ocultarlo
            try {
                mobileBtn.classList.add('tapped');
                setTimeout(() => { try { mobileBtn.classList.remove('tapped'); } catch (_) {} }, 300);
            } catch (_) {}

            // Reiniciar animación stagger de botones (para que se vea cada vez que abre)
            const isOpening = !sidebar.classList.contains('open');
            if (isOpening) {
                try {
                    sidebar.querySelectorAll('button').forEach(btn => {
                        btn.style.animation = 'none';
                        void btn.offsetWidth; // forzar reflow
                        btn.style.animation = '';
                    });
                } catch (_) {}
            }

            // Ocultar de inmediato para evitar parpadeo al abrir
            mobileBtn.classList.add('hidden');
            // Alternar estado del menú
            sidebar.classList.toggle('open');
            overlay.classList.toggle('hidden');
            // Bloquear scroll del body cuando el menú está abierto (móvil y iPad)
            if (sidebar.classList.contains('open')) {
                document.body.classList.add('no-scroll');
                document.body.classList.add('menu-open');
                // Ajustar overlay para no cubrir el área del sidebar
                try {
                    const recalcOverlayBounds = () => {
                        // Medir ancho real del sidebar con varias fuentes para robustez en iOS
                        const rect = sidebar.getBoundingClientRect();
                        const offsetW = sidebar.offsetWidth || 0;
                        const computedW = parseFloat(getComputedStyle(sidebar).width) || 0;
                        let sidebarWidth = Math.max(rect.width || 0, offsetW, computedW);
                        if (!sidebarWidth || sidebarWidth < 50) {
                            // Fallback: clamped por viewport en móviles
                            sidebarWidth = Math.min(Math.max(window.innerWidth * 0.28, 180), 320);
                        }
                        overlay.style.left = sidebarWidth + 'px';
                        overlay.style.width = `calc(100% - ${sidebarWidth}px)`;
                        overlay.style.pointerEvents = 'auto';
                        // Asegurar stacking correcto: el sidebar por encima del overlay
                        overlay.style.zIndex = '998';
                        sidebar.style.zIndex = '2000';
                        // Ajustar altura a viewport visible en iOS
                        overlay.style.height = window.innerHeight + 'px';
                    };
                    // Recalcular inmediatamente, en el próximo frame y tras la transición
                    recalcOverlayBounds();
                    requestAnimationFrame(recalcOverlayBounds);
                    setTimeout(recalcOverlayBounds, 350);
                    // Recalcular en cambios de tamaño u orientación mientras esté abierto
                    const onResize = () => { if (sidebar.classList.contains('open')) recalcOverlayBounds(); };
                    window.addEventListener('resize', onResize, { passive: true });
                    window.addEventListener('orientationchange', onResize, { passive: true });
                    // Guardar para poder limpiar al cerrar
                    overlay.__overlayResizeHandler = onResize;
                } catch (_) {}
            } else {
                document.body.classList.remove('no-scroll');
                document.body.classList.remove('menu-open');
                // Restaurar overlay completo
                try {
                    overlay.style.left = '0px';
                    overlay.style.width = '100%';
                    overlay.style.pointerEvents = 'none';
                    overlay.style.height = '';
                    // Restaurar z-index por defecto
                    overlay.style.zIndex = '';
                    sidebar.style.zIndex = '';
                    // Limpiar listeners de resize/orientation si existen
                    if (overlay.__overlayResizeHandler) {
                        window.removeEventListener('resize', overlay.__overlayResizeHandler);
                        window.removeEventListener('orientationchange', overlay.__overlayResizeHandler);
                        overlay.__overlayResizeHandler = null;
                    }
                } catch (_) {}
            }
            // Ajustar visibilidad según estado final
            if (sidebar.classList.contains('open')) {
                mobileBtn.classList.add('hidden');
            } else {
                mobileBtn.classList.remove('hidden');
            }
        }

        function closeMobileMenu() {
            const sidebar = document.getElementById('sidebar');
            const overlay = document.getElementById('mobile-overlay');
            const mobileBtn = document.getElementById('mobile-menu-btn');
            sidebar.classList.remove('open');
            overlay.classList.add('hidden');
            document.body.classList.remove('no-scroll');
            document.body.classList.remove('menu-open');
            // Restaurar overlay completo y sin captura de eventos
            try {
                overlay.style.left = '0px';
                overlay.style.width = '100%';
                overlay.style.pointerEvents = 'none';
            } catch (_) {}
            // Al cerrar, volver a mostrar el botón en dispositivos no escritorio
            mobileBtn.classList.remove('hidden');
            updateMobileMenuButtonVisibility();
        }

        // Helper: actualizar visibilidad del botón del menú móvil en todas las plataformas
        function updateMobileMenuButtonVisibility() {
            const sidebar = document.getElementById('sidebar');
            const mobileBtn = document.getElementById('mobile-menu-btn');
            if (!sidebar || !mobileBtn) return;
            // Override de pruebas por query param
            try {
                const params = new URLSearchParams(window.location.search);
                const forceMobile = params.get('forceMobile') === '1';
                const forceTablet = params.get('forceTablet') === '1';
                if (forceMobile || forceTablet) {
                    if (sidebar.classList.contains('open')) {
                        mobileBtn.classList.add('hidden');
                    } else {
                        mobileBtn.classList.remove('hidden');
                    }
                    return;
                }
            } catch (_) {}
            let isCoarse = false;
            try { isCoarse = window.matchMedia('(pointer: coarse)').matches; } catch (_) { isCoarse = /Mobi|Android|iPad|iPhone/i.test(navigator.userAgent); }
            const isMobile = isCoarse && window.innerWidth < 768;
            const isTablet = isCoarse && window.innerWidth >= 768;
            // Mostrar botón en dispositivos táctiles (móvil y tablet)
            if (isMobile || isTablet) {
                if (sidebar.classList.contains('open')) {
                    mobileBtn.classList.add('hidden');
                } else {
                    mobileBtn.classList.remove('hidden');
                }
            } else {
                // En escritorio ocultar el botón
                mobileBtn.classList.add('hidden');
            }
        }

        // Detección de OS y tipo de dispositivo
        function detectOS() {
            const ua = navigator.userAgent || navigator.vendor || window.opera;
            const platform = navigator.platform || '';
            const maxTP = navigator.maxTouchPoints || 0;
            if (/android/i.test(ua)) return 'android';
            // Detectar iPadOS (se identifica como Mac en algunos casos)
            if (/iPad|iPhone|iPod/i.test(ua) || (platform === 'MacIntel' && maxTP > 1)) return 'ios';
            if (/Win/i.test(platform) || /Windows/i.test(ua)) return 'windows';
            if (/Mac/i.test(platform) || /Macintosh/i.test(ua)) return 'macos';
            if (/Linux/i.test(platform) || /Linux/i.test(ua)) return 'linux';
            return 'unknown';
        }

        // Override de dispositivo vía query param para pruebas: ?forceMobile=1 o ?forceTablet=1
        function getDeviceOverride() {
            try {
                const params = new URLSearchParams(window.location.search);
                if (params.get('forceMobile') === '1') return 'mobile';
                if (params.get('forceTablet') === '1') return 'tablet';
            } catch (_) {}
            return null;
        }

        function detectDeviceType() {
            const override = getDeviceOverride();
            if (override) return override;
            const os = detectOS();
            if (os === 'android' || os === 'ios') {
                return window.innerWidth < 768 ? 'mobile' : 'tablet';
            }
            // Para Windows/macOS/Linux tratamos como escritorio
            return 'desktop';
        }

        function applyDeviceLayout() {
            const os = detectOS();
            const override = getDeviceOverride();
            const type = override || detectDeviceType();
            const body = document.body;
            // Limpiar clases previas
            body.classList.remove('os-android','os-ios','os-windows','os-macos','os-linux','device-mobile','device-tablet','device-desktop','os-desktop');
            // Asignar clases de OS
            if (!override) {
                if (os === 'android') body.classList.add('os-android');
                else if (os === 'ios') body.classList.add('os-ios');
                else if (os === 'windows') body.classList.add('os-windows','os-desktop');
                else if (os === 'macos') body.classList.add('os-macos','os-desktop');
                else if (os === 'linux') body.classList.add('os-linux','os-desktop');
            } else {
                // Evitar os-desktop para que CSS de móvil se muestre durante pruebas
                body.classList.add('os-debug');
            }
            // Tipo de dispositivo
            if (type === 'mobile') body.classList.add('device-mobile');
            else if (type === 'tablet') body.classList.add('device-tablet');
            else body.classList.add('device-desktop');

            // Ajustes de menú según tipo
            const sidebar = document.getElementById('sidebar');
            const overlay = document.getElementById('mobile-overlay');
            const mobileBtn = document.getElementById('mobile-menu-btn');
            if (sidebar && overlay && mobileBtn) {
                if (type === 'mobile') {
                    // Menú cerrado por defecto, botón visible gestionado por updateMobileMenuButtonVisibility
                    sidebar.classList.remove('open');
                    overlay.classList.add('hidden');
                    document.body.classList.remove('no-scroll');
                } else {
                    // Tablet/escritorio: menú fijo sin overlay
                    sidebar.classList.remove('open');
                    overlay.classList.add('hidden');
                    document.body.classList.remove('no-scroll');
                }
                updateMobileMenuButtonVisibility();
            }
        }

        // Mantener consistente al cambiar tamaño de ventana (navegadores y celulares)
        window.addEventListener('resize', updateMobileMenuButtonVisibility);
        window.addEventListener('resize', applyDeviceLayout);

        // === Botón flotante "Subir al inicio" ===
        (function initScrollTopBtn() {
            const btn = document.getElementById('scroll-top-btn');
            if (!btn) return;
            function updateScrollBtn() {
                const posScreen = document.getElementById('pos-screen');
                const posVisible = posScreen && !posScreen.classList.contains('hidden');
                if (posVisible && window.scrollY > 300) {
                    btn.classList.add('visible');
                } else {
                    btn.classList.remove('visible');
                }
            }
            window.addEventListener('scroll', updateScrollBtn, { passive: true });
        })();

        window.scrollToTopPOS = function() {
            try {
                window.scrollTo({ top: 0, behavior: 'smooth' });
            } catch (_) {
                window.scrollTo(0, 0);
            }
        };

        function switchTab(tabId) {
            document.querySelectorAll('.tab').forEach(tab => tab.classList.remove('active'));
            document.querySelectorAll('.tab-content').forEach(content => content.classList.remove('active'));
            
            document.querySelector(`.tab[onclick="switchTab('${tabId}')"]`).classList.add('active');
            document.getElementById(tabId).classList.add('active');
            
            if (tabId === 'sales-tab') updateSalesCharts();
            if (tabId === 'products-tab') updateProductsCharts();
            if (tabId === 'metrics-tab') updateMetrics();
        }

        function switchSettingsTab(tabId) {
            document.querySelectorAll('.tab').forEach(tab => tab.classList.remove('active'));
            document.querySelectorAll('.tab-content').forEach(content => content.classList.remove('active'));
            
            document.getElementById(tabId).classList.add('active');
            document.querySelector(`.tab[onclick="switchSettingsTab('${tabId}')"]`).classList.add('active');
        }

        // Funciones del POS

        // Actualiza solo el stock visible en las tarjetas ya renderizadas (sin borrar el grid)
        // Usado al agregar producto con receta para evitar el parpadeo de redibujo completo
        function updateRecipeStockInGrid() {
            try {
                const grid = document.getElementById('products-grid');
                if (!grid) return;
                const cards = grid.querySelectorAll('.product-card[data-code]');
                cards.forEach(card => {
                    const code = card.dataset.code;
                    const product = _gridFullList.find(p => p.code === code);
                    if (!product) return;
                    const hasRecipeCard = settings.recipesEnabled && !product.isComponent && Array.isArray(product.recipe) && product.recipe.length > 0;
                    const isHelCard = settings.heladeriaEnabled && Array.isArray(product.heladeriaStructure) && product.heladeriaStructure.length > 0;
                    if (!hasRecipeCard && !isHelCard) return;
                    const available = isHelCard
                        ? computeHeladeriaAvailableStock(product)
                        : computeProductAvailableStockAfterCart(product);
                    const stockEl = card.querySelector('.product-stock');
                    if (stockEl) stockEl.textContent = isHelCard ? `🍦 ${available} disponibles` : `${available} disponibles`;
                    const btn = card.querySelector('button');
                    if (btn) btn.disabled = available <= 0;
                    card.style.opacity = available <= 0 ? '0.45' : '';
                });
            } catch (_) {}
        }

        // --- Lazy loading para products grid (evita crash de memoria en iOS) ---
        const GRID_PAGE_SIZE = 48; // Múltiplo de 2,3,4 columnas
        let _gridFullList = [];   // Lista completa actual
        let _gridRendered = 0;    // Cuántos están en el DOM
        let _gridDiscountMap = new Map();

        // Rastrear dirección del scroll: solo cargar más al bajar
        let _gridScrollDown = true;
        let _gridLastScrollY = window.scrollY || 0;
        window.addEventListener('scroll', function() {
            const cur = window.scrollY;
            _gridScrollDown = cur >= _gridLastScrollY;
            _gridLastScrollY = cur;
        }, { passive: true });

        function _buildProductCardHTML(product) {
            const discount = _gridDiscountMap.get(product.code);
            let priceDisplay = formatCurrency(product.price);
            if (discount) {
                const discountedPrice = product.price * (1 - discount.percentage / 100);
                priceDisplay = `<span style="text-decoration:line-through;color:#999;">${formatCurrency(product.price)}</span> <span style="color:#e74c3c;">${formatCurrency(discountedPrice)}</span> <span class="discount-badge">-${discount.percentage}%</span>`;
            }
            const hasRecipeGrid = settings.recipesEnabled && !product.isComponent && Array.isArray(product.recipe) && product.recipe.length > 0;
            const isHeladeriaProduct = settings.heladeriaEnabled && Array.isArray(product.heladeriaStructure) && product.heladeriaStructure.length > 0;
            const heladeriaStock = isHeladeriaProduct ? computeHeladeriaAvailableStock(product) : 0;
            const stockDisplayGrid = product.variablePrice
                ? `<span style="font-size:1.1em;">∞</span> disponibles`
                : isHeladeriaProduct
                    ? (heladeriaStock > 0 ? `🍦 ${heladeriaStock} disponibles` : `<span style="color:#e74c3c;">Sin ingredientes</span>`)
                    : hasRecipeGrid
                        ? `${computeProductAvailableStockAfterCart(product)} disponibles`
                        : (product.stockUnit === 'kg')
                            ? `${(Number(product.stock || 0)).toFixed(3).replace(/\.0+$/,'').replace(/(\.\d*[1-9])0+$/,'$1')} kg disponibles`
                            : `${product.stock} disponibles`;
            const cardOpacity = (isHeladeriaProduct && heladeriaStock <= 0) ? 'opacity:0.45;' : '';
            const btnDisabled = (isHeladeriaProduct && heladeriaStock <= 0) ? 'disabled' : '';
            return `<div class="product-card" data-code="${product.code}" style="${cardOpacity}">
                <div class="product-name" title="${product.name}">${product.name}</div>
                <div class="product-price">${priceDisplay}</div>
                <div class="product-stock">${stockDisplayGrid}</div>
                <button class="primary" style="margin-top:10px;width:100%;padding:8px 5px;" data-code="${product.code}" ${btnDisabled}>
                    <i class="fas fa-cart-plus"></i> Agregar
                </button>
            </div>`;
        }

        function _appendGridPage(grid) {
            const start = _gridRendered;
            const end = Math.min(start + GRID_PAGE_SIZE, _gridFullList.length);
            if (start >= end) return;
            let html = '';
            for (let i = start; i < end; i++) {
                html += _buildProductCardHTML(_gridFullList[i]);
            }
            if (html) grid.insertAdjacentHTML('beforeend', html);
            _gridRendered = end;
            _setupGridSentinel(grid);
        }

        function _setupGridSentinel(grid) {
            // Limpiar sentinel anterior
            const old = grid.querySelector('.grid-sentinel');
            if (old) { try { if (grid.__gridObserver) grid.__gridObserver.unobserve(old); old.remove(); } catch(_) {} }
            if (_gridRendered >= _gridFullList.length) return; // Todo cargado

            const sentinel = document.createElement('div');
            sentinel.className = 'grid-sentinel';
            sentinel.style.cssText = 'height:1px;width:100%;grid-column:1/-1;';
            grid.appendChild(sentinel);

            if (!grid.__gridObserver) {
                grid.__gridObserver = new IntersectionObserver((entries) => {
                    // Solo cargar más si el usuario está bajando, nunca al subir
                    if (entries[0].isIntersecting && _gridScrollDown) {
                        _appendGridPage(grid);
                    }
                }, { rootMargin: '0px 0px 300px 0px' });
            }
            grid.__gridObserver.observe(sentinel);
        }

        function updateProductsGrid(filteredProducts = null) {
            try {
                const posScreen = document.getElementById('pos-screen');
                if (posScreen && posScreen.classList.contains('hidden')) return;
            } catch (_) {}

            const state = (window.__posGridRenderState ||= { raf: 0, filtered: null });
            state.filtered = filteredProducts;
            if (state.raf) return;

            state.raf = requestAnimationFrame(() => {
                state.raf = 0;

                let productsToShow = products;
                if (currentUser.role !== 'admin') {
                    const store = currentUser.store;
                    productsToShow = products.filter(p => (p.store === store) || (p.store === 'all') || !p.store);
                }
                const base = state.filtered || productsToShow;
                const list = base
                    .filter(p => !p.isComponent) // insumos nunca en grilla de ventas
                    .filter(p => {
                        if (p.variablePrice) return true;
                        // Heladería: siempre mostrar (botón se deshabilita si no hay ingredientes)
                        if (settings.heladeriaEnabled && Array.isArray(p.heladeriaStructure) && p.heladeriaStructure.length > 0) {
                            return true;
                        }
                        if (settings.recipesEnabled && Array.isArray(p.recipe) && p.recipe.length > 0) {
                            return computeProductAvailableStock(p) > 0;
                        }
                        return (parseFloat(p.stock) || 0) > 0;
                    });

                const grid = document.getElementById('products-grid');
                if (!grid) return;

                // Reconstruir discount map
                _gridDiscountMap = new Map();
                try {
                    if (Array.isArray(productDiscounts)) {
                        for (const d of productDiscounts) {
                            if (d && d.productCode) _gridDiscountMap.set(d.productCode, d);
                        }
                    }
                } catch (_) {}

                if (!grid.__delegatedAddHandler) {
                    grid.__delegatedAddHandler = true;
                    grid.addEventListener('click', (e) => {
                        let t = e.target;
                        while (t && t !== grid && !(t.dataset && t.dataset.code)) {
                            t = t.parentElement;
                        }
                        const code = t && t.dataset && t.dataset.code;
                        if (!code) return;
                        addProductToCart(code);
                    });
                }

                // Desconectar observer anterior
                if (grid.__gridObserver) {
                    grid.__gridObserver.disconnect();
                    grid.__gridObserver = null;
                }

                // Reset y cargar primera página
                _gridFullList = list;
                _gridRendered = 0;
                grid.innerHTML = '';
                _appendGridPage(grid);
            });
        }

        function addProductToCart(code) {
            // Barrera anti-doble agregado instantáneo (1s)
            try {
                const now = Date.now();
                if (lastCartAdd.code === code && (now - lastCartAdd.at) < 1000) {
                    return;
                }
                lastCartAdd = { code, at: now };
            } catch(_) {}

            const product = products.find(p => p.code === code);

                if (product) {
                if (settings.recipesEnabled && product.isComponent) {
                    alert('Este producto está marcado como insumo y no se vende en el POS');
                    return;
                }

                // Si tiene precio variable, mostrar popup para ingresar el valor
                if (product.variablePrice) {
                    showVariablePricePopup(product);
                    return;
                }

                // Heladería: abrir modal de armado si el producto tiene estructura
                if (settings.heladeriaEnabled && Array.isArray(product.heladeriaStructure) && product.heladeriaStructure.length > 0) {
                    const struct = _normalizeStructure(product.heladeriaStructure);
                    if (struct.some(s => s.type === 'category')) {
                        openHeladeriaArmadoModal(product);
                    } else {
                        // Solo fijos: agregar directo
                        const customIngredients = struct.filter(s => s.type === 'fixed').map(s => ({ code: s.code, name: s.name, qty: s.qty }));
                        const existing = currentCart.find(i => i.code === product.code);
                        if (existing) existing.quantity += 1;
                        else currentCart.push({ ...product, quantity: 1, customIngredients });
                        updateCartTable();
                        updateProductsGrid();
                        showToast('success', product.name, 'Agregado al carrito');
                    }
                    return;
                }

                // Para productos con receta, el stock disponible es calculado desde los insumos
                const hasRecipe = settings.recipesEnabled && !product.isComponent && Array.isArray(product.recipe) && product.recipe.length > 0;
                // Usar stock ajustado por carrito para validación
                const availableStock = hasRecipe ? computeProductAvailableStockAfterCart(product) : (parseFloat(product.stock) || 0);

                if (!product.variablePrice && availableStock <= 0) {
                    // Heladería: productos armables (no insumos) nunca bloquear por stock=0
                    if (settings.heladeriaEnabled && !product.isComponent) {
                        if (Array.isArray(product.heladeriaStructure) && product.heladeriaStructure.length > 0) {
                            openHeladeriaArmadoModal(product);
                        } else {
                            // Sin estructura: agregar directo al carrito
                            const existing = currentCart.find(i => i.code === product.code);
                            if (existing) existing.quantity += 1;
                            else currentCart.push({ ...product, quantity: 1 });
                            updateCartTable();
                            updateProductsGrid();
                            showToast('success', product.name, 'Agregado al carrito');
                        }
                        return;
                    }
                    alert('No hay suficiente stock' + (hasRecipe ? ' de insumos para preparar este producto' : ' de este producto'));
                    return;
                }

                const existingItem = currentCart.find(item => item.code === code);

                if (existingItem) {
                    if (product.stockUnit === 'kg') {
                        existingItem.unitMode = 'kg';
                        existingItem.weightKg = existingItem.weightKg || Math.min(0.5, availableStock);
                    } else {
                        if (availableStock <= 0) {
                            alert('No hay suficiente stock de insumos para agregar más unidades');
                            return;
                        }
                        existingItem.quantity += 1;
                    }
                } else {
                    // Aplicar descuento si existe
                    const discount = productDiscounts.find(d => d.productCode === code);
                    let finalPrice = product.price;
                    
                    if (discount) {
                        finalPrice = product.price * (1 - discount.percentage / 100);
                    }
                    const computedCost = computeRecipeCostForProduct(product);
                    
                    currentCart.push({
                        code: product.code,
                        name: product.name,
                        price: finalPrice,
                        originalPrice: product.price,
                        quantity: 1,
                        category: product.category,
                        imei: product.imei,
                        discount: discount ? discount.percentage : 0,
                        cost: computedCost,
                        ...(product.stockUnit === 'kg' ? { unitMode: 'kg', weightKg: Math.min(0.5, Number(product.stock || 0)) } : {})
                    });
                }
                
                updateCartTable();
                if (hasRecipe) updateRecipeStockInGrid(); // actualizar stock en las tarjetas existentes sin redibujar
                const ps = document.getElementById('product-search');
                if (ps) {
                    ps.value = '';
                    // Restaurar foco para pistola USB — en táctil (móvil, tablet, Windows touch) no se fuerza
                    // para evitar que el teclado virtual se abra solo
                    if (!isTouchDevice()) {
                        setTimeout(() => { try { ps.focus(); } catch (_) {} }, 80);
                    }
                }
                
                // Notificación de éxito uniforme en POS
                showSuccess('Producto agregado', `${product.name} agregado al carrito`, 2000);

                // Deslizar a métodos de pago (Efectivo, Tarjeta, Transferencia, Crédito)
                const _scrollGrid = document.getElementById('products-grid');
                // Pausar observer en TODOS los dispositivos para que no cargue más productos y corte el scroll
                if (_scrollGrid && _scrollGrid.__gridObserver) {
                    _scrollGrid.__gridObserver.disconnect();
                }
                setTimeout(() => {
                    try {
                        const pm = document.querySelector('.payment-methods');
                        if (pm) {
                            const absTop = pm.getBoundingClientRect().top + window.pageYOffset - 80;
                            window.scrollTo({ top: absTop, behavior: 'smooth' });
                        }
                    } catch (_) {}
                    // Reconectar observer 700ms después (scroll suave ya terminó)
                    setTimeout(() => {
                        try {
                            if (_scrollGrid && _scrollGrid.__gridObserver) {
                                const sentinel = _scrollGrid.querySelector('.grid-sentinel');
                                if (sentinel) _scrollGrid.__gridObserver.observe(sentinel);
                            }
                        } catch (_) {}
                    }, 700);
                }, 120);
            }
        }

        function searchProducts() {
            const searchTerm = document.getElementById('product-search').value.toLowerCase();
            if (!searchTerm) {
                updateProductsGrid();
                return;
            }
            
            // Filtrar productos por tienda si el usuario no es admin
            let productsToFilter = products;
            if (currentUser.role !== 'admin') {
                productsToFilter = products.filter(p => (p.store === currentUser.store) || (p.store === 'all') || !p.store);
            }
            
            const filteredProducts = productsToFilter.filter(product => 
                product.name.toLowerCase().includes(searchTerm) || 
                product.code.toLowerCase().includes(searchTerm)
            );
            
            updateProductsGrid(filteredProducts);
        }

        function clearSearch() {
            document.getElementById('product-search').value = '';
            updateProductsGrid();
            document.getElementById('product-search').focus();
        }

        function updateCategoryFilter() {
            const categoryFilter = document.getElementById('category-filter');
            
            // Filtrar productos por tienda si el usuario no es admin
            let productsToUse = products;
            const role = (currentUser && currentUser.role) ? currentUser.role : 'admin';
            const storeId = (currentUser && currentUser.store) ? currentUser.store : null;
            if (role !== 'admin' && storeId) {
                productsToUse = products.filter(p => (p.store === storeId) || (p.store === 'all') || !p.store);
            }
            
            const categories = [...new Set(productsToUse.map(p => p.category).filter(Boolean))];
            
            categoryFilter.innerHTML = '<option value="all">Todas las categorías</option>';
            
            categories.forEach(category => {
                const option = document.createElement('option');
                option.value = category;
                option.textContent = category;
                categoryFilter.appendChild(option);
            });
        }

        function filterByCategory() {
            const selectedCategory = document.getElementById('category-filter').value;
            
            if (selectedCategory === 'all') {
                updateProductsGrid();
                return;
            }
            
            // Filtrar productos por tienda si el usuario no es admin
            let productsToFilter = products;
            const role = (currentUser && currentUser.role) ? currentUser.role : 'admin';
            const storeId = (currentUser && currentUser.store) ? currentUser.store : null;
            if (role !== 'admin' && storeId) {
                productsToFilter = products.filter(p => (p.store === storeId) || (p.store === 'all') || !p.store);
            }
            
            const filteredProducts = productsToFilter.filter(product => 
                product.category === selectedCategory
            );
            
            updateProductsGrid(filteredProducts);
        }

        // rAF guard para updateCartTable — evita múltiples re-renders en el mismo frame
        let _cartRaf = null;
        function updateCartTable() {
            if (_cartRaf) return;
            _cartRaf = requestAnimationFrame(() => {
                _cartRaf = null;
                _updateCartTableImpl();
            });
        }
        function _updateCartTableImpl() {
            const tbody = document.getElementById('cart-items');
            tbody.innerHTML = '';
            
            let subtotal = 0;
            let totalCost = 0;

            // Cantidad efectiva considerando modo de unidad (unidad, kg, gramos)
            function getEffectiveQuantity(item) {
                const mode = item.unitMode || 'unit';
                if (mode === 'kg') {
                    const w = Number(item.weightKg || 0);
                    return isNaN(w) || w <= 0 ? 0 : w;
                }
                if (mode === 'g') {
                    const g = Number(item.weightGrams || 0);
                    return isNaN(g) || g <= 0 ? 0 : (g / 1000);
                }
                const q = Number(item.quantity || 0);
                return isNaN(q) || q <= 0 ? 0 : q;
            }

            // Handlers para actualizar modo y peso
            window.updateUnitMode = function(code, mode) {
                const item = currentCart.find(i => i.code === code);
                if (!item) return;
                item.unitMode = mode;
                if (mode === 'kg') {
                    item.weightKg = item.weightKg || 0.5;
                } else if (mode === 'g') {
                    item.weightGrams = item.weightGrams || 100;
                }
                updateCartTable();
            };
            window.updateWeightKg = function(code, value) {
                const item = currentCart.find(i => i.code === code);
                if (!item) return;
                let v = Number(value);
                if (isNaN(v) || v < 0) v = 0;
                item.weightKg = v;
                updateCartTable();
            };
            window.updateWeightGrams = function(code, value) {
                const item = currentCart.find(i => i.code === code);
                if (!item) return;
                let v = parseInt(value);
                if (isNaN(v) || v < 0) v = 0;
                item.weightGrams = v;
                updateCartTable();
            };
            
            currentCart.forEach(item => {
                const effQty = getEffectiveQuantity(item);
                const subtotalItem = toMoneyNumber(item.price) * effQty;
                subtotal += subtotalItem;
                totalCost += toMoneyNumber(item.cost || 0) * effQty;
                
                // Heladería: línea de ingredientes elegidos
                const heladeriaLine = (settings.heladeriaEnabled && Array.isArray(item.customIngredients) && item.customIngredients.length > 0)
                    ? `<br><span style="font-size:0.78em;color:#e65100;">🍦 ${item.customIngredients.map(x => x.name).join(' · ')}</span>`
                    : '';

                const row = document.createElement('tr');
                row.innerHTML = `
                    <td>${item.name}${heladeriaLine} ${item.imei ? `<br><small>IMEI: ${item.imei}</small>` : ''} ${item.discount > 0 ? `<span class="discount-badge">-${item.discount}%</span>` : ''}</td>
                    <td>${formatCurrency(toMoneyNumber(item.price))}</td>
                    <td>
                        <div style="display:flex; align-items:center; gap:8px;">
                          <select onchange="updateUnitMode('${item.code}', this.value)" style="height:28px;">
                            <option value="unit" ${ (item.unitMode||'unit')==='unit' ? 'selected' : '' }>Unid</option>
                            <option value="kg" ${ (item.unitMode||'unit')==='kg' ? 'selected' : '' }>Kg</option>
                            <option value="g" ${ (item.unitMode||'unit')==='g' ? 'selected' : '' }>Gr</option>
                          </select>
                          ${ (item.unitMode||'unit')==='unit' ? `
                            <input type="number" value="${item.quantity}" min="1" step="1"
                                   onchange="updateQuantity('${item.code}', this.value)" style="width: 80px;">
                          ` : ( (item.unitMode||'unit')==='kg' ? `
                            <input type="number" value="${item.weightKg || 0}" min="0" step="0.001"
                                   onchange="updateWeightKg('${item.code}', this.value)" style="width: 90px;">
                          ` : `
                            <input type="number" value="${item.weightGrams || 0}" min="0" step="1"
                                   onchange="updateWeightGrams('${item.code}', this.value)" style="width: 90px;">
                          ` ) }
                        </div>
                    </td>
                    <td>${formatCurrency(subtotalItem)}</td>
                    <td class="cart-item-actions">
                        ${settings.priceNegotiationEnabled ? `
                        <button class="primary" onclick="editItemPrice('${item.code}')" style="padding: 5px 8px;">
                            <i class="fas fa-edit"></i>
                        </button>
                        ` : ''}
                        <button class="danger" onclick="removeItem('${item.code}')" style="padding: 5px 8px;">
                            <i class="fas fa-trash"></i>
                        </button>
                    </td>
                `;
                tbody.appendChild(row);
            });
            
            // Aplicar descuento manual si existe
            let discountAmount = 0;
            if (manualDiscount.percentage > 0) {
                discountAmount = subtotal * (manualDiscount.percentage / 100);
            } else if (manualDiscount.amount > 0) {
                discountAmount = manualDiscount.amount;
            }
            
            const ivaAmount = settings.ivaEnabled ? (subtotal - discountAmount) * (settings.ivaPercentage / 100) : 0;
            const total = subtotal - discountAmount + ivaAmount;
            
            document.getElementById('cart-subtotal').innerHTML = `<strong>${formatCurrency(subtotal)}</strong>`;
            
            if (discountAmount > 0) {
                document.getElementById('discount-row').classList.remove('hidden');
                document.getElementById('discount-amount').innerHTML = `<strong>-${formatCurrency(discountAmount)}</strong>`;
            } else {
                document.getElementById('discount-row').classList.add('hidden');
            }
            
            if (settings.ivaEnabled) {
                document.getElementById('iva-row').classList.remove('hidden');
                document.getElementById('iva-amount').innerHTML = `<strong>${formatCurrency(ivaAmount)}</strong>`;
                const ivaLabelEl = document.querySelector('#iva-row span:first-child');
                if (ivaLabelEl) {
                    ivaLabelEl.textContent = `IVA (${settings.ivaPercentage}%):`;
                }
            } else {
                document.getElementById('iva-row').classList.add('hidden');
            }
            
            document.getElementById('cart-total').innerHTML = `<strong>${formatCurrency(total)}</strong>`;
            // Contador: unidades sumadas y cada ítem por peso cuenta como 1
            document.getElementById('cart-count').textContent = currentCart.reduce((sum, item) => {
                const mode = item.unitMode || 'unit';
                if (mode === 'unit') return sum + (Number(item.quantity)||0);
                return sum + 1;
            }, 0);
            
            if (selectedPaymentMethod === 'efectivo') {
                updateChangeAmount();
            }
            if (selectedPaymentMethod === 'mixto') {
                try { updateMixedAmounts(); } catch (_) {}
            }
            if (selectedPaymentMethod === 'transferencia') {
                try { updateTransferAmount(); } catch (_) {}
            }
            if (selectedPaymentMethod === 'credito') {
                try { updateCreditAmount(); } catch (_) {}
            }
            
            // Mostrar ganancia estimada en tiempo real (solo admin)
            const profitRow = document.getElementById('cart-profit-row');
            const profitDisplay = document.getElementById('cart-profit-display');
            if (profitRow && profitDisplay) {
                const isAdmin = currentUser && (currentUser.role === 'admin' || currentUser.role === 'super_admin');
                if (isAdmin && totalCost > 0 && currentCart.length > 0) {
                    const profit = subtotal - discountAmount - totalCost;
                    const profitMargin = (subtotal - discountAmount) > 0 ? (profit / (subtotal - discountAmount)) * 100 : 0;
                    profitDisplay.textContent = `${formatCurrency(profit)} (${profitMargin.toFixed(1)}%)`;
                    profitDisplay.style.color = profit >= 0 ? '#059669' : '#dc2626';
                    profitRow.classList.remove('hidden');
                } else {
                    profitRow.classList.add('hidden');
                }
            }
        }

        function editItemPrice(code) {
            if (!settings.priceNegotiationEnabled) return;
            
            const item = currentCart.find(item => item.code === code);
            if (!item) return;
            
            const newPrice = parsePriceInput(prompt('Nuevo precio:', formatCurrency(item.price)));
            
            if (!isNaN(newPrice) && newPrice > 0) {
                item.price = newPrice;
                updateCartTable();
            }
        }

        function updateQuantity(code, newQuantity) {
            const newQty = parseInt(newQuantity);
            if (isNaN(newQty) || newQty < 1) return;

            const item = currentCart.find(item => item.code === code);
            const product = products.find(p => p.code === code);

            if (item && product) {
                const hasRecipe = settings.recipesEnabled && !product.isComponent && Array.isArray(product.recipe) && product.recipe.length > 0;
                if (hasRecipe) {
                    const maxQty = computeProductAvailableStock(product);
                    if (newQty > maxQty) {
                        alert(`Solo hay insumos para preparar ${maxQty} unidad(es)`);
                        item.quantity = maxQty;
                    } else {
                        item.quantity = newQty;
                    }
                    updateCartTable();
                    updateProductsGrid();
                } else {
                    if (!product.variablePrice && newQty > product.stock) {
                        alert('No hay suficiente stock disponible');
                        item.quantity = product.stock;
                    } else {
                        item.quantity = newQty;
                    }
                    updateCartTable();
                }
            }
        }

        function removeItem(code) {
            const wasRecipe = (() => {
                const p = products.find(x => x.code === code);
                return settings.recipesEnabled && p && !p.isComponent && Array.isArray(p.recipe) && p.recipe.length > 0;
            })();
            currentCart = currentCart.filter(item => item.code !== code);
            updateCartTable();
            if (wasRecipe) updateProductsGrid(); // restaurar disponibles al quitar del carrito
        }

function selectPaymentMethod(method) {
    selectedPaymentMethod = method;
    document.querySelectorAll('.payment-method').forEach(el => {
        el.classList.remove('selected');
    });
    event.currentTarget.classList.add('selected');
    
    const paymentDetails = document.getElementById('payment-details');
    const cashSection = document.getElementById('cash-details');
    const mixedSection = document.getElementById('mixed-details');
    const transferSection = document.getElementById('transfer-details');
    const creditSection = document.getElementById('credit-details');

    // Reset secciones
    cashSection.classList.add('hidden');
    mixedSection.classList.add('hidden');
    transferSection.classList.add('hidden');
    if (creditSection) creditSection.classList.add('hidden');
    selectedTransferApp = null;
    selectedCreditApp = null;
    selectedMixedApp = null;
    document.querySelectorAll('.payment-app').forEach(el => el.classList.remove('selected'));

    if (method === 'efectivo') {
        paymentDetails.classList.remove('hidden');
        cashSection.classList.remove('hidden');
        document.getElementById('cash-amount').focus();
        updateChangeAmount();
    } else if (method === 'mixto') {
        paymentDetails.classList.remove('hidden');
        mixedSection.classList.remove('hidden');
        try { selectMixedApp('nequi'); } catch (_) {}
        updateMixedAmounts();
    } else if (method === 'transferencia') {
        paymentDetails.classList.remove('hidden');
        transferSection.classList.remove('hidden');
        try { selectTransferApp('nequi'); } catch (_) {}
        updateTransferAmount();
    } else if (method === 'credito') {
        paymentDetails.classList.remove('hidden');
        if (creditSection) creditSection.classList.remove('hidden');
        try { selectCreditApp('sistecredito'); } catch (_) {}
        try { updateCreditAmount(); } catch (_) {}
    } else {
        paymentDetails.classList.add('hidden');
    }
}

function updateChangeAmount() {
    if (selectedPaymentMethod === 'efectivo') {
        const cashInput = document.getElementById('cash-amount').value || '';
        let cashAmount = parsePriceInput(cashInput) || 0;
        const totalText = document.getElementById('cart-total').textContent || '';
        const total = parsePriceInput(totalText) || 0;
        // Asumir miles en COP si el total es mayor a 1000 y el efectivo ingresado < 1000
        if (settings.currency === 'COP' && cashAmount > 0 && cashAmount < 1000 && total >= 1000) {
            cashAmount = cashAmount * 1000;
        }
        
        const changeElement = document.getElementById('change-amount');
        if (cashAmount >= total) {
            changeElement.textContent = `Cambio: ${formatCurrency(cashAmount - total)}`;
            changeElement.style.color = '#369703';
        } else {
            changeElement.textContent = `Faltan: ${formatCurrency(total - cashAmount)}`;
            changeElement.style.color = '#e74c3c';
        }
    }
}

function updateMixedAmounts() {
    if (selectedPaymentMethod !== 'mixto') return;
    const cashInput = document.getElementById('mixed-cash-amount').value || '';
    const nequiInput = document.getElementById('mixed-nequi-amount').value || '';
    let cashAmount = parsePriceInput(cashInput) || 0;
    let nequiAmount = parsePriceInput(nequiInput) || 0;
    const totalText = document.getElementById('cart-total').textContent || '';
    const total = parsePriceInput(totalText) || 0;
    if (settings.currency === 'COP' && total >= 1000) {
        if (cashAmount > 0 && cashAmount < 1000) cashAmount *= 1000;
        if (nequiAmount > 0 && nequiAmount < 1000) nequiAmount *= 1000;
    }
    const covered = cashAmount + nequiAmount;
    const statusEl = document.getElementById('mixed-status');
    if (covered >= total && total > 0) {
        statusEl.textContent = `Cubierto: ${formatCurrency(covered)} (Cambio: ${formatCurrency(covered - total)})`;
        statusEl.style.color = '#369703';
    } else {
        statusEl.textContent = `Faltan: ${formatCurrency(total - covered)}`;
        statusEl.style.color = '#e74c3c';
    }
}

function selectMixedApp(app) {
    selectedMixedApp = app;
    const container = document.getElementById('mixed-details');
    container.querySelectorAll('.payment-app').forEach(el => {
        el.classList.toggle('selected', el.getAttribute('data-app') === app);
    });
}

function selectTransferApp(app) {
    selectedTransferApp = app;
    const container = document.getElementById('transfer-details');
    container.querySelectorAll('.payment-app').forEach(el => {
        el.classList.toggle('selected', el.getAttribute('data-app') === app);
    });
    try { updateTransferAmount(); } catch (_) {}
}

function selectCreditApp(app) {
    selectedCreditApp = app;
    const container = document.getElementById('credit-details');
    if (!container) return;
    container.querySelectorAll('.payment-app').forEach(el => {
        el.classList.toggle('selected', el.getAttribute('data-app') === app);
    });
    try { updateCreditAmount(); } catch (_) {}
}

function updateTransferAmount() {
    if (selectedPaymentMethod !== 'transferencia') return;
    const totalText = document.getElementById('cart-total').textContent || '';
    const total = parsePriceInput(totalText) || 0;
    const statusEl = document.getElementById('transfer-status');
    if (!statusEl) return;
    statusEl.textContent = `Monto a transferir: ${formatCurrency(total)}`;
    statusEl.style.color = '#369703';
}

function updateCreditAmount() {
    if (selectedPaymentMethod !== 'credito') return;
    const totalText = document.getElementById('cart-total').textContent || '';
    const total = parsePriceInput(totalText) || 0;
    const statusEl = document.getElementById('credit-status');
    if (!statusEl) return;
    statusEl.textContent = `Monto a financiar: ${formatCurrency(total)}`;
    statusEl.style.color = '#369703';
}

        function searchCustomers() {
            const termRaw = document.getElementById('customer-search').value || '';
            const searchTerm = termRaw.trim();
            const resultsContainer = document.getElementById('customer-results');
            if (!searchTerm) {
                resultsContainer.classList.add('hidden');
                resultsContainer.innerHTML = '';
                return;
            }
            resultsContainer.classList.remove('hidden');
            resultsContainer.innerHTML = '<div style="padding: 10px; color: #666;">Buscando...</div>';
            (async () => {
                try {
                    const data = await window.apiGet(`/customers?search=${encodeURIComponent(searchTerm)}`);
                    if (!data || data.length === 0) {
                        resultsContainer.innerHTML = '<div style="padding: 10px; color: #666;">No se encontraron clientes</div>';
                        return;
                    }
                    resultsContainer.innerHTML = '';
                    data.forEach(row => {
                        const customer = {
                            id: row.id,
                            name: row.name,
                            phone: row.phone || '',
                            email: row.email || '',
                            address: row.address || ''
                        };
                        const div = document.createElement('div');
                        div.className = 'customer-result-item';
                        div.innerHTML = `<strong>${customer.name}</strong> ${customer.phone ? `- ${customer.phone}` : ''}`;
                        div.onclick = () => selectCustomer(customer);
                        resultsContainer.appendChild(div);
                    });
                } catch (e) {
                    resultsContainer.innerHTML = '<div style="padding: 10px; color: #a00;">Error buscando clientes</div>';
                }
            })();
        }

        function selectCustomer(customer) {
            selectedCustomer = customer;
            document.getElementById('customer-search').value = customer.name;
            document.getElementById('customer-results').classList.add('hidden');
            
            const customerDetails = document.getElementById('customer-details');
            customerDetails.classList.remove('hidden');
            
            document.getElementById('customer-name').textContent = customer.name;
            let info = [];
            if (customer.phone) info.push(`Tel: ${customer.phone}`);
            if (customer.email) info.push(`Email: ${customer.email}`);
            document.getElementById('customer-info').textContent = info.join(' | ');
            try { loadCustomerGestiones(); } catch (_) {}
        }

        function clearCustomer() {
            selectedCustomer = null;
            document.getElementById('customer-search').value = '';
            document.getElementById('customer-details').classList.add('hidden');
            const list = document.getElementById('customer-gestiones-list');
            if (list) list.innerHTML = '';
            const note = document.getElementById('customer-gestion-note');
            if (note) note.value = '';
        }

        // ── DROPDOWN EMPLEADO EN CARRITO ──────────────────────────────────
        function populateEmployeeDropdown() {
            const sel = document.getElementById('cart-employee-select');
            if (!sel) return;
            const currentVal = sel.value;
            sel.innerHTML = '<option value="">— Seleccionar empleado —</option>';

            if (employees && employees.length > 0) {
                // Hay empleados registrados → mostrarlos
                employees.forEach(emp => {
                    const opt = document.createElement('option');
                    opt.value = emp.id;
                    opt.textContent = emp.name || emp.username || `Empleado ${emp.id}`;
                    sel.appendChild(opt);
                });
                // Restaurar selección previa si sigue siendo válida
                if (currentVal) sel.value = currentVal;
            } else {
                // Sin empleados registrados → usar usuario logueado como opción
                // Intentar cargar empleados en background
                if (typeof syncFetchEmployees === 'function') syncFetchEmployees();
                // Agregar usuario actual como opción y auto-seleccionarlo
                if (currentUser) {
                    const opt = document.createElement('option');
                    opt.value = currentUser.username;
                    opt.textContent = currentUser.name || currentUser.username;
                    sel.appendChild(opt);
                    sel.value = currentUser.username;
                    selectedEmployee = currentUser.username;
                    sel.style.borderColor = 'var(--success, #28a745)';
                }
            }
        }

        function onEmployeeSelectChange() {
            const sel = document.getElementById('cart-employee-select');
            if (!sel) return;
            selectedEmployee = sel.value || null;
            // Resaltar en rojo si no hay selección, normal si hay
            sel.style.borderColor = sel.value ? 'var(--success, #28a745)' : 'var(--border)';
        }
        window.onEmployeeSelectChange = onEmployeeSelectChange;
        window.populateEmployeeDropdown = populateEmployeeDropdown;
        // ─────────────────────────────────────────────────────────────────

        // ══════════════════════════════════════════════════════════════════
        // MODO BAR — Gestión de mesas y comandas
        // ══════════════════════════════════════════════════════════════════

        function buildBarTablesConfig() {
            const count = settings.barTablesCount || 8;
            const defaultSeats = settings.barSeatsPerTable || 4;
            if (!Array.isArray(settings.barTablesConfig)) settings.barTablesConfig = [];
            // Ajustar longitud del array
            while (settings.barTablesConfig.length < count) {
                const i = settings.barTablesConfig.length + 1;
                settings.barTablesConfig.push({ id: `mesa-${i}`, name: `Mesa ${i}`, seats: defaultSeats });
            }
            if (settings.barTablesConfig.length > count) {
                settings.barTablesConfig = settings.barTablesConfig.slice(0, count);
            }
            // Actualizar sillas de mesas existentes si cambió el defecto y la mesa tiene el valor anterior
            settings.barTablesConfig.forEach(t => {
                if (!t.seats) t.seats = defaultSeats;
            });
            saveToLocalStorage();
        }

        function renderBarTablesConfig() {
            const count = settings.barTablesCount || 8;
            buildBarTablesConfig();
            const container = document.getElementById('bar-tables-config-list');
            if (!container) return;
            if (count > 30) {
                container.innerHTML = `<p style="font-size:0.82em;color:var(--text-muted);">${count} mesas configuradas.</p>`;
                return;
            }
            container.innerHTML = `
                <div style="font-size:0.83em;font-weight:600;color:var(--text-muted);margin-bottom:6px;">Personaliza cada mesa:</div>
                <div style="display:grid; grid-template-columns:repeat(auto-fill,minmax(190px,1fr)); gap:6px;">
                    ${settings.barTablesConfig.map((t, i) => `
                        <div style="display:flex;align-items:center;gap:6px;background:#fff;padding:6px 10px;border-radius:6px;border:1px solid #e2e8f0;">
                            <i class="fas fa-table" style="color:#888;font-size:0.8em;"></i>
                            <input type="text" value="${t.name}"
                                style="flex:1;border:none;font-size:0.85em;outline:none;"
                                oninput="updateBarTableName(${i},this.value)">
                            <input type="number" value="${t.seats}" min="1" max="50"
                                style="width:36px;border:none;font-size:0.85em;outline:none;text-align:center;"
                                title="Sillas" oninput="updateBarTableSeats(${i},this.value)">
                            <i class="fas fa-chair" style="color:#aaa;font-size:0.75em;" title="sillas"></i>
                        </div>
                    `).join('')}
                </div>
            `;
        }

        function updateBarTableName(index, name) {
            if (!Array.isArray(settings.barTablesConfig) || !settings.barTablesConfig[index]) return;
            settings.barTablesConfig[index].name = name;
            saveToLocalStorage();
        }

        function updateBarTableSeats(index, seats) {
            if (!Array.isArray(settings.barTablesConfig) || !settings.barTablesConfig[index]) return;
            settings.barTablesConfig[index].seats = parseInt(seats) || 1;
            saveToLocalStorage();
        }

        function renderBarTablesGrid() {
            const grid = document.getElementById('bar-tables-grid');
            if (!grid) return;
            const tables = settings.barTablesConfig || [];
            if (tables.length === 0) {
                grid.innerHTML = '<p style="color:#888;text-align:center;grid-column:1/-1;padding:40px 0;">No hay mesas configuradas.<br><br><a onclick="showScreen(\'settings-screen\'); switchSettingsTab(\'business-type-settings\')" style="cursor:pointer;color:var(--primary);text-decoration:underline;">Ir a Configuración → Tipo de negocio</a></p>';
                return;
            }
            grid.innerHTML = tables.map(table => {
                const tab = barOpenTabs[table.id];
                const isOpen = !!tab && tab.items && tab.items.length > 0;
                const total = isOpen ? tab.items.reduce((s, item) => s + (Number(item.price||0) * Number(item.quantity||0)), 0) : 0;
                const itemCount = isOpen ? tab.items.reduce((s, i) => s + Number(i.quantity||0), 0) : 0;
                const totalFmt = isOpen ? formatCurrency(total) : '';
                return `
                    <div onclick="openBarTable('${table.id}')"
                        style="cursor:pointer; border-radius:14px; padding:22px 14px; text-align:center;
                               background:${isOpen ? '#fff8f0' : '#f4faf4'};
                               border:2px solid ${isOpen ? '#fb8c00' : '#66bb6a'};
                               box-shadow:0 2px 10px rgba(0,0,0,.07);
                               transition:transform .15s, box-shadow .15s;"
                        onmouseover="this.style.transform='translateY(-3px)';this.style.boxShadow='0 6px 18px rgba(0,0,0,.12)'"
                        onmouseout="this.style.transform='';this.style.boxShadow='0 2px 10px rgba(0,0,0,.07)'">
                        <div style="font-size:2.2em;margin-bottom:6px;">${isOpen ? '🍽️' : '🪑'}</div>
                        <div style="font-weight:700;font-size:1em;margin-bottom:3px;">${table.name}</div>
                        <div style="font-size:0.78em;color:#999;margin-bottom:10px;">${table.seats} ${table.seats===1?'silla':'sillas'}</div>
                        <div style="font-size:0.82em;font-weight:600;color:${isOpen?'#e65100':'#388e3c'};">
                            ${isOpen
                                ? `Ocupada · ${itemCount} ítem${itemCount!==1?'s':''}<br><span style="font-size:1.15em;">${totalFmt}</span>`
                                : 'Libre'}
                        </div>
                    </div>
                `;
            }).join('');
        }

        function openBarTable(tableId) {
            const table = (settings.barTablesConfig || []).find(t => t.id === tableId);
            if (!table) return;
            currentBarTable = { ...table };

            // Cargar items de la comanda existente (si hay)
            const tab = barOpenTabs[tableId];
            currentCart = (tab && Array.isArray(tab.items)) ? tab.items.map(i => ({...i})) : [];

            showScreen('pos-screen');
            updateCartTable();
            updateProductsGrid();

            // Título del carrito → nombre de la mesa
            const cartTitle = document.querySelector('.cart-card .card-title, .cart-header h3');
            if (cartTitle) cartTitle.textContent = `🍽️ ${table.name}`;

            // Barra de contexto de mesa en el carrito
            _renderBarCartBar();
        }

        function _renderBarCartBar() {
            let bar = document.getElementById('bar-cart-bar');
            if (!currentBarTable) {
                if (bar) bar.remove();
                // Restaurar título
                const cartTitle = document.querySelector('.cart-card .card-title, .cart-header h3');
                if (cartTitle) cartTitle.textContent = 'Carrito de Compras';
                return;
            }
            if (!bar) {
                bar = document.createElement('div');
                bar.id = 'bar-cart-bar';
                bar.style.cssText = 'padding:8px 16px 8px; background:#fff3e0; border-bottom:1px solid #ffe0b2; display:flex; align-items:center; justify-content:space-between; gap:8px;';
                // Insertar antes de la sección del carrito (después del header del card)
                const customerSection = document.querySelector('.employee-section') || document.querySelector('.customer-section');
                if (customerSection && customerSection.parentElement) {
                    customerSection.parentElement.insertBefore(bar, customerSection);
                }
            }
            bar.innerHTML = `
                <span style="font-size:0.9em;color:#e65100;font-weight:700;">🍽️ ${currentBarTable.name}</span>
                <button class="secondary" onclick="saveBarComanda()" style="font-size:0.82em;padding:5px 12px;">
                    <i class="fas fa-arrow-left"></i> Guardar y volver
                </button>
            `;
        }

        function saveBarComanda() {
            if (!currentBarTable) { showScreen('bar-screen'); return; }
            if (currentCart.length > 0) {
                barOpenTabs[currentBarTable.id] = {
                    tableId: currentBarTable.id,
                    tableName: currentBarTable.name,
                    items: currentCart.map(i => ({...i})),
                    openedAt: (barOpenTabs[currentBarTable.id] && barOpenTabs[currentBarTable.id].openedAt) || new Date().toISOString(),
                    waiter: selectedEmployee || (currentUser ? currentUser.username : null)
                };
            } else {
                delete barOpenTabs[currentBarTable.id];
            }
            currentBarTable = null;
            currentCart = [];
            _renderBarCartBar();
            updateCartTable();
            showScreen('bar-screen');
        }

        // Llamar después de completar una venta en modo bar
        function _onBarSaleCompleted() {
            if (!currentBarTable) return;
            delete barOpenTabs[currentBarTable.id];
            currentBarTable = null;
            _renderBarCartBar();
            // Volver a mesas después de un breve delay (para que se vea el recibo)
            setTimeout(() => { try { showScreen('bar-screen'); } catch(_) {} }, 2800);
        }

        // Exponer funciones globalmente
        window.renderBarTablesGrid = renderBarTablesGrid;
        window.renderBarTablesConfig = renderBarTablesConfig;
        window.buildBarTablesConfig = buildBarTablesConfig;
        window.updateBarTableName = updateBarTableName;
        window.updateBarTableSeats = updateBarTableSeats;
        window.openBarTable = openBarTable;
        window.saveBarComanda = saveBarComanda;
        // ══════════════════════════════════════════════════════════════════

        // ══════════════════════════════════════════════════════════════════
        // MODO HELADERÍA — Ingredientes fijos + categorías armables
        // ══════════════════════════════════════════════════════════════════

        let _heladeriaArmadoProduct = null;
        let _heladeriaArmadoSelections = {};  // { category: [{ code, name }] }
        let _heladeriaStructureDraft = [];    // estructura en edición en el formulario
        let _heladeriaAddMode = null;         // null | 'fixed' | 'category'

        // ─── Normaliza formato antiguo al nuevo con { type } ──────────────
        function _normalizeStructure(struct) {
            if (!Array.isArray(struct)) return [];
            return struct.map(s => {
                if (s && s.type) return s;
                if (s && s.category) return { type: 'category', category: s.category, qty: s.qty || 1 };
                if (s && s.code) return { type: 'fixed', code: s.code, name: s.name || s.code, qty: s.qty || 1 };
                return null;
            }).filter(Boolean);
        }

        // ─── ID seguro para atributos HTML ────────────────────────────────
        function _catId(cat) {
            return (cat || 'x')
                .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
                .replace(/[^a-zA-Z0-9]/g, '_');
        }

        // ─── Colores por categoría ────────────────────────────────────────
        const _CATEGORY_COLORS = [
            '#4fc3f7','#81c784','#ffb74d','#f06292','#ba68c8',
            '#4db6ac','#ff8a65','#90a4ae','#aed581','#ffd54f'
        ];
        function _categoryColor(cat) {
            let h = 0;
            for (let i = 0; i < cat.length; i++) h = cat.charCodeAt(i) + ((h << 5) - h);
            return _CATEGORY_COLORS[Math.abs(h) % _CATEGORY_COLORS.length];
        }

        // ─── Categorías de insumos disponibles ───────────────────────────
        function _getInsumoCategories() {
            const cats = new Set();
            products.filter(p => p.isComponent).forEach(p => cats.add(p.category || 'General'));
            return [...cats].sort();
        }

        // ═══ GESTIÓN DE GRUPOS DE INGREDIENTES (Heladería) ════════════════

        // Migra insumos que tienen category = nombre de grupo pero sin ingredientGroupId
        function migrateInsumoGroupsByCategory() {
            if (!settings.heladeriaEnabled || !ingredientGroups.length) return;
            let changed = false;
            products.forEach(p => {
                if (!p.isComponent || p.ingredientGroupId) return;
                const matchedGroup = ingredientGroups.find(g =>
                    g.name.toLowerCase() === (p.category || '').toLowerCase()
                );
                if (matchedGroup) {
                    p.ingredientGroupId = matchedGroup.id;
                    changed = true;
                }
            });
            if (changed) saveToLocalStorage();
        }

        function renderGruposList() {
            const el = document.getElementById('grupos-list');
            if (!el) return;
            if (ingredientGroups.length === 0) {
                el.innerHTML = '<p style="color:#aaa;font-size:0.85em;text-align:center;padding:16px 0;">Sin grupos aún. Crea el primero arriba.</p>';
                return;
            }
            el.innerHTML = ingredientGroups.map(g => {
                // Contar por ingredientGroupId O por categoría con el mismo nombre (retrocompat)
                const insumos = products.filter(p =>
                    p.isComponent && (
                        p.ingredientGroupId === g.id ||
                        (!p.ingredientGroupId && (p.category || '').toLowerCase() === g.name.toLowerCase())
                    )
                );
                const names = insumos.slice(0, 3).map(p => p.name).join(', ');
                const extra = insumos.length > 3 ? ` +${insumos.length - 3} más` : '';
                return `
                    <div style="display:flex;align-items:center;gap:10px;padding:10px 12px;background:#fff;border:1.5px solid ${g.color}22;border-left:4px solid ${g.color};border-radius:10px;margin-bottom:8px;">
                        <span style="width:14px;height:14px;border-radius:50%;background:${g.color};flex-shrink:0;"></span>
                        <div style="flex:1;">
                            <div style="font-weight:700;font-size:0.9em;">${g.name}</div>
                            <div style="font-size:0.76em;color:#94a3b8;">${insumos.length} insumo${insumos.length !== 1 ? 's' : ''} asignado${insumos.length !== 1 ? 's' : ''}${names ? ' — ' + names + extra : ''}</div>
                        </div>
                        <button onclick="deleteIngredientGroup('${g.id}')" style="background:none;border:none;color:#ef4444;cursor:pointer;font-size:1em;padding:4px 6px;" title="Eliminar grupo">✕</button>
                    </div>`;
            }).join('');
        }

        function addIngredientGroup() {
            const nameEl = document.getElementById('new-group-name');
            const colorEl = document.getElementById('new-group-color');
            const name = (nameEl?.value || '').trim();
            if (!name) { showToast('warning', 'Nombre requerido', 'Escribe un nombre para el grupo'); return; }
            if (ingredientGroups.find(g => g.name.toLowerCase() === name.toLowerCase())) {
                showToast('warning', 'Duplicado', `Ya existe un grupo llamado "${name}"`); return;
            }
            const id = 'grp-' + Date.now();
            const color = colorEl?.value || '#4fc3f7';
            ingredientGroups.push({ id, name, color });
            saveToLocalStorage();
            if (nameEl) nameEl.value = '';
            renderGruposList();
            populateIngredientGroupSelect();
            showToast('success', 'Grupo creado', name);
        }

        function deleteIngredientGroup(id) {
            const grp = ingredientGroups.find(g => g.id === id);
            if (!grp) return;
            // Desasignar insumos de este grupo
            products.forEach(p => { if (p.ingredientGroupId === id) delete p.ingredientGroupId; });
            ingredientGroups = ingredientGroups.filter(g => g.id !== id);
            saveToLocalStorage();
            renderGruposList();
            populateIngredientGroupSelect();
            showToast('info', 'Grupo eliminado', grp.name);
        }

        function populateIngredientGroupSelect() {
            const sel = document.getElementById('new-product-ingredient-group');
            if (!sel) return;
            const currentVal = sel.value;
            sel.innerHTML = '<option value="">— Selecciona un grupo —</option>' +
                ingredientGroups.map(g => `<option value="${g.id}">${g.name}</option>`).join('');
            if (currentVal) sel.value = currentVal;
        }

        window.addIngredientGroup = addIngredientGroup;
        window.deleteIngredientGroup = deleteIngredientGroup;

        // ═══ FORMULARIO DE ESTRUCTURA (en Inventario → Productos) ════════

        function renderHeladeriaStructureForm(currentStructure) {
            if (!settings.heladeriaEnabled) return '';
            const incoming = _normalizeStructure(Array.isArray(currentStructure) ? currentStructure : []);
            // Solo resetear el draft si viene con datos de un producto existente (edición)
            // o si el draft está vacío (nuevo producto, primer render)
            if (incoming.length > 0 || _heladeriaStructureDraft.length === 0) {
                _heladeriaStructureDraft = incoming;
            }
            _heladeriaAddMode = null;
            return _heladeriaRenderStructureHTML();
        }

        function getHeladeriaStructureFromForm() {
            return _heladeriaStructureDraft;
        }

        function _heladeriaRenderStructure() {
            const slot = document.getElementById('heladeria-structure-slot');
            if (slot) slot.innerHTML = _heladeriaRenderStructureHTML();
        }

        function _heladeriaRenderStructureHTML() {
            const draft = _heladeriaStructureDraft;

            const itemsHtml = draft.length === 0
                ? '<p style="color:#bbb; font-size:0.82em; margin:4px 0 8px;">Sin ingredientes definidos aún.</p>'
                : draft.map((item, i) => {
                    if (item.type === 'fixed') {
                        return `
                        <div style="display:flex; align-items:center; gap:8px; padding:5px 2px; border-bottom:1px solid #f0f0f0;">
                            <span style="font-size:1em;">📦</span>
                            <span style="flex:1; font-size:0.86em;"><strong>${item.name}</strong> × ${item.qty}</span>
                            <button onclick="heladeriaRemoveItem(${i})" style="background:none; border:none; color:#e53935; cursor:pointer; padding:2px 5px; font-size:0.9em;" title="Quitar">✕</button>
                        </div>`;
                    }
                    const color = _categoryColor(item.category);
                    return `
                        <div style="display:flex; align-items:center; gap:8px; padding:5px 2px; border-bottom:1px solid #f0f0f0;">
                            <span style="width:10px; height:10px; border-radius:50%; background:${color}; flex-shrink:0; display:inline-block;"></span>
                            <span style="flex:1; font-size:0.86em;"><strong>${item.category}</strong> — máx ${item.qty}</span>
                            <button onclick="heladeriaRemoveItem(${i})" style="background:none; border:none; color:#e53935; cursor:pointer; padding:2px 5px; font-size:0.9em;" title="Quitar">✕</button>
                        </div>`;
                }).join('');

            let addFormHtml = '';
            if (_heladeriaAddMode === 'fixed') {
                const opts = products.filter(p => p.isComponent)
                    .map(p => `<option value="${p.code}">${p.name} (${p.stock} ${p.stockUnit === 'kg' ? 'kg' : 'u'})</option>`)
                    .join('');
                addFormHtml = `
                    <div style="background:#e3f2fd; border:1px solid #90caf9; border-radius:8px; padding:10px; margin-top:8px;">
                        <div style="font-size:0.82em; font-weight:600; color:#1565c0; margin-bottom:6px;">📦 Ingrediente fijo</div>
                        <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
                            <select id="hel-add-fixed-code" style="flex:1; min-width:130px; padding:6px; border:1px solid #90caf9; border-radius:6px; font-size:0.84em;">
                                <option value="">Seleccionar insumo...</option>${opts}
                            </select>
                            <input type="number" id="hel-add-fixed-qty" value="1" min="0.001" step="0.001"
                                style="width:65px; padding:6px; border:1px solid #90caf9; border-radius:6px; font-size:0.84em; text-align:center;" placeholder="Cant.">
                            <button onclick="heladeriaConfirmAddFixed()" style="padding:6px 10px; background:#1565c0; color:#fff; border:none; border-radius:6px; font-size:0.82em; cursor:pointer; white-space:nowrap;">Agregar</button>
                            <button onclick="heladeriaSetAddMode(null)" style="padding:6px 10px; background:#f5f5f5; color:#666; border:none; border-radius:6px; font-size:0.82em; cursor:pointer;">Cancelar</button>
                        </div>
                    </div>`;
            } else if (_heladeriaAddMode === 'category') {
                const groups = ingredientGroups;
                const opts = groups.map(g => `<option value="${g.id}">${g.name}</option>`).join('');
                if (!opts) {
                    addFormHtml = `
                        <div style="background:#fff8f0; border:1px solid #ffcc80; border-radius:8px; padding:10px; margin-top:8px;">
                            <div style="font-size:0.82em; color:#e65100;">⚠️ No hay grupos creados. Ve a la pestaña <strong>Grupos</strong> y crea uno primero.</div>
                            <button onclick="heladeriaSetAddMode(null)" style="margin-top:8px; padding:4px 10px; background:#f5f5f5; color:#666; border:none; border-radius:6px; font-size:0.82em; cursor:pointer;">Cerrar</button>
                        </div>`;
                } else {
                    addFormHtml = `
                        <div style="background:#fff8f0; border:1px solid #ffcc80; border-radius:8px; padding:10px; margin-top:8px;">
                            <div style="font-size:0.82em; font-weight:600; color:#e65100; margin-bottom:6px;">🍦 Grupo armable</div>
                            <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
                                <select id="hel-add-cat-name" style="flex:1; min-width:130px; padding:6px; border:1px solid #ffcc80; border-radius:6px; font-size:0.84em;">
                                    <option value="">Seleccionar grupo...</option>${opts}
                                </select>
                                <input type="number" id="hel-add-cat-qty" value="1" min="1" step="1"
                                    style="width:65px; padding:6px; border:1px solid #ffcc80; border-radius:6px; font-size:0.84em; text-align:center;" placeholder="Cant.">
                                <button onclick="heladeriaConfirmAddCategory()" style="padding:6px 10px; background:#e65100; color:#fff; border:none; border-radius:6px; font-size:0.82em; cursor:pointer; white-space:nowrap;">Agregar</button>
                                <button onclick="heladeriaSetAddMode(null)" style="padding:6px 10px; background:#f5f5f5; color:#666; border:none; border-radius:6px; font-size:0.82em; cursor:pointer;">Cancelar</button>
                            </div>
                        </div>`;
                }
            } else {
                addFormHtml = `
                    <div style="display:flex; gap:6px; margin-top:8px; flex-wrap:wrap;">
                        <button onclick="heladeriaSetAddMode('fixed')"
                            style="padding:5px 10px; background:#e3f2fd; color:#1565c0; border:1px solid #90caf9; border-radius:6px; font-size:0.82em; cursor:pointer;">
                            📦 + Ingrediente fijo
                        </button>
                        <button onclick="heladeriaSetAddMode('category')"
                            style="padding:5px 10px; background:#fff3e0; color:#e65100; border:1px solid #ffcc80; border-radius:6px; font-size:0.82em; cursor:pointer;">
                            🍦 + Por grupo
                        </button>
                    </div>`;
            }

            return `
                <div id="heladeria-structure-section" style="margin-top:12px; padding:12px; background:#fafafa; border:1px solid #e0e0e0; border-radius:8px;">
                    <div style="font-weight:600; font-size:0.88em; color:#e65100; margin-bottom:3px;">🍦 Base del producto</div>
                    <p style="font-size:0.79em; color:#aaa; margin-bottom:8px; line-height:1.4;">
                        <strong style="color:#1565c0;">Fijo</strong>: siempre incluido (ej: vaso). &nbsp;
                        <strong style="color:#e65100;">Por grupo</strong>: el cliente elige cuáles en la venta (ej: 3 helados).
                    </p>
                    <div id="heladeria-struct-items">${itemsHtml}</div>
                    ${addFormHtml}
                </div>`;
        }

        function heladeriaSetAddMode(mode) {
            _heladeriaAddMode = mode;
            _heladeriaRenderStructure();
        }

        function heladeriaConfirmAddFixed() {
            const code = (document.getElementById('hel-add-fixed-code')?.value || '').trim();
            const qty = parseFloat(document.getElementById('hel-add-fixed-qty')?.value) || 1;
            if (!code) { showToast('warning', 'Falta insumo', 'Selecciona un insumo de la lista'); return; }
            const insumo = products.find(p => p.code === code);
            if (!insumo) return;
            if (_heladeriaStructureDraft.find(s => s.type === 'fixed' && s.code === code)) {
                showToast('warning', 'Duplicado', `"${insumo.name}" ya está en la lista`); return;
            }
            _heladeriaStructureDraft.push({ type: 'fixed', code, name: insumo.name, qty });
            _heladeriaAddMode = null;
            _heladeriaRenderStructure();
        }

        function heladeriaConfirmAddCategory() {
            const groupId = (document.getElementById('hel-add-cat-name')?.value || '').trim();
            const qty = parseInt(document.getElementById('hel-add-cat-qty')?.value) || 1;
            if (!groupId) { showToast('warning', 'Falta grupo', 'Selecciona un grupo de la lista'); return; }
            const group = ingredientGroups.find(g => g.id === groupId);
            if (!group) { showToast('warning', 'Grupo no encontrado', ''); return; }
            if (_heladeriaStructureDraft.find(s => s.type === 'category' && s.groupId === groupId)) {
                showToast('warning', 'Duplicado', `"${group.name}" ya está en la estructura`); return;
            }
            _heladeriaStructureDraft.push({ type: 'category', category: group.name, groupId, qty });
            _heladeriaAddMode = null;
            _heladeriaRenderStructure();
        }

        function heladeriaRemoveItem(index) {
            _heladeriaStructureDraft.splice(index, 1);
            _heladeriaRenderStructure();
        }

        // ═══ MODAL DE ARMADO EN VENTA ════════════════════════════════════

        function openHeladeriaArmadoModal(product) {
            _heladeriaArmadoProduct = product;
            _heladeriaArmadoSelections = {};
            const struct = _normalizeStructure(product.heladeriaStructure);
            struct.filter(s => s.type === 'category').forEach(s => {
                _heladeriaArmadoSelections[s.category] = [];
            });

            const title = document.getElementById('heladeria-armado-title');
            const body = document.getElementById('heladeria-armado-body');
            if (title) title.textContent = `🍦 Armar: ${product.name}`;

            body.innerHTML = struct.map(s => {
                if (s.type === 'fixed') {
                    return `
                        <div style="display:flex;align-items:center;gap:10px;padding:10px 14px;background:#f0fdf4;border:1.5px solid #86efac;border-radius:12px;margin-bottom:10px;">
                            <span style="font-size:1.2em;">📦</span>
                            <div style="flex:1;">
                                <div style="font-weight:700;font-size:0.88em;color:#15803d;">${s.name}</div>
                                <div style="font-size:0.72em;color:#4ade80;">× ${s.qty} — siempre incluido</div>
                            </div>
                            <span style="background:#16a34a;color:#fff;padding:2px 10px;border-radius:20px;font-size:0.7em;font-weight:700;">✓</span>
                        </div>`;
                }
                const color = s.groupId
                    ? (ingredientGroups.find(g => g.id === s.groupId)?.color || _categoryColor(s.category))
                    : _categoryColor(s.category);
                const catId = _catId(s.category);
                const groupForSlot = s.groupId ? ingredientGroups.find(g => g.id === s.groupId) : null;
                const insumos = products.filter(p => {
                    if (!p.isComponent || Number(p.stock || 0) <= 0) return false;
                    if (s.groupId) {
                        // 1. Coincidencia directa por groupId
                        if (p.ingredientGroupId === s.groupId) return true;
                        // 2. Fallback: nombre de categoría del insumo igual al nombre del grupo
                        const groupName = groupForSlot ? groupForSlot.name : s.category;
                        if ((p.category || '').toLowerCase() === groupName.toLowerCase()) return true;
                        // 3. Fallback: nombre de categoría del insumo igual a s.category
                        if ((p.category || '').toLowerCase() === s.category.toLowerCase()) return true;
                        return false;
                    }
                    return (p.category || 'General') === s.category;
                });
                const catSafe = s.category.replace(/'/g, "\\'").replace(/"/g, '&quot;');
                const colorSafe = color.replace(/'/g, "\\'");
                if (insumos.length === 0) {
                    return `<div style="margin-bottom:16px;padding:14px;background:#fff3f3;border-radius:12px;border:1.5px solid #fecaca;">
                        <div style="font-weight:700;color:#dc2626;margin-bottom:4px;">⚠️ ${s.category}</div>
                        <p style="font-size:0.8em;color:#9ca3af;margin:0;">Sin insumos disponibles en esta categoría.</p>
                    </div>`;
                }
                const dots = Array.from({length: s.qty}, (_, i) =>
                    `<span id="hdot-${catId}-${i}" style="display:inline-block;width:10px;height:10px;border-radius:50%;background:#e2e8f0;transition:background .2s;"></span>`
                ).join('');
                const cards = insumos.map(ins => `
                    <button onclick="toggleHeladeriaIngrediente('${catSafe}','${ins.code}','${ins.name.replace(/'/g,"\\'")}',${s.qty},'${colorSafe}')"
                        id="armado-btn-${catId}-${ins.code}"
                        style="padding:12px 10px;border-radius:12px;border:2px solid #e2e8f0;background:#fff;cursor:pointer;text-align:left;width:100%;transition:all .15s;">
                        <div style="font-weight:700;font-size:0.88em;color:#1e293b;margin-bottom:2px;">${ins.name}</div>
                        <div style="font-size:0.72em;color:#94a3b8;">${ins.stock} disponibles</div>
                    </button>`
                ).join('');
                return `
                    <div style="margin-bottom:22px;">
                        <div style="display:flex;align-items:center;gap:8px;margin-bottom:10px;">
                            <span style="background:${color};color:#fff;padding:4px 12px;border-radius:20px;font-size:0.78em;font-weight:700;">${s.category}</span>
                            <span id="armado-count-${catId}" style="font-size:0.8em;color:#64748b;">Elige ${s.qty}</span>
                            <span style="display:flex;gap:4px;margin-left:auto;align-items:center;">${dots}</span>
                        </div>
                        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">${cards}</div>
                    </div>`;
            }).join('');

            _updateHeladeriaArmadoStatus();

            // Aplicar color primario del usuario al header y botón confirmar
            const primaryColor = (settings && settings.primaryColor) ? settings.primaryColor : '#2563eb';
            const shade = (hex, pct) => {
                const num = parseInt(hex.replace('#',''), 16);
                const r = Math.min(255, Math.max(0, (num >> 16) + pct));
                const g = Math.min(255, Math.max(0, ((num >> 8) & 0xff) + pct));
                const b = Math.min(255, Math.max(0, (num & 0xff) + pct));
                return '#' + [r,g,b].map(v => v.toString(16).padStart(2,'0')).join('');
            };
            const darkerColor = shade(primaryColor, -40);
            const armadoHeader = document.getElementById('heladeria-armado-header');
            if (armadoHeader) armadoHeader.style.background = `linear-gradient(135deg, ${primaryColor} 0%, ${darkerColor} 100%)`;
            const confirmBtn = document.getElementById('heladeria-armado-confirm-btn');
            if (confirmBtn) confirmBtn.style.background = `linear-gradient(135deg, ${primaryColor}, ${darkerColor})`;

            const modal = document.getElementById('heladeria-armado-modal');
            if (modal) modal.classList.remove('hidden');
        }

        function toggleHeladeriaIngrediente(category, code, name, maxQty, color) {
            const sel = _heladeriaArmadoSelections[category] || [];
            const idx = sel.findIndex(x => x.code === code);
            const catKey = _catId(category);
            const btn = document.getElementById(`armado-btn-${catKey}-${code}`);
            const resolvedColor = color || _categoryColor(category);
            if (idx >= 0) {
                // Deseleccionar
                sel.splice(idx, 1);
                if (btn) {
                    btn.style.background = '#fff';
                    btn.style.borderColor = '#e2e8f0';
                    const d0 = btn.querySelector('div');
                    const d1 = btn.querySelectorAll('div')[1];
                    if (d0) d0.style.color = '#1e293b';
                    if (d1) d1.style.color = '#94a3b8';
                }
            } else {
                if (sel.length >= maxQty) {
                    showToast('warning', 'Límite alcanzado', `Máximo ${maxQty} de "${category}"`);
                    return;
                }
                sel.push({ code, name, qty: 1 });
                if (btn) {
                    btn.style.background = resolvedColor;
                    btn.style.borderColor = resolvedColor;
                    const d0 = btn.querySelector('div');
                    const d1 = btn.querySelectorAll('div')[1];
                    if (d0) d0.style.color = '#fff';
                    if (d1) d1.style.color = 'rgba(255,255,255,.75)';
                }
            }
            _heladeriaArmadoSelections[category] = sel;
            // Actualizar puntos de progreso
            for (let i = 0; i < maxQty; i++) {
                const dot = document.getElementById(`hdot-${catKey}-${i}`);
                if (dot) dot.style.background = i < sel.length ? resolvedColor : '#e2e8f0';
            }
            // Actualizar contador
            const counter = document.getElementById(`armado-count-${catKey}`);
            if (counter) counter.textContent = sel.length >= maxQty ? `✓ ${sel.length}/${maxQty}` : `Elige ${maxQty - sel.length} más`;
            _updateHeladeriaArmadoStatus();
        }

        function _updateHeladeriaArmadoStatus() {
            if (!_heladeriaArmadoProduct) return;
            const struct = _normalizeStructure(_heladeriaArmadoProduct.heladeriaStructure);
            const categoryItems = struct.filter(s => s.type === 'category');
            let allDone = true;
            const parts = [];
            categoryItems.forEach(s => {
                const sel = (_heladeriaArmadoSelections[s.category] || []).length;
                const done = sel >= s.qty;
                if (!done) allDone = false;
                const color = _categoryColor(s.category);
                parts.push(`<span style="padding:3px 10px;border-radius:20px;font-size:0.75em;font-weight:700;background:${done ? color : '#f1f5f9'};color:${done ? '#fff' : '#64748b'};transition:all .2s;">${done ? '✓ ' : ''}${s.category}: ${sel}/${s.qty}</span>`);
            });
            if (categoryItems.length === 0) allDone = true;
            const statusEl = document.getElementById('heladeria-armado-status');
            if (statusEl) statusEl.innerHTML = parts.join('');
            const confirmBtn = document.getElementById('heladeria-armado-confirm-btn');
            if (confirmBtn) {
                confirmBtn.disabled = !allDone;
                confirmBtn.style.opacity = allDone ? '1' : '.45';
                confirmBtn.style.cursor = allDone ? 'pointer' : 'not-allowed';
            }
        }

        function closeHeladeriaArmadoModal() {
            _heladeriaArmadoProduct = null;
            _heladeriaArmadoSelections = {};
            const modal = document.getElementById('heladeria-armado-modal');
            if (modal) modal.classList.add('hidden');
        }

        function confirmHeladeriaArmado() {
            if (!_heladeriaArmadoProduct) return;
            const struct = _normalizeStructure(_heladeriaArmadoProduct.heladeriaStructure);
            // Fijos: siempre incluidos
            const fixedIngredients = struct
                .filter(s => s.type === 'fixed')
                .map(s => ({ code: s.code, name: s.name, qty: s.qty }));
            // Elegidos por el cliente
            const chosenIngredients = [];
            Object.values(_heladeriaArmadoSelections).forEach(items => {
                items.forEach(item => chosenIngredients.push({ code: item.code, name: item.name, qty: 1 }));
            });
            const customIngredients = [...fixedIngredients, ...chosenIngredients];

            const product = _heladeriaArmadoProduct;
            const existing = currentCart.find(i =>
                i.code === product.code &&
                JSON.stringify(i.customIngredients) === JSON.stringify(customIngredients)
            );
            if (existing) {
                existing.quantity += 1;
            } else {
                currentCart.push({ ...product, quantity: 1, customIngredients });
            }
            closeHeladeriaArmadoModal();
            updateCartTable();
            updateProductsGrid();
            showToast(`${product.name} agregado`, 'success');
        }

        // Exponer funciones globalmente
        window.openHeladeriaArmadoModal = openHeladeriaArmadoModal;
        window.toggleHeladeriaIngrediente = toggleHeladeriaIngrediente;
        window.closeHeladeriaArmadoModal = closeHeladeriaArmadoModal;
        window.confirmHeladeriaArmado = confirmHeladeriaArmado;
        window.renderHeladeriaStructureForm = renderHeladeriaStructureForm;
        window.getHeladeriaStructureFromForm = getHeladeriaStructureFromForm;
        window.heladeriaSetAddMode = heladeriaSetAddMode;
        window.heladeriaConfirmAddFixed = heladeriaConfirmAddFixed;
        window.heladeriaConfirmAddCategory = heladeriaConfirmAddCategory;
        window.heladeriaRemoveItem = heladeriaRemoveItem;
        // ══════════════════════════════════════════════════════════════════

        async function loadCustomerGestiones() {
            const list = document.getElementById('customer-gestiones-list');
            if (!selectedCustomer || !list) return;
            list.innerHTML = '<div style="padding:6px;color:#666;">Cargando gestiones...</div>';
            try {
                const data = await window.apiGet(`/customers/${selectedCustomer.id}/gestiones`);
                if (!data || data.length === 0) {
                    list.innerHTML = '<div style="padding:6px;color:#666;">Sin gestiones registradas</div>';
                    return;
                }
                list.innerHTML = data.map(g => {
                    const when = g.created_at ? new Date(g.created_at).toLocaleString() : '';
                    const who = g.created_by || '';
                    const note = String(g.note || '').replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
                    return `<div style="padding:6px;border-bottom:1px solid #eee;">
                        <div style="font-size:12px;color:#555;">${when}${who ? ' · ' + who : ''}</div>
                        <div>${note}</div>
                    </div>`;
                }).join('');
            } catch (e) {
                list.innerHTML = '<div style="padding:6px;color:#a00;">Error cargando gestiones</div>';
            }
        }

        async function saveCustomerGestion() {
            if (!selectedCustomer) { if (typeof showToast === 'function') showToast('error','Cliente no seleccionado','Selecciona un cliente'); return; }
            const input = document.getElementById('customer-gestion-note');
            const note = (input && input.value || '').trim();
            if (!note) { if (typeof showToast === 'function') showToast('error','Nota requerida','Escribe una gestión'); return; }
            try {
                await window.apiPost(`/customers/${selectedCustomer.id}/gestiones`, { note, type: 'nota' });
                if (input) input.value = '';
                await loadCustomerGestiones();
                if (typeof showToast === 'function') showToast('success','Gestión guardada','Se registró en el servidor');
            } catch (e) {
                if (typeof showToast === 'function') showToast('error','Error','No se pudo guardar la gestión');
            }
        }

        function applyManualDiscount() {
            const amountEl = document.getElementById('discount-amount-input');
            if (!amountEl) return;
            const rawValue = amountEl.value || '';
            let discountAmount = parsePriceInput(rawValue) || 0;

            const subtotal = currentCart.reduce((sum, item) => {
                const mode = item.unitMode || 'unit';
                let effQty = Number(item.quantity || 0);
                if (mode === 'kg') effQty = Number(item.weightKg || 0);
                if (mode === 'g') effQty = (Number(item.weightGrams || 0) || 0) / 1000;
                return sum + (toMoneyNumber(item.price || 0) * (isNaN(effQty) ? 0 : effQty));
            }, 0);

            if (discountAmount > 0 && discountAmount < 10 && subtotal >= 1000) {
                discountAmount = discountAmount * 1000;
            }

            if (discountAmount > 0) {
                if (discountAmount > subtotal) {
                    alert('El descuento no puede ser mayor al subtotal');
                    amountEl.value = '';
                    discountAmount = 0;
                }
            }

            manualDiscount.amount = discountAmount > 0 ? discountAmount : 0;
            manualDiscount.percentage = 0;
            manualDiscount.reason = '';
            updateCartTable();
        }

        function applyManualDiscountByAmount() {
            applyManualDiscount();
        }

async function completeSale() {
            if (currentCart.length === 0) {
                alert('El carrito está vacío');
                return;
            }

            // Verificar que haya empleado seleccionado (obligatorio)
            const empSelEl = document.getElementById('cart-employee-select');
            const empSelVal = empSelEl ? empSelEl.value : '';
            if (!empSelVal) {
                alert('Debes seleccionar el empleado que atiende la venta');
                if (empSelEl) {
                    empSelEl.style.borderColor = 'var(--danger, #dc3545)';
                    empSelEl.focus();
                }
                return;
            }
            selectedEmployee = empSelVal;
            const employeeObj = employees.find(e => String(e.id) === String(selectedEmployee));

            // Verificar que la caja esté abierta antes de vender
            if (!cashRegister.isOpen) {
                alert('Debe abrir la caja antes de registrar una venta');
                return;
            }

            const getEffQtyFromCartItem = (item) => {
                try {
                    const mode = item.unitMode || 'unit';
                    let effQty = Number(item.quantity || 0);
                    if (mode === 'kg') effQty = Number(item.weightKg || 0);
                    if (mode === 'g') effQty = (Number(item.weightGrams || 0) || 0) / 1000;
                    return Number.isFinite(effQty) ? effQty : 0;
                } catch (_) {
                    return 0;
                }
            };

            // Validar stock suficiente para cada producto del carrito
            const insufficientItem = currentCart.find(item => {
                const product = products.find(p => p.code === item.code);
                const effQty = getEffQtyFromCartItem(item);
                if (!product) return true;
                if (product.variablePrice) return false; // precio variable = stock ilimitado
                if (settings.recipesEnabled && product.isComponent) return true;
                const hasRecipe = settings.recipesEnabled && !product.isComponent && Array.isArray(product.recipe) && product.recipe.length > 0;
                if (hasRecipe) return false; // la validación de insumos se hace abajo
                return (Number(product.stock || 0) < effQty);
            });
            if (insufficientItem) {
                const product = products.find(p => p.code === insufficientItem.code);
                const available = product ? product.stock : 0;
                const requested = getEffQtyFromCartItem(insufficientItem);
                if (product && settings.recipesEnabled && product.isComponent) {
                    alert(`"${product.name || product.code}" está marcado como insumo y no se vende`);
                } else {
                    alert(`Stock insuficiente para ${insufficientItem.name || insufficientItem.code}. Disponible: ${available}, solicitado: ${requested}`);
                }
                return;
            }

            const recipeRequirements = (() => {
                if (!settings.recipesEnabled) return new Map();
                const req = new Map();
                for (const item of currentCart) {
                    const product = products.find(p => p.code === item.code);
                    if (!product || product.isComponent) continue;
                    const effQty = getEffQtyFromCartItem(item);
                    if (!(effQty > 0)) continue;

                    // Heladería: usar customIngredients si el item los tiene
                    if (settings.heladeriaEnabled && Array.isArray(item.customIngredients) && item.customIngredients.length > 0) {
                        for (const ci of item.customIngredients) {
                            const code = String(ci.code || '').trim();
                            const qty = Number(ci.qty || 1);
                            if (!code) continue;
                            req.set(code, (Number(req.get(code) || 0) + (effQty * qty)));
                        }
                        continue;
                    }

                    // Receta fija normal
                    const recipe = Array.isArray(product.recipe) ? product.recipe : [];
                    for (const r of recipe) {
                        const code = String((r && (r.code || r.sku || r.productCode)) || '').trim();
                        const qty = Number((r && (r.qty || r.quantity)) || 0);
                        if (!code || !(qty > 0)) continue;
                        req.set(code, (Number(req.get(code) || 0) + (effQty * qty)));
                    }
                }
                return req;
            })();

            if (settings.recipesEnabled && recipeRequirements.size) {
                for (const [code, needed] of recipeRequirements.entries()) {
                    const p = products.find(x => x.code === code);
                    if (!p) {
                        alert(`Falta un insumo de la receta: ${code}. Cree el producto insumo primero.`);
                        return;
                    }
                    const available = Number(p.stock || 0);
                    if (available + 1e-9 < Number(needed || 0)) {
                        alert(`Stock insuficiente del insumo ${p.name || code}. Disponible: ${available}, requerido: ${needed}`);
                        return;
                    }
                }
            }
            
            if (!selectedPaymentMethod) {
                alert('Seleccione un método de pago');
                return;
            }
            
    if (selectedPaymentMethod === 'efectivo') {
        const cashInput = document.getElementById('cash-amount').value || '';
        let cashAmount = parsePriceInput(cashInput) || 0;
        const totalText = document.getElementById('cart-total').textContent || '';
        const total = parsePriceInput(totalText) || 0;

                // Asumir miles en COP si el total es mayor a 1000 y el efectivo ingresado < 1000
                if (settings.currency === 'COP' && cashAmount > 0 && cashAmount < 1000 && total >= 1000) {
                    cashAmount = cashAmount * 1000;
                }

        if (cashAmount < total) {
            alert('El monto recibido es menor que el total');
            return;
        }
    } else if (selectedPaymentMethod === 'mixto') {
        const cashInput = document.getElementById('mixed-cash-amount').value || '';
        const nequiInput = document.getElementById('mixed-nequi-amount').value || '';
        let cashAmount = parsePriceInput(cashInput) || 0;
        let nequiAmount = parsePriceInput(nequiInput) || 0;
        const totalText = document.getElementById('cart-total').textContent || '';
        const total = parsePriceInput(totalText) || 0;
        if (settings.currency === 'COP' && total >= 1000) {
            if (cashAmount > 0 && cashAmount < 1000) cashAmount *= 1000;
            if (nequiAmount > 0 && nequiAmount < 1000) nequiAmount *= 1000;
        }
        if (nequiAmount > 0 && !selectedMixedApp) {
            alert('Seleccione Nequi o Daviplata para el pago mixto');
            return;
        }
        if ((cashAmount + nequiAmount) < total) {
            alert('Los montos en efectivo y Nequi no cubren el total');
            return;
        }
    } else if (selectedPaymentMethod === 'transferencia') {
        if (!selectedTransferApp) {
            alert('Seleccione la aplicación de transferencia (Nequi o Daviplata)');
            return;
        }
    } else if (selectedPaymentMethod === 'credito') {
        if (!selectedCreditApp) {
            alert('Seleccione la aplicación de crédito (Sistecredito o Addi)');
            return;
        }
    }
            
            const inferSelectedApp = (sectionId) => {
                try {
                    const section = document.getElementById(sectionId);
                    if (!section) return null;
                    const el = section.querySelector('.payment-app.selected');
                    if (!el) return null;
                    return (el.getAttribute('data-app') || '').toLowerCase().trim() || null;
                } catch (_) {
                    return null;
                }
            };
            if (selectedPaymentMethod === 'transferencia') {
                selectedTransferApp = selectedTransferApp || inferSelectedApp('transfer-details') || 'nequi';
            }
            if (selectedPaymentMethod === 'mixto') {
                selectedMixedApp = selectedMixedApp || inferSelectedApp('mixed-details') || 'nequi';
            }
            if (selectedPaymentMethod === 'credito') {
                selectedCreditApp = selectedCreditApp || inferSelectedApp('credit-details') || 'sistecredito';
            }

            const subtotal = currentCart.reduce((sum, item) => {
                const mode = item.unitMode || 'unit';
                let effQty = Number(item.quantity || 0);
                if (mode === 'kg') effQty = Number(item.weightKg || 0);
                if (mode === 'g') effQty = (Number(item.weightGrams || 0) || 0) / 1000;
                return sum + (toMoneyNumber(item.price) * (isNaN(effQty) ? 0 : effQty));
            }, 0);
            const totalCost = currentCart.reduce((sum, item) => {
                const mode = item.unitMode || 'unit';
                let effQty = Number(item.quantity || 0);
                if (mode === 'kg') effQty = Number(item.weightKg || 0);
                if (mode === 'g') effQty = (Number(item.weightGrams || 0) || 0) / 1000;
                return sum + ((toMoneyNumber(item.cost || 0) * (isNaN(effQty) ? 0 : effQty)));
            }, 0);
            
            // Aplicar descuento manual si existe
            let discountAmount = 0;
            if (manualDiscount.percentage > 0) {
                discountAmount = subtotal * (manualDiscount.percentage / 100);
            } else if (manualDiscount.amount > 0) {
                discountAmount = manualDiscount.amount;
            }
            
            const ivaAmount = settings.ivaEnabled ? (subtotal - discountAmount) * (settings.ivaPercentage / 100) : 0;
            const total = subtotal - discountAmount + ivaAmount;
            const profit = total - totalCost - ivaAmount;
            
    const sale = {
        id: Date.now().toString(),
        date: new Date().toISOString(),
                items: currentCart.map(item => ({
                    ...item,
                    imei: products.find(p => p.code === item.code)?.imei
                })),
                invoiceNumber: window.USE_API ? null : getNextInvoiceNumber(currentUser.store),
                subtotal: subtotal,
                discount: discountAmount,
                discountReason: manualDiscount.reason,
                iva: ivaAmount,
                total: total,
                totalCost: totalCost,
                profit: profit,
        cashier: (currentUser && (currentUser.name || currentUser.username)) || 'desconocido',
        paymentMethod: (function() {
            if (selectedPaymentMethod === 'credito') return selectedCreditApp;
            if (selectedPaymentMethod === 'transferencia') return selectedTransferApp;
            return selectedPaymentMethod;
        })(),
        cashReceived: (function(){
            if (selectedPaymentMethod === 'efectivo') {
                let v = parsePriceInput(document.getElementById('cash-amount').value || '') || 0;
                if (settings.currency === 'COP' && v > 0 && v < 1000 && total >= 1000) {
                    v = v * 1000;
                }
                return v;
            } else if (selectedPaymentMethod === 'mixto') {
                let v = parsePriceInput(document.getElementById('mixed-cash-amount').value || '') || 0;
                if (settings.currency === 'COP' && v > 0 && v < 1000 && total >= 1000) {
                    v = v * 1000;
                }
                return v;
            } else {
                return 0;
            }
        })(),
        paymentBreakdown: (function(){
            if (selectedPaymentMethod === 'mixto') {
                let cash = parsePriceInput(document.getElementById('mixed-cash-amount').value || '') || 0;
                let nequi = parsePriceInput(document.getElementById('mixed-nequi-amount').value || '') || 0;
                if (settings.currency === 'COP' && total >= 1000) {
                    if (cash > 0 && cash < 1000) cash *= 1000;
                    if (nequi > 0 && nequi < 1000) nequi *= 1000;
                }
                return { cash, digital: nequi, app: selectedMixedApp || 'nequi' };
            } else if (selectedPaymentMethod === 'transferencia') {
                    const transfer = total;
                    return { transfer, app: selectedTransferApp || 'nequi' };
            } else if (selectedPaymentMethod === 'credito') {
                    const credit = total;
                    return { credit, app: selectedCreditApp || 'sistecredito' };
            } else {
                return null;
            }
        })(),
                customer: selectedCustomer || (customers && customers.length ? customers[0] : { id: '1', name: 'Cliente General', email: '', phone: '', address: '', purchases: 0, totalSpent: 0 }),
                user: currentUser.username,
                store: currentUser.store,
                currency: settings.currency,
                exchangeRate: settings.currency !== 'COP' ? settings.exchangeRate : 1,
                employee_id: selectedEmployee || null,
                employee_name: employeeObj ? (employeeObj.name || employeeObj.username) : (empSelEl ? empSelEl.options[empSelEl.selectedIndex]?.text : null)
            };

            sale.payments = (function() {
                try {
                    const b = sale.paymentBreakdown;
                    if (!b) return [];
                    if (selectedPaymentMethod === 'mixto') {
                        const arr = [];
                        const cash = Number(b.cash) || 0;
                        const digital = Number(b.digital) || 0;
                        if (cash > 0) arr.push({ method: 'cash', amount: cash });
                        if (digital > 0) arr.push({ method: b.app || 'nequi', amount: digital });
                        return arr;
                    }
                    if (selectedPaymentMethod === 'transferencia') {
                        return [{ method: b.app || 'nequi', amount: Number(b.transfer) || 0 }];
                    }
                    if (selectedPaymentMethod === 'credito') {
                        return [{ method: b.app || 'sistecredito', amount: Number(b.credit) || 0 }];
                    }
                    return [];
                } catch (_) {
                    return [];
                }
            })();
            
            // Actualizar estadísticas del cliente
            if (selectedCustomer && selectedCustomer.id !== '1') {
                selectedCustomer.purchases += 1;
                selectedCustomer.totalSpent += total;
                
                // Guardar cambios en el cliente
                const customerIndex = customers.findIndex(c => c.id === selectedCustomer.id);
                if (customerIndex !== -1) {
                    customers[customerIndex] = selectedCustomer;
                }
            }
            
            if (!window.USE_API) {
                currentCart.forEach(cartItem => {
                    const product = products.find(p => p.code === cartItem.code);
                    const effQty = getEffQtyFromCartItem(cartItem);
                    if (product) {
                        const isRecipeProduct = settings.recipesEnabled && !product.isComponent && Array.isArray(product.recipe) && product.recipe.length > 0;
                        if (isRecipeProduct) return; // stock virtual, lo descuentan los insumos abajo
                        product.stock -= effQty;
                        registerMovement(
                            cartItem.code,
                            'out',
                            effQty,
                            currentUser.username,
                            `Factura #${sale.invoiceNumber}`
                        );
                    }
                });
            }

            // Descontar insumos de receta SIEMPRE (independiente de USE_API)
            // porque los insumos son locales aunque el resto vaya al servidor
            if (settings.recipesEnabled && recipeRequirements.size) {
                for (const [code, qty] of recipeRequirements.entries()) {
                    const p = products.find(x => x.code === code);
                    if (!p) continue;
                    const q = Number(qty || 0);
                    if (!(q > 0)) continue;
                    p.stock -= q;
                    // Bloquear por 60s para que syncFetchProductsAndReplace no sobreescriba con datos viejos del servidor
                    p._localLockUntil = Date.now() + 60000;
                    p.updated_at = new Date().toISOString();
                    // Determinar si este código vino de customIngredients (heladería) o receta fija
                    const isHeladeriaItem = settings.heladeriaEnabled && currentCart.some(ci =>
                        Array.isArray(ci.customIngredients) && ci.customIngredients.some(x => x.code === code)
                    );
                    registerMovement(
                        code,
                        'out',
                        q,
                        currentUser.username,
                        `Factura #${sale.invoiceNumber} (${isHeladeriaItem ? 'Heladería' : 'Receta'})`
                    );
                }
                saveToLocalStorage(); // persistir inmediatamente antes de cualquier navegación

                // Alerta de insumos con stock bajo tras la venta
                const threshold = settings.alertThreshold || 5;
                const lowInsumos = [];
                for (const [code] of recipeRequirements.entries()) {
                    const p = products.find(x => x.code === code);
                    if (p && (Number(p.stock) || 0) < threshold) {
                        lowInsumos.push(`${p.name}: ${Number(p.stock || 0).toFixed(p.stockUnit === 'kg' ? 3 : 0)} ${p.stockUnit === 'kg' ? 'kg' : 'u'}`);
                    }
                }
                if (lowInsumos.length) {
                    setTimeout(() => {
                        showWarning('⚠️ Insumos con stock bajo', lowInsumos.join(' | '), 8000);
                    }, 1500);
                }
            }

            // Guardar en Servidor (API) si está habilitado
            if (window.USE_API) {
                try {
                     const accId = window.POS_ACCOUNT_ID || localStorage.getItem('account_id') || 'default';
                     // Usar la tienda del usuario actual o 'principal' por defecto
                     const storeId = (currentUser && currentUser.store) || 'principal';
                     
                     const serverSale = {
                         total: Number(sale.total) || 0,
                         cashier_user: sale.user,
                         employee_id: sale.employee_id || null,
                         employee_name: sale.employee_name || null,
                         store: storeId,
                         payment_method: (sale && sale.paymentMethod) || selectedPaymentMethod,
                         payments: (function() {
                            try {
                              const baseMethod = String(((sale && sale.paymentMethod) || selectedPaymentMethod || '')).toLowerCase();
                              if (Array.isArray(sale.payments) && sale.payments.length) {
                                return sale.payments;
                              }
                              const b = sale.paymentBreakdown || null;
                              if (!b || typeof b !== 'object') return undefined;
                              if (baseMethod === 'mixto' || baseMethod === 'mixed') {
                                const arr = [];
                                const cash = Number(b.cash) || 0;
                                const digital = Number(b.digital) || 0;
                                if (cash > 0) arr.push({ method: 'cash', amount: cash });
                                if (digital > 0) arr.push({ method: b.app || 'nequi', amount: digital });
                                return arr;
                              }
                              if (baseMethod === 'transferencia' || baseMethod === 'transfer' || baseMethod === 'nequi' || baseMethod === 'daviplata') {
                                let amount = Number(b.transfer) || 0;
                                if (!(amount > 0)) amount = Number(sale.total) || 0;
                                return [{ method: b.app || (baseMethod === 'daviplata' ? 'daviplata' : 'nequi'), amount }];
                              }
                              if (baseMethod === 'credito' || baseMethod === 'sistecredito' || baseMethod === 'addi') {
                                let amount = Number(b.credit) || 0;
                                if (!(amount > 0)) amount = Number(sale.total) || 0;
                                return [{ method: b.app || (baseMethod === 'addi' ? 'addi' : 'sistecredito'), amount }];
                              }
                              return undefined;
                            } catch (e) {
                              return undefined;
                            }
                         })(),
                         customer_id: (selectedCustomer && selectedCustomer.id && selectedCustomer.id !== '1') ? selectedCustomer.id : undefined,
                         items: sale.items.map(item => {
                            const code = String(item.code || item.sku || '').trim();
                            const local = products.find(p => p.code === code);
                            const pid = Number(item.product_id || item.id || (local && local.id));
                            const mode = item.unitMode || 'unit';
                            let effQty = Number(item.quantity || 0);
                            if (mode === 'kg') effQty = Number(item.weightKg || 0);
                            if (mode === 'g') effQty = (Number(item.weightGrams || 0) || 0) / 1000;
                            return {
                                product_id: Number.isFinite(pid) ? pid : undefined,
                                sku: code,
                                product_name: item.name || (local && local.name) || code,
                                qty: Number.isFinite(effQty) && effQty > 0 ? effQty : 1,
                                price: Number(String(item.price).replace(/,/g,'.')),
                                cost: Number(String(item.cost || 0).replace(/,/g,'.'))
                            };
                         })
                      };
                     
                     // Usar apiPost si está disponible, o fallback
                     let res;
                     if (window.apiPost) {
                        res = await window.apiPost('/sales', serverSale);
                     } else {
                        // Fallback simple fetch
                        const r = await fetch(`${window.API_BASE || '/api'}/sales`, {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json', 'X-Account-ID': accId },
                            body: JSON.stringify(serverSale)
                        });
                        if (!r.ok) throw new Error(`HTTP ${r.status}`);
                        res = await r.json();
                     }

                     if (res && (res.ok || res.sale_id)) {
                         if (res.invoice_number !== undefined && res.invoice_number !== null && String(res.invoice_number).trim()) {
                             sale.invoiceNumber = String(res.invoice_number).trim();
                         } else if (res.invoiceNumber !== undefined && res.invoiceNumber !== null && String(res.invoiceNumber).trim()) {
                             sale.invoiceNumber = String(res.invoiceNumber).trim();
                         }
                         if (!sale.invoiceNumber) {
                             try { sale.invoiceNumber = getNextInvoiceNumber(currentUser.store); } catch (_) {}
                         }
                         sale.server_id = res.sale_id;
                         
                         const invLabel = sale.invoiceNumber || (sale.server_id ? String(sale.server_id) : sale.id.substring(0, 6));
                         sale.items.forEach(cartItem => {
                             const product = products.find(p => p.code === cartItem.code);
                             const effQty = getEffQtyFromCartItem(cartItem);
                             if (product) {
                                 const isRecipeProduct = settings.recipesEnabled && !product.isComponent && Array.isArray(product.recipe) && product.recipe.length > 0;
                                 if (isRecipeProduct) return;
                                 product.stock -= effQty;
                                 registerMovement(
                                     cartItem.code,
                                     'out',
                                     effQty,
                                     currentUser.username,
                                     `Factura #${invLabel}`
                                 );
                             }
                         });
                        // Descuento de insumos ya hecho antes de este bloque (independiente de USE_API)

                         sales.push(sale);
                         saveToLocalStorage();
                         
                         generateInvoice(sale);

                         // IMPRESIÓN AUTOMÁTICA RECIBO (Android=RawBT / Windows=Térmica)
                         const printCheckbox = document.getElementById('print-receipt');
                         if (printCheckbox && printCheckbox.checked) {
                             const ua = navigator.userAgent || '';
                             const uad = navigator.userAgentData;
                             const platform = (uad && uad.platform) ? String(uad.platform).toLowerCase() : '';
                             const isAndroid = /android/i.test(ua) || platform.includes('android');
                             const isWindows = platform.includes('windows') || /win/i.test(ua);
                             if (isAndroid && window.printReceiptRawBT) {
                                 setTimeout(() => {
                                     window.printReceiptRawBT(sale).catch(() => {});
                                 }, 500);
                             } else if (isWindows && window.printReceiptWindows) {
                                 setTimeout(() => {
                                     window.printReceiptWindows(sale);
                                 }, 500);
                             }
                         }

                         showSaleSummary(sale);
                         resetSale();

                         // Actualizar métricas y UI global tras venta exitosa
                         if (window.updateDashboardMetrics) window.updateDashboardMetrics();
                        if (window.updateCashRegisterUI) window.updateCashRegisterUI();

                         return;
                     } else {
                         throw new Error(res.message || 'Error desconocido del servidor');
                     }
                } catch (e) {
                    console.error('Error guardando venta en servidor:', e);
                    alert('Error al guardar venta en servidor: ' + e.message);
                    return;
                }
            }

            // Guardar en Firebase primero
            if (window.FirebasePOS && window.FirebasePOS.saveSaleToFirebase) {
                window.FirebasePOS.saveSaleToFirebase(sale).then(async firebaseId => {
                    if (firebaseId) {
                        
                        // Agregar al array local solo después de guardar en Firebase
                        sales.push(sale);
                        saveToLocalStorage();
                        
                        // Registrar movimiento de caja por efectivo
                        if (cashRegister.isOpen) {
                            if (selectedPaymentMethod === 'efectivo') {
                                const incomeCop = settings.currency !== 'COP' ? (total * settings.exchangeRate) : total;
                                registerCashMovement('Factura #' + sale.invoiceNumber, incomeCop, 0, 'income');
                            } else if (selectedPaymentMethod === 'mixto') {
                                const cashPart = sale.cashReceived || 0;
                                if (cashPart > 0) {
                                    const incomeCop = settings.currency !== 'COP' ? (cashPart * settings.exchangeRate) : cashPart;
                                    registerCashMovement('Factura #' + sale.invoiceNumber + ' (efectivo)', incomeCop, 0, 'income');
                                }
                            }
                        }
                        
                        // Continuar con el flujo normal
                        generateInvoice(sale);
                        
                        // IMPRESIÓN AUTOMÁTICA RECIBO (Android/RawBT)
                        // Verificamos checkbox
                        // IMPORTANTE: Capturamos el estado antes de esperar nada
                        const printCheckbox = document.getElementById('print-receipt');
                        if (printCheckbox && printCheckbox.checked) {
                            const ua = navigator.userAgent || '';
                            const uad = navigator.userAgentData;
                            const platform = (uad && uad.platform) ? String(uad.platform).toLowerCase() : '';
                            const isAndroid = /android/i.test(ua) || platform.includes('android');
                            const isWindows = platform.includes('windows') || /win/i.test(ua);
                            if (isAndroid && window.printReceiptRawBT) {
                                setTimeout(() => {
                                    window.printReceiptRawBT(sale).catch(() => {});
                                }, 500);
                            } else if (isWindows && window.printReceiptWindows) {
                                setTimeout(() => {
                                    window.printReceiptWindows(sale);
                                }, 500);
                            }
                        }

                        showSaleSummary(sale);
                        resetSale();
                        if (window.updateDashboardMetrics) window.updateDashboardMetrics();
                    } else {
                        console.error('❌ Error al guardar venta en Firebase');
                        alert('Error al guardar venta en Firebase');
                    }
                }).catch(error => {
                    console.error('❌ Error al guardar venta:', error);
                    alert('Error al guardar venta: ' + error.message);
                });
            } else {
                // Fallback: guardar solo localmente si Firebase no está disponible
                sales.push(sale);
                saveToLocalStorage();

                // Registrar movimiento de caja también en modo local
                if (cashRegister.isOpen) {
                    if (selectedPaymentMethod === 'efectivo') {
                        const incomeCop = settings.currency !== 'COP' ? (sale.total * settings.exchangeRate) : sale.total;
                        registerCashMovement('Factura #' + (sale.invoiceNumber || sale.id.substring(0,6)), incomeCop, 0, 'income');
                    } else if (selectedPaymentMethod === 'mixto') {
                        const cashPart = (sale.cashReceived || (sale.paymentBreakdown && sale.paymentBreakdown.cash) || 0);
                        if (cashPart > 0) {
                            const incomeCop = settings.currency !== 'COP' ? (cashPart * settings.exchangeRate) : cashPart;
                            registerCashMovement('Factura #' + (sale.invoiceNumber || sale.id.substring(0,6)) + ' (efectivo)', incomeCop, 0, 'income');
                        }
                    }
                }
                generateInvoice(sale);
                
                // IMPRESIÓN AUTOMÁTICA RECIBO (Android/RawBT) - Fallback Local
                const printCheckbox = document.getElementById('print-receipt');
                if (printCheckbox && printCheckbox.checked) {
                    const ua = navigator.userAgent || '';
                    const uad = navigator.userAgentData;
                    const platform = (uad && uad.platform) ? String(uad.platform).toLowerCase() : '';
                    const isAndroid = /android/i.test(ua) || platform.includes('android');
                    if (isAndroid && window.printReceiptRawBT) {
                        setTimeout(() => {
                            window.printReceiptRawBT(sale).catch(() => {});
                        }, 500);
                    }
                }

                showSaleSummary(sale);
                resetSale();
            }
            
            // El movimiento de caja se maneja en el callback de Firebase
        }

        function generateInvoice(sale) {
            const invoiceContainer = document.getElementById('invoice-preview-container');
            invoiceContainer.innerHTML = '';
            invoiceContainer.style.display = '';
            const invoice = document.createElement('div');
            invoice.className = 'invoice-preview';
            
            const businessName = (settings && (settings.invoiceBusinessName || settings.storeName)) ? String(settings.invoiceBusinessName || settings.storeName).trim() : 'TecnologyMaps';
            const businessNit = (settings && settings.invoiceNit) ? String(settings.invoiceNit).trim() : '';
            const businessAddress = (settings && settings.invoiceAddress) ? String(settings.invoiceAddress).trim() : '';
            const footerMessage = (settings && settings.invoiceFooterMessage) ? String(settings.invoiceFooterMessage).trim() : '';

            let invoiceHTML = `
                <div class="invoice-header">
                    <div>
                        <h2>${businessName}</h2>
                        ${businessNit ? `<p>NIT ${businessNit}</p>` : ''}
                        ${businessAddress ? `<p>${businessAddress}</p>` : ''}
                        <p>Factura #${sale.invoiceNumber || sale.id.substring(0, 6)}</p>
                        <p>${new Date(sale.date).toLocaleString()}</p>
                    </div>
                    <div style="text-align: right;">
                        <p><strong>Vendedor:</strong> ${sale.employee_name || sale.cashier || sale.user}</p>
                        <p><strong>Local:</strong> ${sale.store}</p>
                    </div>
                </div>
                
                <div style="margin-bottom: 15px;">
                    <p><strong>Cliente:</strong> ${sale.customer.name}</p>
                    ${sale.customer.phone ? `<p><strong>Teléfono:</strong> ${sale.customer.phone}</p>` : ''}
                </div>
                
                <table class="invoice-items">
                    <thead>
                        <tr>
                            <th>Producto</th>
                            <th>Precio</th>
                            <th>Cant.</th>
                            <th>Subtotal</th>
                        </tr>
                    </thead>
                    <tbody>
            `;
            
            sale.items.forEach(item => {
                const mode = item.unitMode || 'unit';
                let effQty = Number(item.quantity || 0);
                let qtyLabel = '';
                if (mode === 'kg') {
                    effQty = Number(item.weightKg || 0);
                    qtyLabel = `${(isNaN(effQty)?0:effQty).toFixed(3)} kg`;
                } else if (mode === 'g') {
                    const grams = Number(item.weightGrams || 0) || 0;
                    effQty = grams / 1000;
                    qtyLabel = `${grams} g`;
                } else {
                    qtyLabel = `${effQty}`;
                }
                const subtotalItem = item.price * (isNaN(effQty) ? 0 : effQty);
                invoiceHTML += `
                    <tr>
                        <td>${item.name} ${item.imei ? `<br><small>IMEI: ${item.imei}</small>` : ''} ${item.discount > 0 ? `<span class="discount-badge">-${item.discount}%</span>` : ''}</td>
                        <td>${formatCurrency(item.price)}</td>
                        <td>${qtyLabel}</td>
                        <td>${formatCurrency(subtotalItem)}</td>
                    </tr>
                `;
            });
            
            invoiceHTML += `
                    </tbody>
                </table>
                
                <div class="invoice-totals">
                    <p>Subtotal: ${formatCurrency(sale.subtotal)}</p>
                    ${sale.discount > 0 ? `<p>Descuento: -${formatCurrency(sale.discount)} ${sale.discountReason ? `(${sale.discountReason})` : ''}</p>` : ''}
                    ${sale.iva > 0 ? `<p>IVA (${settings.ivaPercentage}%): ${formatCurrency(sale.iva)}</p>` : ''}
                    <p><strong>Total: ${formatCurrency(sale.total)}</strong></p>
                    <p>Método de pago: ${formatPaymentMethod(sale.paymentMethod)}</p>
                    ${sale.paymentMethod === 'efectivo' ? `
                        <p>Recibido: ${formatCurrency(sale.cashReceived)}</p>
                        <p>Cambio: ${formatCurrency(sale.cashReceived - sale.total)}</p>
                    ` : ''}
                </div>
                
                <div style="text-align: center; margin-top: 30px; border-top: 1px dashed #ccc; padding-top: 10px;">
                    <p>${footerMessage ? footerMessage : '¡Gracias por su compra!'}</p>
                </div>
            `;
            
            invoice.innerHTML = invoiceHTML;
            invoiceContainer.appendChild(invoice);
            invoiceContainer.classList.remove('hidden');
        }

        function formatPaymentMethod(method) {
            const methods = {
                'cash': 'Efectivo',
                'efectivo': 'Efectivo',
                'card': 'Tarjeta',
                'tarjeta': 'Tarjeta',
                'transfer': 'Transferencia',
                'transferencia': 'Transferencia',
                'transfer_unspecified': 'Transferencia (Sin especificar)',
                'nequi': 'Transferencia (Nequi)',
                'daviplata': 'Transferencia (Daviplata)',
                'credito': 'Crédito',
                'sistecredito': 'Crédito (Sistecrédito)',
                'credito_unspecified': 'Crédito (Sin especificar)',
                'addi': 'Crédito (Addi)',
                'mixto': 'Mixto'
            };
            return methods[method] || method;
        }

        function formatPaymentMethodForReport(sale) {
            const normalize = (m) => {
                const s = String(m || '').toLowerCase().trim();
                if (s === 'efectivo') return 'cash';
                if (s === 'tarjeta') return 'card';
                if (s === 'transferencia') return 'transfer';
                if (s === 'mixto') return 'mixed';
                return s;
            };
            const labelFromMethod = (m) => {
                const mm = normalize(m);
                if (mm === 'cash') return 'Efectivo';
                if (mm === 'card') return 'Tarjeta';
                if (mm === 'transfer') return 'Transferencia (Sin especificar)';
                if (mm === 'nequi') return 'Transferencia (Nequi)';
                if (mm === 'daviplata') return 'Transferencia (Daviplata)';
                if (mm === 'credito') return 'Crédito (Sin especificar)';
                if (mm === 'sistecredito') return 'Crédito (Sistecrédito)';
                if (mm === 'addi') return 'Crédito (Addi)';
                if (mm === 'mixed') return 'Mixto';
                return formatPaymentMethod(mm || m);
            };

            const payments = Array.isArray(sale && sale.payments) ? sale.payments : null;
            if (payments && payments.length) {
                const labels = payments
                    .map(p => (p && p.method !== undefined && p.method !== null) ? labelFromMethod(p.method) : '')
                    .filter(Boolean);
                if (labels.length) return labels.join(' + ');
            }

            const method = (sale && (sale.paymentMethod || sale.payment_method)) || '-';
            const breakdown = sale && sale.paymentBreakdown ? sale.paymentBreakdown : null;
            if (breakdown && typeof breakdown === 'object') {
                const m = normalize(method);
                if ((m === 'transfer' || m === 'transferencia') && breakdown.app) {
                    return labelFromMethod(breakdown.app);
                }
                if ((m === 'credito' || m === 'sistecredito' || m === 'addi') && breakdown.app) {
                    return labelFromMethod(breakdown.app);
                }
                if ((m === 'mixed' || m === 'mixto') && breakdown.app) {
                    const appLabel = labelFromMethod(breakdown.app);
                    return `Efectivo + ${appLabel}`;
                }
            }
            return labelFromMethod(method);
        }

        function showSaleSummary(sale) {
            let message = `Venta #${sale.id.substring(0, 6)} completada\n`;
            message += `Total: ${formatCurrency(sale.total)}\n`;
            message += `Método de pago: ${formatPaymentMethod(sale.paymentMethod)}\n`;
            
            if (sale.paymentMethod === 'efectivo') {
                message += `Recibido: ${formatCurrency(sale.cashReceived)}\n`;
                message += `Cambio: ${formatCurrency(sale.cashReceived - sale.total)}`;
            }
            
            if (document.getElementById('print-receipt').checked) {
                message += '\n\nRecibo impreso';
            }
            
            if (document.getElementById('email-receipt').checked && sale.customer.email) {
                message += '\nRecibo enviado por email';
            }
            
            alert(message);
        }

        function resetSale() {
            currentCart = [];
            selectedCustomer = null;
            selectedEmployee = null;
            selectedPaymentMethod = null;
            selectedTransferApp = null;
            selectedCreditApp = null;
            selectedMixedApp = null;
            manualDiscount = { amount: 0, percentage: 0, reason: '' };
            document.getElementById('customer-search').value = '';
            document.getElementById('customer-details').classList.add('hidden');
            // Reset dropdown empleado
            const empSel = document.getElementById('cart-employee-select');
            if (empSel) { empSel.value = ''; empSel.style.borderColor = 'var(--border)'; }
            document.getElementById('payment-details').classList.add('hidden');
            document.getElementById('cash-amount').value = '';
            try { document.getElementById('mixed-cash-amount').value = ''; } catch (_) {}
            try { document.getElementById('mixed-nequi-amount').value = ''; } catch (_) {}
            try { document.getElementById('transfer-amount').value = ''; } catch (_) {}
            try { document.getElementById('credit-amount').value = ''; } catch (_) {}
            try { document.getElementById('discount-amount-input').value = ''; } catch (_) {}
            document.querySelectorAll('.payment-method').forEach(el => {
                el.classList.remove('selected');
            });
            document.querySelectorAll('.payment-app').forEach(el => {
                el.classList.remove('selected');
            });
            
            updateCartTable();
            updateProductsGrid();
            document.getElementById('product-search').focus();

            // Si había una mesa activa, limpiarla y volver al grid
            if (currentBarTable) {
                try { _onBarSaleCompleted(); } catch(_) {}
            }
        }

        function showInvoicePreview() {
            if (currentCart.length === 0) {
                alert('El carrito está vacío');
                return;
            }
            
            const subtotal = currentCart.reduce((sum, item) => {
                const mode = item.unitMode || 'unit';
                let effQty = Number(item.quantity || 0);
                if (mode === 'kg') effQty = Number(item.weightKg || 0);
                if (mode === 'g') effQty = (Number(item.weightGrams || 0) || 0) / 1000;
                return sum + (item.price * (isNaN(effQty) ? 0 : effQty));
            }, 0);
            
            // Aplicar descuento manual si existe
            let discountAmount = 0;
            if (manualDiscount.percentage > 0) {
                discountAmount = subtotal * (manualDiscount.percentage / 100);
            } else if (manualDiscount.amount > 0) {
                discountAmount = manualDiscount.amount;
            }
            
            const ivaAmount = settings.ivaEnabled ? (subtotal - discountAmount) * (settings.ivaPercentage / 100) : 0;
            const total = subtotal - discountAmount + ivaAmount;
            
            const previewSale = {
                id: 'PREVIEW-' + Date.now().toString().substring(0, 6),
                date: new Date().toISOString(),
                items: [...currentCart],
                subtotal: subtotal,
                discount: discountAmount,
                discountReason: manualDiscount.reason,
                iva: ivaAmount,
                total: total,
                paymentMethod: selectedPaymentMethod || 'efectivo',
                cashReceived: selectedPaymentMethod === 'efectivo' ? (parseFloat(document.getElementById('cash-amount').value) || 0) : 0,
                customer: selectedCustomer || (customers && customers.length ? customers[0] : { id: '1', name: 'Cliente General', email: '', phone: '', address: '', purchases: 0, totalSpent: 0 }),
                user: currentUser.username,
                store: currentUser.store
            };
            
            try {
                generateInvoice(previewSale);
                const c = document.getElementById('invoice-preview-container');
                if (c) { c.classList.remove('hidden'); c.style.display = ''; }
            } catch (e) {
                console.error('Error generando vista previa de factura:', e);
                alert('No se pudo generar la vista previa del recibo');
            }
        }

        // Funciones de inventario
        async function addProduct() {
            const code = document.getElementById('product-code').value;
            const name = document.getElementById('product-name').value;
            const category = document.getElementById('product-category').value;
            const price = parseFloat(document.getElementById('product-price').value);
            const stock = parseInt(document.getElementById('product-stock').value);
            const imei = document.getElementById('product-imei').value;
            
            if (!code || !name || !price || stock < 0) {
                showError('Campos requeridos', 'Por favor complete todos los campos requeridos');
                return;
            }
            
            if (products.find(p => p.code === code)) {
                showError('Código duplicado', 'Ya existe un producto con este código');
                return;
            }
            
            const product = {
                code,
                name,
                category: category || 'General',
                price,
                stock,
                imei: settings.imeiEnabled ? imei : undefined,
                store: (currentUser && currentUser.store && currentUser.store !== 'all') ? currentUser.store : 'principal'
            };
            
            products.push(product);
            saveToLocalStorage();
            try { await syncSaveProduct(product); } catch (_) {}
            updateInventoryList();
            clearProductForm();
            showSuccess('Producto agregado', `${name} se agregó al inventario correctamente`);
        }

        function searchInventory() {
            const searchTerm = document.getElementById('inventory-search').value.toLowerCase();
            
            // Filtrar productos por tienda si el usuario no es admin
            let productsToFilter = products;
            if (currentUser.role !== 'admin') {
                productsToFilter = products.filter(p => (p.store === currentUser.store) || (p.store === 'all') || !p.store);
            }
            
            updateInventoryTable(searchTerm ? 
                productsToFilter.filter(p => 
                    p.name.toLowerCase().includes(searchTerm) || 
                    p.code.toLowerCase().includes(searchTerm) ||
                    (p.category && p.category.toLowerCase().includes(searchTerm))
                ) : null
            );
        }

        let isLowStockFilterActive = false;
        let inventoryActiveTab = 'todos'; // 'insumos' | 'productos' | 'todos'
        let newProductRecipe = []; // Receta temporal mientras se crea un producto nuevo

        // Calcula cuántas unidades de un producto se pueden preparar con el stock actual de insumos
        function computeProductAvailableStock(product) {
            const recipe = Array.isArray(product.recipe) ? product.recipe : [];
            if (!recipe.length) return 0;
            let maxUnits = Infinity;
            for (const r of recipe) {
                const insumo = products.find(p => p.code === r.code);
                if (!insumo) return 0;
                const possible = Math.floor((Number(insumo.stock) || 0) / (Number(r.qty) || 1));
                maxUnits = Math.min(maxUnits, possible);
            }
            return maxUnits === Infinity ? 0 : maxUnits;
        }

        // Calcula cuántos productos heladería se pueden armar según stock de insumos por grupo
        function computeHeladeriaAvailableStock(product) {
            const struct = _normalizeStructure(Array.isArray(product.heladeriaStructure) ? product.heladeriaStructure : []);
            if (!struct.length) return 0;
            let minPossible = Infinity;
            for (const s of struct) {
                if (s.type === 'fixed') {
                    // Insumo fijo: stock directo dividido por qty requerida
                    const insumo = products.find(p => p.code === s.code && p.isComponent);
                    if (!insumo) return 0;
                    const possible = Math.floor((Number(insumo.stock) || 0) / (Number(s.qty) || 1));
                    minPossible = Math.min(minPossible, possible);
                } else if (s.type === 'category') {
                    // Grupo: suma todo el stock de insumos del grupo ÷ qty requerida
                    const groupInsumos = products.filter(p => {
                        if (!p.isComponent || Number(p.stock || 0) <= 0) return false;
                        if (s.groupId) {
                            const grp = ingredientGroups.find(g => g.id === s.groupId);
                            const grpName = grp ? grp.name : s.category;
                            return p.ingredientGroupId === s.groupId ||
                                (p.category || '').toLowerCase() === grpName.toLowerCase() ||
                                (p.category || '').toLowerCase() === s.category.toLowerCase();
                        }
                        return (p.category || 'General') === s.category;
                    });
                    const totalStock = groupInsumos.reduce((sum, p) => sum + (Number(p.stock) || 0), 0);
                    const possible = Math.floor(totalStock / (Number(s.qty) || 1));
                    minPossible = Math.min(minPossible, possible);
                }
            }
            return minPossible === Infinity ? 0 : minPossible;
        }

        // Como el anterior pero descuenta lo que ya está comprometido en el carrito
        function computeProductAvailableStockAfterCart(product) {
            const recipe = Array.isArray(product.recipe) ? product.recipe : [];
            if (!recipe.length) return 0;
            let maxUnits = Infinity;
            for (const r of recipe) {
                const insumo = products.find(p => p.code === r.code);
                if (!insumo) return 0;
                // Calcular cuánto de este insumo ya está comprometido por items en el carrito
                let committed = 0;
                for (const cartItem of currentCart) {
                    const cartProd = products.find(p => p.code === cartItem.code);
                    if (!cartProd || cartProd.isComponent) continue;
                    const cartRecipe = Array.isArray(cartProd.recipe) ? cartProd.recipe : [];
                    for (const cr of cartRecipe) {
                        if (cr.code === r.code) committed += (cartItem.quantity || 1) * (Number(cr.qty) || 1);
                    }
                }
                const effectiveStock = Math.max(0, (Number(insumo.stock) || 0) - committed);
                const possible = Math.floor(effectiveStock / (Number(r.qty) || 1));
                maxUnits = Math.min(maxUnits, possible);
            }
            return maxUnits === Infinity ? 0 : maxUnits;
        }

        function populateNewProductInsumoSelect() {
            const select = document.getElementById('new-product-insumo-select');
            if (!select) return;
            const insumos = products.filter(p => p.isComponent);
            insumos.sort((a, b) => String(a.name || a.code).localeCompare(String(b.name || b.code), 'es'));
            select.innerHTML = '<option value="">Seleccionar insumo...</option>';
            insumos.forEach(p => {
                const opt = document.createElement('option');
                opt.value = p.code;
                const stockStr = p.stockUnit === 'kg' ? `${Number(p.stock||0).toFixed(2)} kg` : `${p.stock} u`;
                opt.textContent = `${p.name} (${stockStr})`;
                select.appendChild(opt);
            });
        }

        function renderNewProductRecipePreview() {
            const tbody = document.getElementById('new-product-recipe-preview-tbody');
            const table = document.getElementById('new-product-recipe-preview');
            const empty = document.getElementById('new-product-recipe-empty');
            if (!tbody || !table) return;
            if (!newProductRecipe.length) {
                table.style.display = 'none';
                if (empty) empty.style.display = '';
                tbody.innerHTML = '';
                return;
            }
            table.style.display = '';
            if (empty) empty.style.display = 'none';
            tbody.innerHTML = newProductRecipe.map(r => {
                const insumo = products.find(p => p.code === r.code);
                const name = insumo ? insumo.name : r.code;
                const unit = insumo && insumo.stockUnit === 'kg' ? 'kg' : 'u';
                return `<tr>
                    <td style="padding:4px 6px;">${name}</td>
                    <td style="text-align:center; padding:4px 6px;">${r.qty} ${unit}</td>
                    <td style="padding:4px 6px;"><button class="danger" onclick="removeInsumoFromNewProduct('${r.code}')" style="padding:2px 6px;"><i class="fas fa-trash"></i></button></td>
                </tr>`;
            }).join('');
        }

        function addInsumoToNewProduct() {
            const select = document.getElementById('new-product-insumo-select');
            const qtyInput = document.getElementById('new-product-insumo-qty');
            const code = select && select.value;
            const qty = parseFloat(qtyInput && qtyInput.value);
            if (!code) { showToast('error', 'Error', 'Selecciona un insumo'); return; }
            if (!(qty > 0)) { showToast('error', 'Error', 'Ingresa una cantidad válida'); return; }
            const existing = newProductRecipe.find(r => r.code === code);
            if (existing) {
                existing.qty = qty;
            } else {
                newProductRecipe.push({ code, qty });
            }
            if (qtyInput) qtyInput.value = '';
            if (select) select.value = '';
            renderNewProductRecipePreview();
        }

        function removeInsumoFromNewProduct(code) {
            newProductRecipe = newProductRecipe.filter(r => r.code !== code);
            renderNewProductRecipePreview();
        }

        window.addInsumoToNewProduct = addInsumoToNewProduct;
        window.removeInsumoFromNewProduct = removeInsumoFromNewProduct;

        // ===== MODAL EDITAR RECETA =====
        let editingRecipeCode = null;
        let editRecipe = [];

        function openRecipeModal(code) {
            const product = products.find(p => p.code === code)
                || products.find(p => String(p.id || '') === String(code));
            if (!product) return;
            editingRecipeCode = code;
            editRecipe = Array.isArray(product.recipe) ? product.recipe.map(r => ({ ...r })) : [];

            const titleEl = document.getElementById('recipe-modal-title');
            if (titleEl) titleEl.textContent = `Receta: ${product.name || product.code}`;

            // Poblar select de insumos
            const select = document.getElementById('recipe-component-select');
            if (select) {
                const insumos = products.filter(p => p.isComponent);
                insumos.sort((a, b) => String(a.name).localeCompare(String(b.name), 'es'));
                select.innerHTML = '<option value="">Seleccionar insumo...</option>';
                insumos.forEach(p => {
                    const opt = document.createElement('option');
                    opt.value = p.code;
                    opt.textContent = `${p.name} (${p.stockUnit === 'kg' ? Number(p.stock||0).toFixed(2)+' kg' : p.stock+' u'})`;
                    select.appendChild(opt);
                });
            }

            const qtyEl = document.getElementById('recipe-component-qty');
            if (qtyEl) qtyEl.value = '';

            renderEditRecipeTable();
            const modal = document.getElementById('recipe-modal');
            if (modal) {
                modal.classList.add('open');
                modal.classList.remove('hidden');
                modal.style.display = 'flex';
                document.body.classList.add('no-scroll');
            }
        }

        function closeRecipeModal(event) {
            if (event && event.target && event.target.id !== 'recipe-modal') return;
            const modal = document.getElementById('recipe-modal');
            if (!modal) return;
            modal.classList.remove('open');
            modal.classList.add('hidden');
            modal.style.display = 'none';
            document.body.classList.remove('no-scroll');
            editingRecipeCode = null;
            editRecipe = [];
        }

        function renderEditRecipeTable() {
            const tbody = document.getElementById('recipe-components-tbody');
            if (!tbody) return;
            if (!editRecipe.length) {
                tbody.innerHTML = `<tr><td colspan="3" style="text-align:center; color:var(--text-muted); padding:12px;">Sin insumos agregados</td></tr>`;
                const totalEl = document.getElementById('recipe-edit-total');
                if (totalEl) totalEl.style.display = 'none';
                return;
            }

            let totalCostRecipe = 0;
            tbody.innerHTML = editRecipe.map(r => {
                const insumo = products.find(p => p.code === r.code);
                const name = insumo ? insumo.name : r.code;
                const unit = insumo && insumo.stockUnit === 'kg' ? 'kg' : 'u';
                const unitCost = Number(insumo && insumo.cost || 0);
                const lineCost = unitCost * Number(r.qty || 0);
                totalCostRecipe += lineCost;
                const costStr = unitCost > 0 ? `<br><small style="color:var(--text-secondary);">${formatCurrency(unitCost)} c/u = ${formatCurrency(lineCost)}</small>` : '';
                return `<tr>
                    <td>${name} <small style="color:var(--text-muted);">(${r.code})</small>${costStr}</td>
                    <td>${r.qty} ${unit}</td>
                    <td style="text-align:right;">
                        <button class="danger" type="button" onclick="removeInsumoFromEditRecipe('${r.code}')">
                            <i class="fas fa-trash"></i>
                        </button>
                    </td>
                </tr>`;
            }).join('');

            // Mostrar costo total
            let totalEl = document.getElementById('recipe-edit-total');
            if (!totalEl) {
                totalEl = document.createElement('div');
                totalEl.id = 'recipe-edit-total';
                totalEl.style.cssText = 'margin-top:8px; font-weight:600; text-align:right; color:#059669;';
                const tableEl = tbody.closest('table');
                if (tableEl && tableEl.parentElement) tableEl.parentElement.appendChild(totalEl);
            }
            if (totalEl) {
                if (totalCostRecipe > 0) {
                    totalEl.textContent = `Costo total receta: ${formatCurrency(totalCostRecipe)}`;
                    totalEl.style.display = '';
                } else {
                    totalEl.style.display = 'none';
                }
            }
        }

        function addInsumoToEditRecipe() {
            const select = document.getElementById('recipe-component-select');
            const qtyInput = document.getElementById('recipe-component-qty');
            const code = select && select.value;
            const qty = parseFloat(qtyInput && qtyInput.value);
            if (!code) { showToast('error', 'Error', 'Selecciona un insumo'); return; }
            if (!(qty > 0)) { showToast('error', 'Error', 'Ingresa una cantidad válida'); return; }
            const existing = editRecipe.find(r => r.code === code);
            if (existing) {
                existing.qty = qty;
            } else {
                editRecipe.push({ code, qty });
            }
            if (qtyInput) qtyInput.value = '';
            if (select) select.value = '';
            renderEditRecipeTable();
        }

        function removeInsumoFromEditRecipe(code) {
            editRecipe = editRecipe.filter(r => r.code !== code);
            renderEditRecipeTable();
        }

        function saveEditRecipe() {
            if (!editingRecipeCode) return;
            if (!editRecipe.length) { showToast('error', 'Error', 'La receta debe tener al menos un ingrediente'); return; }
            const product = products.find(p => p.code === editingRecipeCode);
            if (!product) return;
            product.recipe = editRecipe.map(r => ({ code: r.code, qty: r.qty }));
            product._localLockUntil = Date.now() + 60000;
            product.updated_at = new Date().toISOString();
            saveToLocalStorage();
            showToast('success', 'Éxito', `Receta de "${product.name}" actualizada`);
            closeRecipeModal();
            updateInventoryTable();
        }

        window.openRecipeModal = openRecipeModal;
        window.closeRecipeModal = closeRecipeModal;
        window.addInsumoToEditRecipe = addInsumoToEditRecipe;
        window.removeInsumoFromEditRecipe = removeInsumoFromEditRecipe;
        window.saveEditRecipe = saveEditRecipe;
        // ===== FIN MODAL EDITAR RECETA =====

        // Asignar grupo a insumo directamente desde la tabla de inventario
        function assignInsumoGroup(code, groupId) {
            const p = products.find(x => x.code === code || String(x.id || '') === String(code));
            if (!p) return;
            const group = ingredientGroups.find(g => g.id === groupId);
            p.ingredientGroupId = groupId || undefined;
            p.category = group ? group.name : (p.category || 'General');
            saveToLocalStorage();
            try { syncSaveProduct(p).catch(() => {}); } catch (_) {}
            showToast('success', 'Grupo asignado', group ? `"${p.name}" → ${group.name}` : `"${p.name}" sin grupo`);
            updateInventoryTable();
        }
        window.assignInsumoGroup = assignInsumoGroup;

        // ── Aplica visibilidad de tabs según configuración activa ────────
        function _applyInventoryTabsUI() {
            const useTabs = settings.recipesEnabled || settings.heladeriaEnabled;
            const tabBar = document.getElementById('inventory-tabs-bar');
            if (tabBar) tabBar.classList.toggle('hidden', !useTabs);

            // Tab Grupos: solo visible con heladería
            const gruposTab = document.getElementById('inv-tab-grupos');
            if (gruposTab) gruposTab.classList.toggle('hidden', !settings.heladeriaEnabled);

            if (useTabs) {
                // Si estábamos en 'todos' o en 'grupos' sin heladería → ir a insumos
                if (inventoryActiveTab === 'todos' ||
                    (inventoryActiveTab === 'grupos' && !settings.heladeriaEnabled)) {
                    inventoryActiveTab = 'insumos';
                }
                // Activar pestaña correcta
                ['insumos', 'productos', 'grupos'].forEach(t => {
                    const el = document.getElementById(`inv-tab-${t}`);
                    if (el) el.classList.toggle('active', t === inventoryActiveTab);
                });
                const btn = document.getElementById('add-inventory-btn');
                if (btn) btn.innerHTML = `<i class="fas fa-plus"></i> Agregar ${inventoryActiveTab === 'productos' ? 'Producto' : 'Insumo'}`;
                const chk = document.getElementById('new-product-is-component');
                if (chk) chk.checked = inventoryActiveTab === 'insumos';

                // Mostrar/ocultar secciones según tab activo
                const formSection = document.getElementById('inventory-form-section');
                if (formSection) formSection.style.display = inventoryActiveTab === 'grupos' ? 'none' : '';
                const listSection = document.getElementById('inventory-list-section');
                if (listSection) listSection.style.display = inventoryActiveTab === 'grupos' ? 'none' : '';
                const gruposSection = document.getElementById('grupos-section');
                if (gruposSection) gruposSection.classList.toggle('hidden', inventoryActiveTab !== 'grupos');
            } else {
                inventoryActiveTab = 'todos';
                const btn = document.getElementById('add-inventory-btn');
                if (btn) btn.innerHTML = '<i class="fas fa-plus"></i> Agregar Producto';
                const chk = document.getElementById('new-product-is-component');
                if (chk) chk.checked = false;
                const formSection = document.getElementById('inventory-form-section');
                if (formSection) formSection.style.display = '';
                const listSection = document.getElementById('inventory-list-section');
                if (listSection) listSection.style.display = '';
                const gruposSection = document.getElementById('grupos-section');
                if (gruposSection) gruposSection.classList.add('hidden');
            }
        }

        function switchInventoryTab(tab) {
            inventoryActiveTab = tab;
            const isGrupos = tab === 'grupos';

            // ── Pestañas activas ──────────────────────────────────────────
            ['insumos', 'productos', 'grupos'].forEach(t => {
                const el = document.getElementById(`inv-tab-${t}`);
                if (el) el.classList.toggle('active', t === tab);
            });

            // ── Sección Grupos (solo visible en tab Grupos) ───────────────
            const gruposSection = document.getElementById('grupos-section');
            if (gruposSection) gruposSection.classList.toggle('hidden', !isGrupos);

            // ── Formulario + tabla (ocultos en tab Grupos) ────────────────
            const formSection = document.getElementById('inventory-form-section');
            if (formSection) formSection.style.display = isGrupos ? 'none' : '';
            const listSection = document.getElementById('inventory-list-section');
            if (listSection) listSection.style.display = isGrupos ? 'none' : '';

            if (isGrupos) {
                migrateInsumoGroupsByCategory();
                renderGruposList();
                return;
            }

            // ── Texto del botón ───────────────────────────────────────────
            const btn = document.getElementById('add-inventory-btn');
            if (btn) btn.innerHTML = `<i class="fas fa-plus"></i> Agregar ${tab === 'insumos' ? 'Insumo' : 'Producto'}`;

            // ── Auto-marcar isComponent ───────────────────────────────────
            const chk = document.getElementById('new-product-is-component');
            if (chk) chk.checked = (tab === 'insumos');

            // ── Limpiar formulario ────────────────────────────────────────
            newProductRecipe = [];
            renderNewProductRecipePreview();
            _heladeriaStructureDraft = []; // limpiar estructura al cambiar de tab
            _heladeriaAddMode = null;
            ['new-product-name','new-product-code','new-product-price','new-product-arrival-price','new-product-stock'].forEach(id => {
                const el = document.getElementById(id);
                if (el) el.value = '';
            });
            const groupSel = document.getElementById('new-product-ingredient-group');
            if (groupSel) groupSel.value = '';

            updateInventoryForm();
            if (tab === 'productos') populateNewProductInsumoSelect();

            // ── Limpiar búsqueda y recargar tabla ─────────────────────────
            const searchEl = document.getElementById('inventory-search');
            if (searchEl) searchEl.value = '';
            updateInventoryTable();
        }
        window.switchInventoryTab = switchInventoryTab;

        function toggleLowStockFilter() {
            isLowStockFilterActive = !isLowStockFilterActive;
            const btn = document.getElementById('btn-filter-low-stock');
            
            if (isLowStockFilterActive) {
                if(btn) {
                    btn.classList.remove('secondary');
                    btn.classList.add('danger');
                }
                
                let productsToFilter = products;
                if (currentUser && currentUser.role !== 'admin') {
                    productsToFilter = products.filter(p => (p.store === currentUser.store) || (p.store === 'all') || !p.store);
                }
                
                const threshold = settings.alertThreshold || 5;
                const lowStockItems = productsToFilter.filter(p => (parseFloat(p.stock) || 0) < threshold);
                updateInventoryTable(lowStockItems);
            } else {
                if(btn) {
                    btn.classList.remove('danger');
                    btn.classList.add('secondary');
                }
                searchInventory();
            }
        }

        function checkLowStockBadge() {
            if (!products) return;
            
            let productsToCheck = products;
            if (currentUser && currentUser.role !== 'admin') {
                productsToCheck = products.filter(p => (p.store === currentUser.store) || (p.store === 'all') || !p.store);
            }

            const threshold = settings.alertThreshold || 5;
            const lowStockCount = productsToCheck.filter(p => (parseFloat(p.stock) || 0) < threshold).length;

            const badge = document.getElementById('inventory-badge');
            if (badge) {
                badge.innerText = lowStockCount;
                if (lowStockCount > 0) {
                    badge.classList.remove('hidden');
                } else {
                    badge.classList.add('hidden');
                }
            }
        }

        function updateInventoryList() {
            updateInventoryTable();
            checkLowStockBadge();
        }

        function updateInventoryTable(filteredProducts = null) {
            try {
                const invScreen = document.getElementById('inventory-screen');
                if (invScreen && invScreen.classList.contains('hidden')) return;
            } catch (_) {}

            const state = (window.__inventoryTableRenderState ||= { raf: 0, filtered: null, tab: 'todos' });
            state.filtered = filteredProducts;
            state.tab = inventoryActiveTab; // capturar tab en el momento de la llamada
            if (state.raf) return;

            state.raf = requestAnimationFrame(() => {
                state.raf = 0;

                const tbody = document.getElementById('inventory-items');
                if (!tbody) return;

                const capturedTab = state.tab; // usar el tab capturado, no el actual

                let productsToShow = products;
                if (currentUser.role !== 'admin') {
                    const store = currentUser.store;
                    productsToShow = products.filter(p => (p.store === store) || (p.store === 'all') || !p.store);
                }
                // Filtrar por pestaña capturada cuando recetas está habilitado
                if (capturedTab !== 'todos') {
                    const isIns = capturedTab === 'insumos';
                    productsToShow = productsToShow.filter(p => !!p.isComponent === isIns);
                }
                const list = state.filtered
                    ? (capturedTab !== 'todos'
                        ? state.filtered.filter(p => !!p.isComponent === (capturedTab === 'insumos'))
                        : state.filtered)
                    : productsToShow;

                const discountMap = new Map();
                try {
                    if (Array.isArray(productDiscounts)) {
                        for (const d of productDiscounts) {
                            if (d && d.productCode) discountMap.set(d.productCode, d);
                        }
                    }
                } catch (_) {}

                const threshold = settings.alertThreshold || 5;

                tbody.innerHTML = '';

                let i = 0;
                const batchSize = list.length > 1200 ? 80 : 160;
                const appendBatch = () => {
                    const end = Math.min(i + batchSize, list.length);
                    let html = '';
                    for (; i < end; i++) {
                        const product = list[i];
                        const discount = discountMap.get(product.code);
                        // Stock: calcular disponibles según tipo de producto
                        const isHeladeriaProducto = settings.heladeriaEnabled && !product.isComponent
                            && Array.isArray(product.heladeriaStructure) && product.heladeriaStructure.length > 0;
                        const isProductoConReceta = !product.isComponent && !isHeladeriaProducto && capturedTab === 'productos';
                        const stockReal = isHeladeriaProducto
                            ? computeHeladeriaAvailableStock(product)
                            : isProductoConReceta
                                ? computeProductAvailableStock(product)
                                : (parseFloat(product.stock) || 0);
                        const isLow = product.variablePrice ? false : isHeladeriaProducto ? false : stockReal < threshold;
                        const stockDisplay = product.variablePrice
                            ? `∞`
                            : isHeladeriaProducto
                                ? `<span title="Calculado según stock de insumos">🍦 ${stockReal} posibles</span>`
                                : isProductoConReceta
                                    ? `<span title="Unidades que pueden prepararse con los insumos actuales">${stockReal} posibles</span>`
                                    : (product.stockUnit === 'kg')
                                        ? `${(Number(product.stock || 0)).toFixed(3).replace(/\.0+$/,'').replace(/(\.\d*[1-9])0+$/,'$1')} kg`
                                        : `${product.stock}`;
                        const computedCost = (!product.isComponent && settings.recipesEnabled) ? computeRecipeCostForProduct(product) : (product.cost || 0);
                        const isComponentRow = settings.recipesEnabled && !!product.isComponent;
                        const rowClass = `${isLow ? 'low-stock' : ''}${isComponentRow ? (isLow ? ' is-component' : 'is-component') : ''}`;

                        const productKey = product.code || String(product.id || '');
                        // En heladería+insumos: mostrar selector de grupo inline
                        const showGroupSel = settings.heladeriaEnabled && product.isComponent && capturedTab === 'insumos';
                        const groupSelHtml = showGroupSel ? (() => {
                            const opts = ingredientGroups.map(g =>
                                `<option value="${g.id}" ${product.ingredientGroupId === g.id ? 'selected' : ''}>${g.name}</option>`
                            ).join('');
                            return `<select onchange="assignInsumoGroup('${productKey}', this.value)"
                                style="font-size:0.78em;padding:3px 5px;border-radius:6px;border:1.5px solid #e2e8f0;max-width:120px;background:${product.ingredientGroupId ? '#f0fdf4' : '#fff3f3'}">
                                <option value="">— Sin grupo —</option>${opts}
                            </select>`;
                        })() : (product.category || 'N/A');

                        html += `
                    <tr class="${rowClass}">
                        <td data-label="Código">${product.code || ''}</td>
                        <td data-label="Nombre">${product.name} ${discount ? `<span class="discount-badge">-${discount.percentage}%</span>` : ''}</td>
                        <td data-label="Categoría">${groupSelHtml}</td>
                        <td data-label="Precio">${formatCurrency(product.price)}</td>
                        <td data-label="Precio de llegada">${formatCurrency(computedCost)}</td>
                        <td data-label="Stock">${stockDisplay}</td>
                        <td data-label="Acciones">
                            <div class="action-buttons">
                                <button class="primary" onclick="editProduct('${productKey}')">
                                    <i class="fas fa-edit"></i>
                                </button>
                                ${settings.recipesEnabled && !product.isComponent ? `
                                <button class="secondary" onclick="openRecipeModal('${productKey}')">
                                    <i class="fas fa-list"></i>
                                </button>
                                ` : ''}
                                <button class="danger" onclick="deleteProduct('${productKey}')">
                                    <i class="fas fa-trash"></i>
                                </button>
                            </div>
                        </td>
                    </tr>
                `;
                    }
                    if (html) tbody.insertAdjacentHTML('beforeend', html);
                    if (i < list.length) {
                        requestAnimationFrame(appendBatch);
                    }
                };

                appendBatch();
            });
        }

        async function editProduct(code) {
            // Buscar por code primero, luego por id (para productos sin código)
            const product = products.find(p => p.code === code)
                || products.find(p => String(p.id || '') === String(code));
            if (!product) return;
            
            // Verificar permisos para editar productos de otras tiendas
            if (currentUser.role !== 'admin' && product.store !== currentUser.store) {
                alert('No tiene permisos para editar productos de otras tiendas');
                return;
            }
            
            const oldStock = product.stock;
            
            const newName = prompt('Nuevo nombre:', product.name);
            if (newName === null) return;
            
            let newPrice = product.price;
            let newCost = product.cost || 0;
            if (settings.recipesEnabled && product.isComponent) {
                const newCostInput = prompt('Nuevo costo:', formatCurrency(product.cost || 0));
                const parsedCost = parsePriceInput(newCostInput);
                if (isNaN(parsedCost)) return;
                newCost = parsedCost;
                newPrice = 0;
            } else if (settings.recipesEnabled && !product.isComponent) {
                const newPriceInput = prompt('Nuevo precio:', formatCurrency(product.price));
                const parsedPrice = parsePriceInput(newPriceInput);
                if (isNaN(parsedPrice)) return;
                newPrice = parsedPrice;
                newCost = computeRecipeCostForProduct(product);
            } else {
                const newPriceInput = prompt('Nuevo precio:', formatCurrency(product.price));
                const parsedPrice = parsePriceInput(newPriceInput);
                if (isNaN(parsedPrice)) return;
                newPrice = parsedPrice;
                
                const newCostInput = prompt('Nuevo costo:', formatCurrency(product.cost || 0));
                const parsedCost = parsePriceInput(newCostInput);
                if (isNaN(parsedCost)) return;
                newCost = parsedCost;
            }
            
            const isRecipeProduct = settings.recipesEnabled && !product.isComponent && Array.isArray(product.recipe) && product.recipe.length > 0;
            let newStock = product.stock;
            if (!isRecipeProduct) {
                let newStockInput = prompt('Nuevo stock:', product.stock);
                if (newStockInput === null) return;
                if (product.stockUnit === 'kg') {
                    newStockInput = String(newStockInput).replace(',', '.');
                    const ns = parseFloat(newStockInput);
                    if (isNaN(ns)) return;
                    newStock = ns;
                } else {
                    const ns = parseInt(newStockInput);
                    if (isNaN(ns)) return;
                    newStock = ns;
                }
            }
            
            const newCategory = prompt('Nueva categoría:', product.category || '');

            let newIsComponent = !!product.isComponent;
            if (settings.recipesEnabled) {
                const raw = prompt('¿Es insumo? (si/no)', product.isComponent ? 'si' : 'no');
                if (raw === null) return;
                const s = String(raw || '').trim().toLowerCase();
                newIsComponent = (s === 'si' || s === 'sí' || s === 's' || s === '1' || s === 'true');
            }
            
            // Prepare update payload
            const updatePayload = {
                name: newName,
                price: newPrice,
                cost: newCost,
                stock: newStock,
                category: newCategory,
                ...(settings.recipesEnabled ? { is_component: newIsComponent ? 1 : 0 } : {})
            };

            // Attempt server update first if online (using safeApiPut for offline support)
            if (window.safeApiPut) {
                try {
                    showToast('info', 'Guardando...', 'Procesando actualización...');
                    const res = await window.safeApiPut(`/products/${encodeURIComponent(code)}`, updatePayload, { cacheKey: 'pos_cache_products' });
                    
                    if (res && res.queued) {
                        showToast('warning', 'Modo Offline', 'Cambios guardados localmente y en cola.');
                    } else {
                        showToast('success', 'Éxito', 'Producto actualizado correctamente');
                    }
                } catch (err) {
                    console.error('Error updating product:', err);
                    // Continue to local update
                }
            } else if (window.USE_API && window.apiPut) {
                try {
                    showToast('info', 'Guardando...', 'Actualizando producto en el servidor');
                    await window.apiPut(`/products/${encodeURIComponent(code)}`, updatePayload);
                    showToast('success', 'Éxito', 'Producto actualizado correctamente');
                } catch (err) {
                    console.error('Error updating product on server:', err);
                    
                    // Si el error es 404 (No encontrado), intentar CREAR el producto (Upsert)
                    if (err.message && (err.message.includes('404') || err.message.includes('not_found'))) {
                        try {
                            showToast('info', 'Sincronizando...', 'El producto no existía en el servidor. Creándolo...');
                            const fullProduct = {
                                ...product,
                                ...updatePayload,
                                sku: code,
                                store: currentUser.store || 'principal'
                            };
                            await window.apiPost('/products', fullProduct);
                            showToast('success', 'Éxito', 'Producto sincronizado y actualizado en el servidor');
                        } catch (createErr) {
                            console.error('Error creating product on server:', createErr);
                            alert(`Error al sincronizar con el servidor: ${createErr.message}`);
                            showToast('warning', 'Error de Sincronización', 'Se guardó localmente pero falló en el servidor.');
                        }
                    } else {
                        // Otros errores (500, Network, etc.)
                        // Mostrar error explícito al usuario como pidió
                        alert(`Error al actualizar en servidor: ${err.message}\n\nSe guardará localmente.`);
                        showToast('warning', 'Error de Servidor', 'Cambios guardados localmente. Verifique su conexión.');
                    }
                }
            }

            const stockDifference = newStock - oldStock;
            
            product.name = newName;
            product.price = newPrice;
            product.cost = newCost;
            product.stock = newStock;
            product.category = newCategory;
            if (settings.recipesEnabled) product.isComponent = newIsComponent;
            product.updated_at = new Date().toISOString(); // Update timestamp to prevent revert on sync
            product._localLockUntil = Date.now() + 15000; // Lock server updates for 15s to prevent flickering
            
            saveToLocalStorage();
            
            if (stockDifference !== 0) {
                registerMovement(
                    code,
                    stockDifference > 0 ? 'in' : 'out',
                    Math.abs(stockDifference),
                    currentUser.username,
                    'Ajuste de inventario'
                );
            }
            
            updateInventoryTable();
            updateCategoryFilter();
            
            const cartItem = currentCart.find(item => item.code === code);
            if (cartItem) {
                cartItem.name = newName;
                cartItem.price = newPrice;
                cartItem.category = newCategory;
                updateCartTable();
            }
        }


        function deleteProduct(code) {
            if (!window.hasRole(['admin','super_admin'])) { showToast('error','Acceso denegado','No tienes permiso para eliminar productos'); return; }
            // Buscar por code primero, luego por id (para productos sin código)
            const product = products.find(p => p.code === code)
                || products.find(p => String(p.id || '') === String(code));
            if (!product) return;
            
            // Verificar permisos para eliminar productos de otras tiendas
            if (currentUser.role !== 'admin' && product.store !== currentUser.store) {
                alert('No tiene permisos para eliminar productos de otras tiendas');
                return;
            }
            
            if (!confirm('¿Está seguro de eliminar este producto?')) return;
            
            // Registrar salida por retiro de inventario si hay stock
            if (product.stock && product.stock > 0) {
                try {
                    registerMovement(product.code, 'out', product.stock, currentUser.username, 'Producto eliminado: retiro de inventario');
                } catch (e) {
                    console.warn('No se pudo registrar salida por eliminación de producto:', e);
                }
            }

            // Intentar borrar en backend si está disponible
            (async () => {
              if (window.USE_API && window.apiDelete) {
                try {
                  await window.apiDelete(`/products/${encodeURIComponent(product.code)}`);
                } catch (err) {
                  console.warn('No se pudo eliminar en el servidor:', err && err.message || err);
                }
              }
            })();

            products = products.filter(p => p.code !== code);
            // También eliminar descuentos asociados
            productDiscounts = productDiscounts.filter(d => d.productCode !== code);
            saveToLocalStorage();
            updateInventoryTable();
            checkLowStockBadge();
            updateCategoryFilter();
            updateDiscountsList();
        }

        // Funciones de gestión de clientes
        async function fetchCustomersAll() {
             if (window.USE_API && window.apiGet) {
                 try {
                     const data = await window.apiGet('/customers');
                     if (Array.isArray(data)) {
                         return data.map(c => ({
                             id: String(c.id),
                             name: c.name,
                             phone: c.phone,
                             email: c.email,
                             address: c.address,
                            idNumber: c.id_number || c.nit || '',
                            purchases: Number(c.purchases || 0),
                            totalSpent: Number(c.totalSpent || 0),
                             createdAt: c.created_at
                         }));
                     }
                 } catch (e) {
                     console.warn('Error fetching customers from server:', e);
                 }
             }
             return customers;
        }

        async function addCustomer() {
            const name = document.getElementById('customer-name').value;
            const phone = document.getElementById('customer-phone').value;
            const email = document.getElementById('customer-email').value;
            
            if (!name || !phone) {
                showError('Campos requeridos', 'Por favor complete el nombre y teléfono del cliente');
                return;
            }
            
            if (window.USE_API && window.apiPost) {
                try {
                    const newCustomer = await window.apiPost('/customers', { name, phone, email });
                    if (newCustomer) {
                        showSuccess('Cliente agregado', `${name} se agregó a la base de clientes (Servidor)`);
                        clearCustomerForm();
                        updateCustomersList(); // Recargará desde servidor
                        return;
                    }
                } catch (e) {
                    showError('Error de servidor', 'No se pudo guardar el cliente en la nube.');
                    return; // No guardar localmente si falló servidor para evitar desincronización
                }
            }

            // Fallback local
            const customer = {
                id: Date.now().toString(),
                name,
                phone,
                email: email || '',
                purchases: 0,
                totalSpent: 0,
                loyaltyPoints: 0,
                createdAt: new Date().toISOString()
            };
            
            customers.push(customer);
            saveToLocalStorage();
            updateCustomersList();
            clearCustomerForm();
            showSuccess('Cliente agregado', `${name} se agregó a la base de clientes`);
        }

        async function searchCustomersManagement() {
            const searchTerm = document.getElementById('customer-management-search').value.toLowerCase();
            
            if (window.USE_API && window.apiGet) {
                try {
                    const query = searchTerm ? `?search=${encodeURIComponent(searchTerm)}` : '';
                    const data = await window.apiGet(`/customers${query}`);
                    if (Array.isArray(data)) {
                        const mapped = data.map(c => ({
                             id: String(c.id),
                             name: c.name,
                             phone: c.phone,
                             email: c.email,
                             address: c.address,
                             purchases: 0,
                             totalSpent: 0
                        }));
                        updateCustomersList(mapped);
                        return;
                    }
                } catch(e) { console.error(e); }
            }

            updateCustomersList(searchTerm ? 
                customers.filter(c => 
                    c.name.toLowerCase().includes(searchTerm) || 
                    (c.phone && c.phone.includes(searchTerm)) ||
                    (c.email && c.email.toLowerCase().includes(searchTerm))
                ) : null
            );
        }

        async function updateCustomersList(filteredCustomers = null) {
            const tbody = document.getElementById('customers-list');
            if (!tbody) return;
            tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;">Cargando clientes...</td></tr>';
            
            let customersToShow = filteredCustomers;
            
            if (!customersToShow) {
                customersToShow = await fetchCustomersAll();
            }
            
            tbody.innerHTML = '';
            
            if (!customersToShow || customersToShow.length === 0) {
                 tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;">No hay clientes registrados.</td></tr>';
                 return;
            }

            customersToShow.forEach(customer => {
                const row = document.createElement('tr');
                row.innerHTML = `
                    <td>${customer.name}</td>
                    <td>${customer.phone || 'N/A'}</td>
                    <td>${customer.email || 'N/A'}</td>
                    <td>${customer.purchases || 0} (${formatCurrency(customer.totalSpent || 0)})</td>
                    <td>
                        <button class="primary" onclick="editCustomer('${customer.id}')" style="padding: 5px 10px;">
                            <i class="fas fa-edit"></i>
                        </button>
                        ${customer.id !== '1' ? `
                        <button class="danger" onclick="deleteCustomer('${customer.id}')" style="padding: 5px 10px;">
                            <i class="fas fa-trash"></i>
                        </button>
                        ` : ''}
                    </td>
                `;
                tbody.appendChild(row);
            });
        }

        async function editCustomer(id) {
            let customer = null;
            
            if (window.USE_API) {
                const all = await fetchCustomersAll();
                customer = all.find(c => c.id === id);
            } else {
                customer = customers.find(c => c.id === id);
            }

            if (!customer) return;
            
            const newName = prompt('Nuevo nombre:', customer.name);
            if (newName === null) return;
            
            const newPhone = prompt('Nuevo teléfono:', customer.phone || '');
            const newEmail = prompt('Nuevo email:', customer.email || '');
            const newAddress = prompt('Nueva dirección:', customer.address || '');
            
            if (window.USE_API && window.apiPut) {
                try {
                    await window.apiPut(`/customers/${id}`, {
                        name: newName,
                        phone: newPhone,
                        email: newEmail,
                        address: newAddress
                    });
                    showSuccess('Cliente actualizado', 'Datos guardados en servidor');
                    updateCustomersList();
                    return;
                } catch (e) {
                    showError('Error', 'No se pudo actualizar el cliente en servidor');
                }
            }

            customer.name = newName;
            customer.phone = newPhone;
            customer.email = newEmail;
            customer.address = newAddress;
            
            saveToLocalStorage();
            updateCustomersList();
        }
        
        async function deleteCustomer(id) {
            if (!confirm('¿Estás seguro de eliminar este cliente?')) return;
            
            if (window.USE_API && window.apiDelete) {
                try {
                    await window.apiDelete(`/customers/${id}`);
                    showSuccess('Eliminado', 'Cliente eliminado del servidor');
                    updateCustomersList();
                    return;
                } catch(e) {
                    showError('Error', 'No se pudo eliminar del servidor');
                }
            }
            
            customers = customers.filter(c => c.id !== id);
            saveToLocalStorage();
            updateCustomersList();
        }

        // Funciones de control de caja
        function openCashRegister() {
            const initialCashStr = document.getElementById('initial-cash').value || '';
            let initialCash = parsePriceInput(initialCashStr) || 0;
            // Asumir miles en COP si el valor es pequeño
            if (settings.currency === 'COP' && initialCash > 0 && initialCash < 1000) {
                initialCash = initialCash * 1000;
            }
            
            if (initialCash <= 0) {
                alert('Ingrese un monto válido para abrir la caja');
                return;
            }
            
            cashRegister.isOpen = true;
            cashRegister.initialCash = initialCash;
            cashRegister.currentCash = initialCash;
            cashRegister.sessionStart = new Date().toISOString();
            cashRegister.movements = [{
                date: new Date().toISOString(),
                description: 'Apertura de caja',
                income: initialCash,
                expense: 0,
                type: 'opening',
                user: currentUser.username
            }];
            
            (async () => {
              try {
                if (window.USE_API && window.openCash) {
                  const acc = window.POS_ACCOUNT_ID;
                  const store = (currentUser && currentUser.store) || 'principal';
                  const res = await window.openCash({ account_id: acc, opening_amount: initialCash, user: currentUser.username, store: store });
                  if (res && res.cash) {
                    cashRegister.isOpen = Boolean(res.cash.is_open);
                    cashRegister.initialCash = Number(res.cash.opening_amount) || initialCash;
                  }
                }
              } catch (_) {}
              saveToLocalStorage();
              updateCashRegisterUI();
              document.getElementById('close-cash-btn').disabled = false;
              alert('Caja abierta correctamente');
            })();
        }

        function closeCashRegister() {
            const finalCashStr = document.getElementById('final-cash').value || '';
            let finalCash = parsePriceInput(finalCashStr) || 0;
            // Asumir miles en COP si el valor es pequeño
            if (settings.currency === 'COP' && finalCash > 0 && finalCash < 1000) {
                finalCash = finalCash * 1000;
            }
            
            if (finalCash <= 0) {
                alert('Ingrese el monto de efectivo contado');
                return;
            }
            
            // Calcular efectivo esperado
            const expectedCash = cashRegister.currentCash;
            const difference = finalCash - expectedCash;
            
            // Registrar cierre de caja
            cashRegister.movements.push({
                date: new Date().toISOString(),
                description: 'Cierre de caja',
                income: 0,
                expense: 0,
                type: 'closing',
                counted: finalCash,
                expected: expectedCash,
                difference: difference,
                user: currentUser.username
            });

            (async () => {
              try {
                if (window.USE_API && window.closeCash) {
                  const acc = window.POS_ACCOUNT_ID;
                  const store = (currentUser && currentUser.store) || 'principal';
                  await window.closeCash({ account_id: acc, closing_amount: finalCash, user: currentUser.username, store: store });
                }
              } catch (_) {}
              cashRegister.isOpen = false;
              saveToLocalStorage();
              updateCashRegisterUI();
              
              document.getElementById('close-cash-btn').disabled = true;
              
              let message = `Caja cerrada correctamente\n`;
              if (currentUser && currentUser.role === 'admin') {
                  message += `Efectivo esperado: ${formatCurrency(expectedCash)}\n`;
              }
              message += `Efectivo contado: ${formatCurrency(finalCash)}\n`;
              message += `Diferencia: ${formatCurrency(difference)}`;
              if (difference !== 0) {
                  message += `\n\n${difference > 0 ? 'Sobrante' : 'Faltante'} de caja`;
              }
              alert(message);
            })();
            // Construir resumen para historial
            const salesTotal = cashRegister.movements
                .filter(m => m.type === 'income')
                .reduce((sum, m) => sum + (m.income || 0), 0);
            const otherIncomeTotal = cashRegister.movements
                .filter(m => (m.income || 0) > 0 && (m.type === 'other' || m.type === 'adjustment'))
                .reduce((sum, m) => sum + (m.income || 0), 0);
            const expensesTotal = cashRegister.movements
                .filter(m => (m.expense || 0) > 0)
                .reduce((sum, m) => sum + (m.expense || 0), 0);
            const initial = cashRegister.initialCash || 0;

            const historyEntry = {
                date: cashRegister.sessionStart || new Date().toISOString(),
                initialCash: initial,
                cashSales: salesTotal,
                otherIncome: otherIncomeTotal,
                expenses: expensesTotal,
                expectedCash: expectedCash,
                countedCash: finalCash,
                difference: difference,
                user: currentUser.username,
                store: currentUser.store,
                movements: cashRegister.movements.slice()
            };
            cashHistory.push(historyEntry);
            cashRegister.initialCash = 0;
            cashRegister.currentCash = 0;
            cashRegister.sessionStart = null;
            cashRegister.movements = [];
            saveToLocalStorage();

        }

        async function registerCashMovement(description, income, expense, type) {
            if (!cashRegister.isOpen) {
                alert('La caja no está abierta');
                return;
            }

            // Integración API: Registrar TODOS los movimientos (incluyendo ventas)
            if (window.USE_API) {
                const skipServerSync =
                    (typeof description === 'string' && (
                        description.startsWith('Factura #') ||
                        description.startsWith('Gasto:') ||
                        description.startsWith('Vale:')
                    ));
                
                try {
                    if (skipServerSync) throw new Error('skip_sync');
                    const accId = window.POS_ACCOUNT_ID;
                    let apiType = 'income';
                    let amount = 0;
                    
                    if (income > 0) {
                        amount = income;
                        apiType = 'income';
                    } else if (expense > 0) {
                        amount = expense;
                        apiType = 'expense';
                    }

                    const apiUrl = window.API_BASE || '/api';
                    const res = await fetch(`${apiUrl}/cash/movement`, {
                        method: 'POST',
                        headers: { 
                            'Content-Type': 'application/json',
                            'X-Account-ID': accId
                        },
                        body: JSON.stringify({
                            type: apiType,
                            amount: amount,
                            description: description,
                            user: currentUser.username,
                            store: (currentUser && currentUser.store) || 'principal' // Usar store del usuario o principal
                        })
                    });
                    
                    if (!res.ok) {
                        console.error('Error registrando movimiento en servidor');
                    }
                } catch (e) {
                    if (!(e && e.message === 'skip_sync')) {
                        console.error('Error de red al registrar movimiento:', e);
                    }
                }
            }
            
            const movement = {
                date: new Date().toISOString(),
                description,
                income: income || 0,
                expense: expense || 0,
                type: type || 'other',
                user: currentUser.username
            };
            
            cashRegister.movements.push(movement);
            cashRegister.currentCash += income - expense;
            
            saveToLocalStorage();
            updateCashRegisterUI();
        }
        window.updateCashRegisterUI = updateCashRegisterUI;
        window.updateDashboardMetrics = updateDashboardMetrics;

        async function updateDashboardMetrics() {
            // 1. Calcular métricas locales primero (como fallback)
            let localData = {
                today: { total: 0, profit: 0 },
                week: { total: 0, profit: 0 },
                month: { total: 0, profit: 0 },
                averageTicket: 0,
                salesDistribution: []
            };

            if (window.sales && window.sales.length > 0) {
                const now = new Date();
                
                // Today
                const todayStart = new Date(now); todayStart.setHours(0,0,0,0);
                const todayEnd = new Date(now); todayEnd.setHours(23,59,59,999);

                // Week (Monday start)
                const weekStart = new Date(now);
                const day = weekStart.getDay() || 7; 
                if (day !== 1) weekStart.setHours(-24 * (day - 1));
                else weekStart.setHours(0,0,0,0);
                weekStart.setHours(0,0,0,0);
                
                const weekEnd = new Date(weekStart);
                weekEnd.setDate(weekStart.getDate() + 6);
                weekEnd.setHours(23,59,59,999);

                // Month
                const monthStart = new Date(now.getFullYear(), now.getMonth(), 1, 0,0,0,0);
                const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23,59,59,999);

                let totalSalesToday = 0;
                let countSalesToday = 0;
                const distMap = {};

                window.sales.forEach(sale => {
                    const d = new Date(sale.date);
                    // Ensure valid numbers
                    const total = Number(sale.total) || 0;
                    const profit = Number(sale.profit) || 0;

                    if (d >= todayStart && d <= todayEnd) {
                        localData.today.total += total;
                        localData.today.profit += profit;
                        totalSalesToday += total;
                        countSalesToday++;
                    }
                    if (d >= weekStart && d <= weekEnd) {
                        localData.week.total += total;
                        localData.week.profit += profit;
                    }
                    if (d >= monthStart && d <= monthEnd) {
                        localData.month.total += total;
                        localData.month.profit += profit;
                    }

                    // Distribution (approximate from items if available)
                    if (sale.items && Array.isArray(sale.items)) {
                        sale.items.forEach(item => {
                            const cat = item.category || 'General';
                            // Si el item no tiene precio total explícito, calcularlo
                            const itemTotal = (Number(item.price) || 0) * (Number(item.quantity) || 1);
                            if (!distMap[cat]) distMap[cat] = 0;
                            distMap[cat] += itemTotal;
                        });
                    }
                });

                if (countSalesToday > 0) {
                    localData.averageTicket = totalSalesToday / countSalesToday;
                }
                
                // Convert distribution map to array
                localData.salesDistribution = Object.keys(distMap).map(k => ({
                    category: k,
                    total: distMap[k]
                }));
            }

            // 2. Intentar obtener datos del servidor si está disponible
            let serverData = null;
            if (window.USE_API && currentUser && (currentUser.role === 'admin' || currentUser.role === 'super_admin')) {
                try {
                    const accId = window.POS_ACCOUNT_ID;
                    const storeParam = (window.currentUser && window.currentUser.store) || 'principal';
                    const query = `store=${encodeURIComponent(storeParam)}&account_id=${encodeURIComponent(accId)}`;
                    
                    serverData = await window.apiGet(`/dashboard/metrics?${query}`);
                } catch (err) {
                    console.warn('Error fetching dashboard metrics, using local data:', err);
                }
            }

            // 3. Decidir qué datos usar (Servidor > Local)
            const data = serverData || localData;

            // Solo mostrar si hay datos y usuario autorizado
            if (!currentUser || (currentUser.role !== 'admin' && currentUser.role !== 'super_admin')) {
                return;
            }
                
            if (data) {
                // Extraer datos (soporte para estructura nueva y fallback antigua)
                const todayTotal = data.today ? data.today.total : (data.totalSales || 0);
                const todayProfit = data.today ? data.today.profit : (data.netProfit || 0);
                
                const weekTotal = data.week ? data.week.total : 0;
                const weekProfit = data.week ? data.week.profit : 0;
                
                const monthTotal = data.month ? data.month.total : 0;
                const monthProfit = data.month ? data.month.profit : 0;

                const margin = (todayTotal > 0) ? ((todayProfit / todayTotal) * 100) : 0;

                const totalSalesEl = document.getElementById('total-sales-today');
                const netProfitEl = document.getElementById('net-profit');
                const totalSalesWeekEl = document.getElementById('total-sales-week');
                const netProfitWeekEl = document.getElementById('net-profit-week');
                const totalSalesMonthEl = document.getElementById('total-sales-month');
                const netProfitMonthEl = document.getElementById('net-profit-month');

                const profitMarginEl = document.getElementById('profit-margin');
                const avgTicketEl = document.getElementById('average-ticket');
                
                if (totalSalesEl) totalSalesEl.textContent = formatCurrency(todayTotal);
                if (netProfitEl) netProfitEl.textContent = formatCurrency(todayProfit);
                
                if (totalSalesWeekEl) totalSalesWeekEl.textContent = formatCurrency(weekTotal);
                if (netProfitWeekEl) netProfitWeekEl.textContent = formatCurrency(weekProfit);
                
                if (totalSalesMonthEl) totalSalesMonthEl.textContent = formatCurrency(monthTotal);
                if (netProfitMonthEl) netProfitMonthEl.textContent = formatCurrency(monthProfit);

                if (profitMarginEl) profitMarginEl.textContent = margin.toFixed(2) + '%';
                if (avgTicketEl) avgTicketEl.textContent = formatCurrency(data.averageTicket || 0);
                
                // Actualizar gráfico de comparación
                updateSalesComparisonChart(data);
            }
        }
        
        let salesCompChartInstance = null;
        function updateSalesComparisonChart(data) {
            const ctx = document.getElementById('salesComparisonChart');
            if (!ctx) return;
            
            if (salesCompChartInstance) {
                salesCompChartInstance.destroy();
            }
            
            if (typeof Chart === 'undefined') return;

            // Data extraction with safe fallbacks
            const valAntier = (data.dayBefore && data.dayBefore.total) || 0;
            const valAyer = (data.yesterday && data.yesterday.total) || 0;
            const valHoy = (data.today && data.today.total) || 0;
            const valManana = (data.projected && data.projected.total) || 0;

            const labels = ['Antier', 'Ayer', 'Hoy', 'Mañana (Est)'];
            const values = [valAntier, valAyer, valHoy, valManana];
            // Colors: Gray, Blue, Green (Primary), Yellow/Orange (Projected)
            const colors = ['#bdc3c7', '#3498db', '#369703', '#f39c12']; 

            salesCompChartInstance = new Chart(ctx, {
                type: 'bar',
                data: {
                    labels: labels,
                    datasets: [{
                        label: 'Ventas',
                        data: values,
                        backgroundColor: colors,
                        borderColor: colors,
                        borderWidth: 1,
                        borderRadius: 4
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: {
                        legend: { display: false },
                        tooltip: {
                            callbacks: {
                                label: function(context) {
                                    return formatCurrency(context.raw);
                                }
                            }
                        }
                    },
                    scales: {
                        y: {
                            beginAtZero: true,
                            ticks: {
                                callback: function(value) {
                                    // Simplificar visualización de eje Y
                                    if (value >= 1000000) return '$' + (value/1000000).toFixed(1) + 'M';
                                    if (value >= 1000) return '$' + (value/1000).toFixed(0) + 'k';
                                    return value;
                                }
                            }
                        }
                    }
                }
            });
        }

        async function updateCashRegisterUI() {
            const cashStatus = document.getElementById('cash-status');
            const initialCashDisplay = document.getElementById('initial-cash-display');
            const cashSales = document.getElementById('cash-sales');
            const otherIncome = document.getElementById('other-income');
            const totalExpenses = document.getElementById('total-expenses');
            const expectedCash = document.getElementById('expected-cash');
            const cashTransfers = document.getElementById('cash-transfers');
            const closeCashBtn = document.getElementById('close-cash-btn');
            const cashMovements = document.getElementById('cash-movements');
            const cashDifference = document.getElementById('cash-difference');

            // Intento de sincronización con servidor
            if (window.USE_API) {
                try {
                    const accId = window.POS_ACCOUNT_ID;
                    const apiUrl = window.API_BASE || '/api';
                    const storeParam = (window.currentUser && window.currentUser.store) || 'principal';
                    const query = `store=${encodeURIComponent(storeParam)}&account_id=${encodeURIComponent(accId)}`;
                    
                    // Separate fetch calls for better error isolation
                    let data = null;
                    let moves = null;
                    
                    try {
                        data = await window.apiGet(`/cash/summary?${query}`);
                    } catch (err) {
                        console.warn('Error fetching cash summary:', err);
                    }

                    try {
                        moves = await window.apiGet(`/cash/movements?${query}`);
                    } catch (err) {
                        console.warn('Error fetching cash movements:', err);
                    }

                        // Actualizar estado local con la verdad del servidor (si existe respuesta)
                        if (data) {
                            cashRegister.isOpen = Boolean(data.isOpen);
                            if (cashRegister.isOpen) {
                                cashRegister.initialCash = Number(data.initialCash) || 0;
                            }
                            // Persistir el nuevo estado
                            try {
                                const key = getAccountStorageKey('pos_cash_register');
                                localStorage.setItem(key, JSON.stringify(cashRegister));
                            } catch (_) {}
                        }

                        if (cashRegister.isOpen) {
                            cashStatus.textContent = 'Abierta';
                            cashStatus.style.color = '#369703';
                            closeCashBtn.disabled = false;

                            if (data && data.isOpen) {
                                // Datos del servidor
                                initialCashDisplay.textContent = formatCurrency(data.initialCash || 0);
                                cashSales.textContent = formatCurrency(data.cashSales || 0);
                                otherIncome.textContent = formatCurrency(data.otherIncome || 0);
                                totalExpenses.textContent = formatCurrency(data.expenses || 0);
                                expectedCash.textContent = formatCurrency(data.expectedCash || 0);
                                if (cashTransfers) cashTransfers.textContent = formatCurrency(data.transfersTotal || 0);
                            } else {
                                // Fallback datos locales
                                const salesTotal = cashRegister.movements
                                    .filter(m => m.type === 'income')
                                    .reduce((sum, m) => sum + (m.income || 0), 0);
                                const otherIncomeTotal = cashRegister.movements
                                    .filter(m => (m.income || 0) > 0 && (m.type === 'other' || m.type === 'adjustment'))
                                    .reduce((sum, m) => sum + (m.income || 0), 0);
                                const expensesTotal = cashRegister.movements
                                    .filter(m => (m.expense || 0) > 0)
                                    .reduce((sum, m) => sum + (m.expense || 0), 0);
                                const expected = (cashRegister.initialCash || 0) + salesTotal + otherIncomeTotal - expensesTotal;
                                initialCashDisplay.textContent = formatCurrency(cashRegister.initialCash || 0);
                                cashSales.textContent = formatCurrency(salesTotal);
                                otherIncome.textContent = formatCurrency(otherIncomeTotal);
                                totalExpenses.textContent = formatCurrency(expensesTotal);
                                expectedCash.textContent = formatCurrency(expected);
                            }
                        } else {
                            cashStatus.textContent = 'Cerrada';
                            cashStatus.style.color = '#e74c3c';
                            closeCashBtn.disabled = true;
                            
                            initialCashDisplay.textContent = formatCurrency(0);
                            cashSales.textContent = formatCurrency(0);
                            otherIncome.textContent = formatCurrency(0);
                            totalExpenses.textContent = formatCurrency(0);
                            expectedCash.textContent = formatCurrency(0);
                            if (cashTransfers) cashTransfers.textContent = formatCurrency(0);
                        }

                        // Ocultar "Efectivo esperado" para usuario local
                        const isLocal = currentUser && currentUser.role !== 'admin' && currentUser.role !== 'super_admin';
                        const expectedRow = expectedCash && expectedCash.closest('p');
                        if (expectedRow) expectedRow.classList.toggle('hidden', !!isLocal);

                        // Mostrar movimientos desde API
                        if (cashMovements) {
                            cashMovements.innerHTML = '';
                            if (Array.isArray(moves)) {
                                moves.forEach(movement => {
                                    const row = document.createElement('tr');
                                    row.innerHTML = `
                                        <td>${formatTimeHM(movement.date)}</td>
                                        <td>${movement.description} <small>(${movement.user})</small></td>
                                        <td>${movement.income > 0 ? formatCurrency(movement.income) : '-'}</td>
                                        <td>${movement.expense > 0 ? formatCurrency(movement.expense) : '-'}</td>
                                    `;
                                    cashMovements.appendChild(row);
                                });
                            }
                        }
                        
                        return; // Salir si la actualización remota fue exitosa
                } catch (e) {
                    console.warn('Error sincronizando caja con servidor, usando local:', e);
                }
            }
            
            if (cashRegister.isOpen) {
                cashStatus.textContent = 'Abierta';
                cashStatus.style.color = '#369703';
                closeCashBtn.disabled = false;
                
                // Calcular totales
                const salesTotal = cashRegister.movements
                    .filter(m => m.type === 'income')
                    .reduce((sum, m) => sum + m.income, 0);
                
                const otherIncomeTotal = cashRegister.movements
                    .filter(m => m.income > 0 && (m.type === 'other' || m.type === 'adjustment'))
                    .reduce((sum, m) => sum + m.income, 0);
                
                const expensesTotal = cashRegister.movements
                    .filter(m => m.expense > 0)
                    .reduce((sum, m) => sum + m.expense, 0);
                
                const expected = cashRegister.initialCash + salesTotal + otherIncomeTotal - expensesTotal;
                
                initialCashDisplay.textContent = formatCurrency(cashRegister.initialCash);
                cashSales.textContent = formatCurrency(salesTotal);
                otherIncome.textContent = formatCurrency(otherIncomeTotal);
                totalExpenses.textContent = formatCurrency(expensesTotal);
                expectedCash.textContent = formatCurrency(expected);

                // Ocultar "Efectivo esperado" para usuario local (refuerzo en UI)
                const isLocal2 = currentUser && currentUser.role !== 'admin' && currentUser.role !== 'super_admin';
                const expectedRow2 = expectedCash && expectedCash.closest('p');
                if (expectedRow2) expectedRow2.classList.toggle('hidden', !!isLocal2);
                
                if (cashMovements) {
                    cashMovements.innerHTML = '';
                    cashRegister.movements.forEach(movement => {
                        const row = document.createElement('tr');
                        row.innerHTML = `
                        <td>${formatTimeHM(movement.date)}</td>
                                <td>${movement.description} <small>(${movement.user})</small></td>
                                <td>${movement.income > 0 ? formatCurrency(movement.income) : '-'}</td>
                                <td>${movement.expense > 0 ? formatCurrency(movement.expense) : '-'}</td>
                        `;
                        cashMovements.appendChild(row);
                    });
                }
                
                // Mostrar diferencia si hay cierre de caja
                const closingMovement = cashRegister.movements.find(m => m.type === 'closing');
                if (closingMovement) {
                    cashDifference.textContent = `Diferencia: ${formatCurrency(closingMovement.difference)}`;
                    cashDifference.style.color = closingMovement.difference >= 0 ? '#369703' : '#e74c3c';
                } else {
                    cashDifference.textContent = '';
                }
            } else {
                cashStatus.textContent = 'Cerrada';
                cashStatus.style.color = '#e74c3c';
                closeCashBtn.disabled = true;
                initialCashDisplay.textContent = formatCurrency(0);
                cashSales.textContent = formatCurrency(0);
                otherIncome.textContent = formatCurrency(0);
                totalExpenses.textContent = formatCurrency(0);
                expectedCash.textContent = formatCurrency(0);
                if (cashTransfers) cashTransfers.textContent = formatCurrency(0);

            // Ocultar "Efectivo esperado" para usuario local (refuerzo en UI)
            const isLocal3 = currentUser && currentUser.role !== 'admin';
            const expectedRow3 = expectedCash && expectedCash.closest('p');
            if (expectedRow3) expectedRow3.classList.toggle('hidden', !!isLocal3);

                if (cashMovements) {
                    cashMovements.innerHTML = '';
                }
                if (cashDifference) cashDifference.textContent = '';
            }
        }

        // Funciones de gastos y vales
        async function registerExpense() {
            const description = (document.getElementById('expense-description-main') || document.getElementById('expense-description'))?.value || '';
            const rawAmount = document.getElementById('expense-amount').value || '';
            let amount = parsePriceInput(rawAmount) || 0;
            if (settings.currency === 'COP' && amount > 0 && amount < 1000) {
                amount = amount * 1000;
            }
            const category = document.getElementById('expense-category').value;
            
            if (!description || amount <= 0) {
                alert('Complete todos los campos correctamente');
                return;
            }
            
            const expensePayload = {
                description,
                amount,
                category,
                date: new Date().toISOString(),
                store: currentUser.store
            };
            
            if (window.USE_API && window.apiPost) {
                try {
                    const saved = await window.apiPost('/expenses', expensePayload);
                    if (saved && saved.id) {
                        expenses.unshift({ ...saved, user: currentUser.username });
                    } else {
                        expenses.unshift({ id: Date.now().toString(), ...expensePayload, user: currentUser.username });
                    }
                } catch (e) {
                    console.warn('Error guardando gasto en servidor, usando local:', e);
                    expenses.unshift({ id: Date.now().toString(), ...expensePayload, user: currentUser.username });
                }
            } else {
                expenses.unshift({ id: Date.now().toString(), ...expensePayload, user: currentUser.username });
            }
            
            // Registrar movimiento de caja
            if (cashRegister.isOpen) {
                registerCashMovement(
                    `Gasto: ${description}`,
                    0,
                    amount,
                    'expense'
                );
            }
            
            saveToLocalStorage();
            updateExpensesList();
            
            const descMain = document.getElementById('expense-description-main');
            const descLegacy = document.getElementById('expense-description');
            if (descMain) descMain.value = '';
            if (descLegacy && !descMain) descLegacy.value = '';
            document.getElementById('expense-amount').value = '';
            document.getElementById('expense-category').value = 'general';
            
            alert('Gasto registrado correctamente');
        }

        function updateExpensesList() {
            const expensesList = document.getElementById('expenses-list');
            expensesList.innerHTML = '';
            
            // Filtrar gastos por tienda si el usuario no es admin
            let expensesToShow = expenses;
            if (currentUser.role !== 'admin') {
                expensesToShow = expenses.filter(e => e.store === currentUser.store);
            }
            
            if (expensesToShow.length === 0) {
                expensesList.innerHTML = '<p style="text-align: center; padding: 20px; color: #666;">No hay gastos registrados</p>';
                return;
            }
            
            expensesToShow.forEach(expense => {
                const item = document.createElement('div');
                item.className = 'expense-item';
                item.innerHTML = `
                    <div>
                        <strong>${expense.description}</strong>
                        <div style="font-size: 13px; color: #666;">
                            ${new Date(expense.date).toLocaleDateString()} • ${expense.category} • ${expense.user}
                        </div>
                    </div>
                    <div style="color: #e74c3c; font-weight: bold;">
                        -${formatCurrency(expense.amount)}
                    </div>
                `;
                expensesList.appendChild(item);
            });
        }

        function updateEmployeeSelect() {
            const select = document.getElementById('employee-select');
            select.innerHTML = '<option value="">Seleccionar empleado</option>';
            
            users.forEach(user => {
                if (user.role !== 'admin' && (currentUser.role === 'admin' || user.store === currentUser.store)) {
                    const option = document.createElement('option');
                    option.value = user.username;
                    option.textContent = user.name;
                    select.appendChild(option);
                }
            });
        }

        function registerLoan() {
            const employee = document.getElementById('employee-select').value;
            const amount = parseFloat(document.getElementById('loan-amount').value) || 0;
            const reason = document.getElementById('loan-reason').value;
            
            if (!employee || amount <= 0 || !reason) {
                alert('Complete todos los campos correctamente');
                return;
            }
            
            const loan = {
                id: Date.now().toString(),
                date: new Date().toISOString(),
                employee,
                amount,
                reason,
                status: 'active',
                user: currentUser.username,
                store: currentUser.store
            };
            
            employeeLoans.push(loan);
            
            // Registrar movimiento de caja
            if (cashRegister.isOpen) {
                registerCashMovement(
                    `Préstamo a ${employee}: ${reason}`,
                    0,
                    amount,
                    'loan'
                );
            }
            
            saveToLocalStorage();
            updateLoansList();
            
            document.getElementById('employee-select').value = '';
            document.getElementById('loan-amount').value = '';
            document.getElementById('loan-reason').value = '';
            
            alert('Préstamo registrado correctamente');
        }

        function updateLoansList() {
            const loansList = document.getElementById('loans-list');
            loansList.innerHTML = '';
            
            // Filtrar préstamos por tienda si el usuario no es admin
            let loansToShow = employeeLoans;
            if (currentUser.role !== 'admin') {
                loansToShow = employeeLoans.filter(l => l.store === currentUser.store);
            }
            
            const activeLoans = loansToShow.filter(loan => loan.status === 'active');
            
            if (activeLoans.length === 0) {
                loansList.innerHTML = '<p style="text-align: center; padding: 20px; color: #666;">No hay préstamos activos</p>';
                return;
            }
            
            activeLoans.forEach(loan => {
                const item = document.createElement('div');
                item.className = 'loan-item';
                item.innerHTML = `
                    <div>
                        <strong>${loan.employee}</strong>
                        <div style="font-size: 13px; color: #666;">
                            ${new Date(loan.date).toLocaleDateString()} • ${loan.reason}
                        </div>
                    </div>
                    <div>
                        <span style="color: #e74c3c; font-weight: bold;">${formatCurrency(loan.amount)}</span>
                        <button class="primary" onclick="payLoan('${loan.id}')" style="padding: 3px 8px; margin-left: 10px;">
                            <i class="fas fa-money-check"></i> Pagar
                        </button>
                    </div>
                `;
                loansList.appendChild(item);
            });
        }

        function payLoan(loanId) {
            const loan = employeeLoans.find(l => l.id === loanId);
            if (!loan) return;
            
            // Verificar permisos para pagar préstamos de otras tiendas
            if (currentUser.role !== 'admin' && loan.store !== currentUser.store) {
                alert('No tiene permisos para gestionar préstamos de otras tiendas');
                return;
            }
            
            if (!confirm(`¿Marcar el préstamo de ${formatCurrency(loan.amount)} a ${loan.employee} como pagado?`)) return;
            
            loan.status = 'paid';
            loan.paidDate = new Date().toISOString();
            
            saveToLocalStorage();
            updateLoansList();
            
            alert('Préstamo marcado como pagado');
        }

        // Funciones de control de horarios
        function updateCurrentTime() {
            const now = new Date();
            document.getElementById('current-time-display').textContent = formatTimeHMS(now);
        }

        async function clockIn() {
            const now = new Date();
            
            // API Integration
            if (window.USE_API && window.apiPost) {
                try {
                    const payload = {
                        employee_id: currentUser.id, // Assuming currentUser has the employee ID
                        store: currentUser.store || 'store1'
                    };
                    // If currentUser doesn't have numeric ID (e.g. admin/local), try to find in employees list
                    if (!payload.employee_id || isNaN(payload.employee_id)) {
                        const emp = employees.find(e => e.name === currentUser.username || e.username === currentUser.username);
                        if (emp) payload.employee_id = emp.id;
                    }

                    const res = await window.apiPost('/attendance/clockin', payload);
                    if (res) {
                        await syncFetchAttendance();
                        updateAttendanceUI();
                        updateAttendanceList();
                        alert(`Entrada registrada a las ${formatTimeHM(now)}`);
                        return;
                    }
                } catch (e) {
                    console.error('API ClockIn Error:', e);
                    if (window.navigator.onLine) {
                         alert('Error al registrar entrada en servidor: ' + e.message);
                         return;
                    }
                }
            }

            // Fallback Local (solo si no hay API o error offline)
            // Verificar si ya hay un registro de entrada hoy
            const today = now.toLocaleDateString();
            const existingEntry = timeAttendance.find(entry => 
                entry.user === currentUser.username && 
                new Date(entry.clockIn).toLocaleDateString() === today &&
                !entry.clockOut
            );
            
            if (existingEntry) {
                alert('Ya registró su entrada hoy');
                return;
            }
            
            const entry = {
                id: Date.now().toString(),
                user: currentUser.username,
                clockIn: now.toISOString(),
                clockOut: null,
                store: currentUser.store
            };
            
            timeAttendance.push(entry);
            saveToLocalStorage();
            updateAttendanceUI();
            updateAttendanceList();

            // Notificar al administrador cuando un usuario local registre entrada
            try {
                if (currentUser && currentUser.role === 'local') {
                    addAdminNotification({
                        kind: 'attendance',
                        message: 'Usuario local registró entrada',
                        details: {
                            usuario: currentUser.username,
                            hora: formatTimeHM(now),
                            tienda: currentUser.store
                        }
                    });
                }
            } catch (_) {}
            
            alert(`Entrada registrada a las ${formatTimeHM(now)}`);
        }

        async function clockOut() {
            const now = new Date();
            
            // API Integration
            if (window.USE_API && window.apiPost) {
                try {
                    let employeeId = currentUser.id;
                     // If currentUser doesn't have numeric ID (e.g. admin/local), try to find in employees list
                    if (!employeeId || isNaN(employeeId)) {
                        const emp = employees.find(e => e.name === currentUser.username || e.username === currentUser.username);
                        if (emp) employeeId = emp.id;
                    }

                    const payload = {
                        employee_id: employeeId
                    };

                    const res = await window.apiPost('/attendance/clockout', payload);
                    if (res) {
                        await syncFetchAttendance();
                        updateAttendanceUI();
                        updateAttendanceList();
                        alert(`Salida registrada a las ${formatTimeHM(now)}`);
                        return;
                    }
                } catch (e) {
                     console.error('API ClockOut Error:', e);
                     if (window.navigator.onLine) {
                         alert('Error al registrar salida en servidor: ' + e.message);
                         return;
                    }
                }
            }

            // Fallback Local
            // Encontrar el registro de entrada de hoy
            const today = now.toLocaleDateString();
            const entryIndex = timeAttendance.findIndex(entry => 
                entry.user === currentUser.username && 
                new Date(entry.clockIn).toLocaleDateString() === today &&
                !entry.clockOut
            );
            
            if (entryIndex === -1) {
                alert('No hay registro de entrada para hoy');
                return;
            }
            
            timeAttendance[entryIndex].clockOut = now.toISOString();
            saveToLocalStorage();
            updateAttendanceUI();
            updateAttendanceList();

            // Notificar al administrador cuando un usuario local registre salida
            try {
                if (currentUser && currentUser.role === 'local') {
                    addAdminNotification({
                        kind: 'attendance',
                        message: 'Usuario local registró salida',
                        details: {
                            usuario: currentUser.username,
                            hora: formatTimeHM(now),
                            tienda: currentUser.store
                        }
                    });
                }
            } catch (_) {}
            
            alert(`Salida registrada a las ${formatTimeHM(now)}`);
        }

        function updateAttendanceUI() {
            const clockInBtn = document.getElementById('clock-in-btn');
            const clockOutBtn = document.getElementById('clock-out-btn');
            
            const now = new Date();
            const today = now.toLocaleDateString();
            
            const hasClockedIn = timeAttendance.some(entry => 
                entry.user === currentUser.username && 
                new Date(entry.clockIn).toLocaleDateString() === today &&
                !entry.clockOut
            );
            
            if (hasClockedIn) {
                clockInBtn.disabled = true;
                clockOutBtn.disabled = false;
            } else {
                clockInBtn.disabled = false;
                clockOutBtn.disabled = true;
            }
        }

        function updateAttendanceList() {
            const attendanceList = document.getElementById('attendance-list');
            attendanceList.innerHTML = '';
            
            // Filtrar registros por tienda si el usuario no es admin
            let entriesToShow = timeAttendance;
            if (currentUser.role !== 'admin') {
                entriesToShow = timeAttendance.filter(entry => entry.store === currentUser.store);
            }
            
            const userEntries = entriesToShow
                .filter(entry => entry.user === currentUser.username)
                .sort((a, b) => new Date(b.clockIn) - new Date(a.clockIn))
                .slice(0, 10); // Mostrar solo los últimos 10 registros
            
            if (userEntries.length === 0) {
                attendanceList.innerHTML = '<p style="text-align: center; padding: 20px; color: #666;">No hay registros de asistencia</p>';
                return;
            }
            
            userEntries.forEach(entry => {
                const clockInDate = new Date(entry.clockIn);
                const clockOutDate = entry.clockOut ? new Date(entry.clockOut) : null;
                
                let hoursWorked = '--';
                if (clockOutDate) {
                    const diffMs = clockOutDate - clockInDate;
                    const diffHrs = Math.floor(diffMs / 3600000);
                    const diffMins = Math.floor((diffMs % 3600000) / 60000);
                    hoursWorked = `${diffHrs}h ${diffMins}m`;
                }
                
                const item = document.createElement('div');
                item.className = 'expense-item';
                item.innerHTML = `
                    <div>
                        <strong>${clockInDate.toLocaleDateString()}</strong>
                        <div style="font-size: 13px; color: #666;">
                            Entrada: ${formatTimeHM(clockInDate)} | 
                            Salida: ${clockOutDate ? formatTimeHM(clockOutDate) : '--'} |
                            Horas: ${hoursWorked}
                        </div>
                    </div>
                    <div>
                        ${!clockOutDate ? '<span style="color: #369703;">En curso</span>' : ''}
                    </div>
                `;
                attendanceList.appendChild(item);
            });
        }

        // ===== Pantalla: Ingreso Personal =====
        // Global polling interval
        let attendancePollingInterval = null;

        async function syncFetchAttendance() {
            // Guard: Require valid session and account ID
            if (!currentUser || !window.POS_ACCOUNT_ID || window.POS_ACCOUNT_ID === 'default') {
                return;
            }

            // Start polling if not active (every 5 seconds for real-time sync)
            if (!attendancePollingInterval) {
                attendancePollingInterval = setInterval(() => {
                    // Re-check auth inside interval
                    if (currentUser && window.POS_ACCOUNT_ID && window.POS_ACCOUNT_ID !== 'default' && document.visibilityState === 'visible') {
                        syncFetchAttendance();
                    }
                }, 5000);
            }

            try {
                // Use safe store parameter
                const storeVal = (currentUser.store && currentUser.store !== 'principal') ? currentUser.store : 'all';
                
                // Fetch without date parameter to avoid timezone issues, filter in frontend
                const response = await fetch(`${API_BASE}/attendance?store=${storeVal}&_t=${Date.now()}`, {
                    headers: {
                        'Authorization': `Bearer ${window.POS_SESSION_TOKEN}`,
                        'X-Account-ID': window.POS_ACCOUNT_ID
                    }
                });
                if (response.ok) {
                    const data = await response.json();
                    timeAttendance = data.map(r => ({
                        id: r.id,
                        user: r.employee_name,
                        clockIn: r.clock_in,
                        clockOut: r.clock_out,
                        store: r.store,
                        employee_id: r.employee_id
                    }));
                    renderStaffAttendanceTable();
                    if (typeof updateEmployeesAttendancePanel === 'function') updateEmployeesAttendancePanel();
                }
            } catch (e) {
                console.error('Error fetching attendance:', e);
            }
        }

        function renderStaffAttendanceTable() {
            const tbody = document.getElementById('staff-attendance-body');
            if (!tbody) return;
            
            // Ensure employees are loaded
            if (employees.length === 0 && !window.employeesFetchTriggered) {
                console.log('Employees list empty, triggering fetch...');
                window.employeesFetchTriggered = true;
                syncFetchEmployees().then(() => {
                    window.employeesFetchTriggered = false;
                });
            }

            // Only clear if we are going to redraw
            
            let employeesToShow = employees;
            if (currentUser && currentUser.role !== 'admin') {
                employeesToShow = employees.filter(e => !e.store || e.store === currentUser.store);
            }

            if (employeesToShow.length === 0) {
                tbody.innerHTML = '';
                const tr = document.createElement('tr');
                const td = document.createElement('td');
                td.colSpan = 5;
                td.textContent = 'No hay empleados registrados';
                td.style.textAlign = 'center';
                td.style.color = '#666';
                tr.appendChild(td);
                tbody.appendChild(tr);
                return;
            }

            // Generate HTML buffer first to minimize DOM thrashing
            let htmlBuffer = '';
            const todayStr = new Date().toLocaleDateString();

            employeesToShow.forEach(emp => {
                const empId = emp.id ? String(emp.id).trim() : '';
                if (!empId) {
                    // console.warn('Employee without ID:', emp);
                    // continue or return? forEach return acts as continue
                    // But if we return, we don't render this employee.
                    // If ID is missing, we can't clock in/out safely.
                }

                // Find all entries for this employee
                const employeeEntries = timeAttendance.filter(entry => {
                    // Check by ID first
                    const idMatch = (entry.employee_id && empId) && 
                                  String(entry.employee_id).trim() === empId;
                    
                    // Fallback to name match (case insensitive, trimmed)
                    const entryName = (entry.user || '').toLowerCase().trim();
                    const empName = (emp.name || emp.username || '').toLowerCase().trim();
                    const nameMatch = entryName === empName;
                    
                    return idMatch || nameMatch;
                });

                // Sort by date desc (newest first)
                employeeEntries.sort((a,b) => new Date(b.clockIn) - new Date(a.clockIn));

                // Determine which entry to show
                let latest = employeeEntries.find(e => !e.clockOut); // Active session
                
                if (!latest) {
                    const mostRecent = employeeEntries[0];
                    if (mostRecent) {
                        const entryDate = new Date(mostRecent.clockIn).toLocaleDateString();
                        if (entryDate === todayStr) {
                            latest = mostRecent;
                        }
                    }
                }

                const clockInTime = latest ? formatTimeHM(latest.clockIn) : '--';
                const clockOutTime = latest && latest.clockOut ? formatTimeHM(latest.clockOut) : '--';
                const status = latest ? (latest.clockOut ? 'Completado' : 'En curso') : 'Sin registro';

                // Button state logic:
                // If latest exists AND is active (!clockOut) -> Show "Registrar Salida" (Red)
                // Else -> Show "Registrar Entrada" (Green)
                
                const isClockedIn = latest && !latest.clockOut;
                const attId = (latest && latest.id) ? latest.id : '';

                htmlBuffer += `
                <tr>
                    <td data-label="Empleado">${emp.name || emp.username || '—'}</td>
                    <td data-label="Entrada">${clockInTime}</td>
                    <td data-label="Salida">${clockOutTime}</td>
                    <td data-label="Estado">${status}</td>
                    <td data-label="Acciones">
                        <div class="attendance-actions">
                            ${!isClockedIn ? 
                                `<button class="secondary btn-success" onclick="clockInForEmployee('${empId}')">
                                    <i class="fas fa-sign-in-alt"></i> Registrar Entrada
                                </button>` : 
                                `<button class="secondary btn-danger" onclick="clockOutForEmployee('${empId}', '${attId}')">
                                    <i class="fas fa-sign-out-alt"></i> Registrar Salida
                                </button>`
                            }
                        </div>
                    </td>
                </tr>`;
            });
            
            tbody.innerHTML = htmlBuffer;
        }

        function updateStaffAttendanceScreen() {
            syncFetchAttendance();
        }

        async function clockInForEmployee(empId) {
            const safeId = String(empId).trim();
            if (safeId === 'undefined' || safeId === 'null' || safeId === '') {
                alert('Error: ID de empleado inválido (undefined). Por favor recargue la página.');
                return;
            }

            const emp = employees.find(e => String(e.id).trim() === safeId);
            if (!emp) return alert('Empleado no encontrado');

            // Optimistic UI Update: Create a temporary record immediately
            const nowISO = new Date().toISOString();
            const tempRecord = {
                id: 'temp_' + Date.now(),
                employee_id: emp.id,
                user: emp.name || emp.username,
                clockIn: nowISO,
                clockOut: null,
                store: emp.store || (currentUser ? currentUser.store : 'principal')
            };

            // Add to local state immediately
            timeAttendance.unshift(tempRecord);
            renderStaffAttendanceTable();
            if (typeof updateEmployeesAttendancePanel === 'function') updateEmployeesAttendancePanel();

            try {
                // Use apiPost wrapper to ensure consistent headers and X-Account-ID injection
                const storeVal = emp.store || (currentUser ? currentUser.store : 'store1');
                
                // NOTE: apiPost throws on error, so we catch 400s in the catch block
                const data = await window.apiPost('/attendance/clockin', {
                    employee_id: safeId,
                    employee_name: (emp.name || emp.username || '').trim(),
                    store: storeVal
                });

                // Success: Update the temp record with actual server data
                const idx = timeAttendance.findIndex(r => r.id === tempRecord.id);
                if (idx !== -1) {
                    timeAttendance[idx] = {
                        id: data.id,
                        user: data.employee_name || emp.name,
                        clockIn: data.clock_in,
                        clockOut: data.clock_out,
                        store: data.store,
                        employee_id: data.employee_id
                    };
                }
                alert(`Entrada registrada para ${emp.name}`);
                
                // Notificar al administrador
                try {
                    if (currentUser && currentUser.role === 'local') {
                        addAdminNotification({
                            kind: 'attendance',
                            message: 'Usuario local registró entrada de empleado',
                            details: {
                                empleado: emp.name || emp.username,
                                hora: formatTimeHM(new Date()),
                                tienda: emp.store || currentUser.store,
                                actor: currentUser.username
                            }
                        });
                    }
                } catch (_) {}

            } catch (e) {
                // Handle "already_clocked_in"
                // The apiPost helper throws errors with the message. 
                // Ideally, we should parse the response body from the error if available, but for now checking string message.
                // Or better, let's just refresh if it fails.
                
                console.error('ClockIn Error:', e);
                
                // If it's a known "already clocked in" error, we might want to just sync.
                // But for now, let's alert the message.
                
                alert(e.message);
                
                // Revert optimistic update on fatal error
                const idx = timeAttendance.findIndex(r => r.id === tempRecord.id);
                if (idx !== -1) {
                    timeAttendance.splice(idx, 1);
                    renderStaffAttendanceTable();
                    if (typeof updateEmployeesAttendancePanel === 'function') updateEmployeesAttendancePanel();
                }
            } finally {
                // Always refresh attendance from server to be sure
                await syncFetchAttendance();
            }
        }

        async function clockOutForEmployee(empId, attendanceId = null) {
            const safeId = String(empId).trim();
            // Sanitize attendanceId
            if (attendanceId === 'undefined' || attendanceId === 'null' || attendanceId === '') attendanceId = null;

            const emp = employees.find(e => String(e.id).trim() === safeId);
            if (!emp) return alert('Empleado no encontrado');

            try {
                // Optimistic UI Update: Find the active record and close it
                const nowISO = new Date().toISOString();
                const activeIdx = timeAttendance.findIndex(r => 
                    (attendanceId && String(r.id) === String(attendanceId)) ||
                    (!attendanceId && (String(r.employee_id).trim() === safeId || r.user === emp.name) && !r.clockOut)
                );

                if (activeIdx !== -1) {
                    timeAttendance[activeIdx].clockOut = nowISO;
                    renderStaffAttendanceTable();
                    if (typeof updateEmployeesAttendancePanel === 'function') updateEmployeesAttendancePanel();
                }

                // Use apiPost to ensure correct headers and account ID
                const response = await window.apiPost('/attendance/clockout', {
                    employee_id: safeId,
                    employee_name: (emp.name || emp.username || '').trim(),
                    attendance_id: attendanceId
                });
                
                if (response && activeIdx !== -1) {
                    timeAttendance[activeIdx].clockOut = response.clock_out;
                }

                alert(`Salida registrada para ${emp.name}`);

                // Notificar al administrador
                try {
                    if (currentUser && currentUser.role === 'local') {
                        addAdminNotification({
                            kind: 'attendance',
                            message: 'Usuario local registró salida de empleado',
                            details: {
                                empleado: emp.name || emp.username,
                                hora: formatTimeHM(new Date()),
                                tienda: emp.store || currentUser.store,
                                actor: currentUser.username
                            }
                        });
                    }
                } catch (_) {}

            } catch (e) {
                console.error(e);
                alert(e.message);
            } finally {
                // Always refresh attendance from server
                await syncFetchAttendance();
            }
        }

        // Funciones de reportes
        function updateReports() {
            const startDate = document.getElementById('report-start-date').value;
            const endDate = document.getElementById('report-end-date').value;
            
            // Filtrar ventas por tienda si el usuario no es admin
            let filteredSales = sales;
            if (currentUser.role !== 'admin') {
                filteredSales = sales.filter(sale => sale.store === currentUser.store);
            }
            
            if (startDate) {
                filteredSales = filteredSales.filter(sale => sale.date >= startDate);
            }
            
            if (endDate) {
                filteredSales = filteredSales.filter(sale => sale.date <= endDate + 'T23:59:59');
            }
            
            const totalSales = filteredSales.reduce((sum, sale) => sum + sale.total, 0);
            
            const salesSummary = document.getElementById('sales-summary');
            salesSummary.innerHTML = `
                <li><strong>Ventas totales:</strong> ${formatCurrency(totalSales)}</li>
                <li><strong>Cantidad de ventas:</strong> ${filteredSales.length}</li>
                <li><strong>Ticket promedio:</strong> ${filteredSales.length > 0 ? formatCurrency(totalSales / filteredSales.length) : formatCurrency(0)}</li>
                <li><strong>Productos vendidos:</strong> ${filteredSales.reduce((sum, sale) => sum + sale.items.reduce((itemSum, item) => itemSum + item.quantity, 0), 0)}</li>
            `;
            
            updateSalesCharts(filteredSales);
            updateProductsCharts(filteredSales);
            
            // Filtrar productos por tienda si el usuario no es admin
            let productsToCheck = products;
            if (currentUser.role !== 'admin') {
                productsToCheck = products.filter(p => (p.store === currentUser.store) || (p.store === 'all') || !p.store);
            }
            
            const lowStockItems = productsToCheck.filter(p => p.stock < settings.alertThreshold);
            const lowStockList = document.getElementById('low-stock-items');
            lowStockList.innerHTML = '';
            
            lowStockItems.forEach(product => {
                const li = document.createElement('li');
                li.className = 'low-stock';
                li.innerHTML = `<strong>${product.name}</strong> - ${product.stock} unidades restantes`;
                lowStockList.appendChild(li);
            });
        }

        function updateSalesCharts(filteredSales = null) {
            const salesToUse = filteredSales || sales;
            
            const salesByDay = {};
            salesToUse.forEach(sale => {
                const date = sale.date.split('T')[0];
                salesByDay[date] = (salesByDay[date] || 0) + sale.total;
            });
            
            const dates = Object.keys(salesByDay).sort();
            const amounts = dates.map(date => salesByDay[date]);
            
            const ctx = document.getElementById('salesChart').getContext('2d');
            
            if (salesChart) salesChart.destroy();
            
            salesChart = new Chart(ctx, {
                type: 'line',
                data: {
                    labels: dates,
                    datasets: [{
                        label: 'Ventas por día',
                        data: amounts,
                        backgroundColor: '#36970340',
                        borderColor: '#369703',
                        borderWidth: 2,
                        tension: 0.1,
                        fill: true
                    }]
                },
                options: {
                    responsive: true,
                    plugins: {
                        title: {
                            display: true,
                            text: 'Ventas Diarias'
                        }
                    },
                    scales: {
                        y: {
                            beginAtZero: true,
                            title: {
                                display: true,
                                text: `Monto (${settings.currency})`
                            }
                        },
                        x: {
                            title: {
                                display: true,
                                text: 'Fecha'
                            }
                        }
                    }
                }
            });
            
            const salesByCategory = {};
            salesToUse.forEach(sale => {
                sale.items.forEach(item => {
                    const category = item.category || 'Sin categoría';
                    salesByCategory[category] = (salesByCategory[category] || 0) + (item.price * item.quantity);
                });
            });
            
            const categoryCtx = document.getElementById('categoryChart').getContext('2d');
            
            if (categoryChart) categoryChart.destroy();
            
            categoryChart = new Chart(categoryCtx, {
                type: 'doughnut',
                data: {
                    labels: Object.keys(salesByCategory),
                    datasets: [{
                        data: Object.values(salesByCategory),
                        backgroundColor: [
                            '#369703',
                            '#5E5E68',
                            '#e74c3c',
                            '#3498db',
                            '#f1c40f',
                            '#9b59b6'
                        ],
                        borderWidth: 1
                    }]
                },
                options: {
                    responsive: true,
                    plugins: {
                        title: {
                            display: true,
                            text: 'Ventas por Categoría'
                        },
                        legend: {
                            position: 'right'
                        }
                    }
                }
            });
        }

        function updateProductsCharts(filteredSales = null) {
            const salesToUse = filteredSales || sales;
            
            const productSales = {};
            salesToUse.forEach(sale => {
                sale.items.forEach(item => {
                    const key = item.code || item.sku || String(item.productId || item.id || item.name || '?');
                    const resolvedName = item.name
                        || products.find(p => p.code === key)?.name
                        || products.find(p => p.id == item.productId)?.name
                        || key;
                    productSales[key] = (productSales[key] || { name: resolvedName, quantity: 0 });
                    productSales[key].quantity += (item.quantity || item.qty || 1);
                });
            });
            
            const topProducts = Object.values(productSales)
                .sort((a, b) => b.quantity - a.quantity)
                .slice(0, 5);
            
            const topProductsCtx = document.getElementById('topProductsChart').getContext('2d');
            
            if (topProductsChart) topProductsChart.destroy();
            
            topProductsChart = new Chart(topProductsCtx, {
                type: 'bar',
                data: {
                    labels: topProducts.map(p => p.name),
                    datasets: [{
                        label: 'Unidades vendidas',
                        data: topProducts.map(p => p.quantity),
                        backgroundColor: '#369703'
                    }]
                },
                options: {
                    responsive: true,
                    plugins: {
                        title: {
                            display: true,
                            text: 'Productos Más Vendidos'
                        }
                    },
                    scales: {
                        y: {
                            beginAtZero: true,
                            title: {
                                display: true,
                                text: 'Cantidad'
                            }
                        },
                        x: {
                            title: {
                                display: true,
                                text: 'Productos'
                            }
                        }
                    }
                }
            });
        }

        // Funciones de métricas para administradores
        function updateMetrics() {
            const startDate = document.getElementById('metrics-start-date').value;
            const endDate = document.getElementById('metrics-end-date').value;
            
            let filteredSales = sales;
            if (startDate) {
                filteredSales = filteredSales.filter(sale => sale.date >= startDate);
            }
            
            if (endDate) {
                filteredSales = filteredSales.filter(sale => sale.date <= endDate + 'T23:59:59');
            }
            
            const totalSales = filteredSales.reduce((sum, sale) => sum + sale.total, 0);
            const totalCosts = filteredSales.reduce((sum, sale) => sum + sale.totalCost, 0);
            const totalProfit = filteredSales.reduce((sum, sale) => sum + sale.profit, 0);
            const profitMargin = totalSales > 0 ? (totalProfit / totalSales) * 100 : 0;
            const roi = totalCosts > 0 ? (totalProfit / totalCosts) * 100 : 0;
            
            document.getElementById('metrics-total-sales').textContent = formatCurrency(totalSales);
            document.getElementById('metrics-total-costs').textContent = formatCurrency(totalCosts);
            document.getElementById('metrics-net-profit').textContent = formatCurrency(totalProfit);
            document.getElementById('metrics-profit-margin').textContent = profitMargin.toFixed(2) + '%';
            document.getElementById('metrics-roi').textContent = roi.toFixed(2) + '%';
            
            updateProfitCharts(filteredSales);
        }

        function updateProfitCharts(salesData) {
            // Gráfico de distribución de ganancias
            const profitCtx = document.getElementById('profitDistributionChart').getContext('2d');
            
            if (profitDistributionChart) profitDistributionChart.destroy();
            
            const totalSales = salesData.reduce((sum, sale) => sum + sale.total, 0);
            const totalCosts = salesData.reduce((sum, sale) => sum + sale.totalCost, 0);
            const totalProfit = salesData.reduce((sum, sale) => sum + sale.profit, 0);
            const totalExpenses = expenses.reduce((sum, expense) => sum + expense.amount, 0);
            
            profitDistributionChart = new Chart(profitCtx, {
                type: 'doughnut',
                data: {
                    labels: ['Ventas', 'Costos', 'Gastos', 'Ganancias'],
                    datasets: [{
                        data: [totalSales, totalCosts, totalExpenses, totalProfit],
                        backgroundColor: [
                            '#369703',
                            '#e74c3c',
                            '#f39c12',
                            '#3498db'
                        ],
                        borderWidth: 1
                    }]
                },
                options: {
                    responsive: true,
                    plugins: {
                        title: {
                            display: true,
                            text: 'Distribución Financiera'
                        },
                        legend: {
                            position: 'right'
                        }
                    }
                }
            });
            
            // Gráfico de tendencia de ganancias
            const profitByDay = {};
            salesData.forEach(sale => {
                const date = sale.date.split('T')[0];
                if (!profitByDay[date]) {
                    profitByDay[date] = 0;
                }
                profitByDay[date] += sale.profit;
            });
            
            const dates = Object.keys(profitByDay).sort();
            const profits = dates.map(date => profitByDay[date]);
            
            const trendCtx = document.getElementById('profitTrendChart').getContext('2d');
            
            if (profitTrendChart) profitTrendChart.destroy();
            
            profitTrendChart = new Chart(trendCtx, {
                type: 'line',
                data: {
                    labels: dates,
                    datasets: [{
                        label: 'Ganancias por día',
                        data: profits,
                        backgroundColor: '#3498db40',
                        borderColor: '#3498db',
                        borderWidth: 2,
                        tension: 0.1,
                        fill: true
                    }]
                },
                options: {
                    responsive: true,
                    plugins: {
                        title: {
                            display: true,
                            text: 'Tendencia de Ganancias Diarias'
                        }
                    },
                    scales: {
                        y: {
                            beginAtZero: true,
                            title: {
                                display: true,
                                text: `Ganancias (${settings.currency})`
                            }
                        },
                        x: {
                            title: {
                                display: true,
                                text: 'Fecha'
                            }
                        }
                    }
                }
            });
        }

        function updateAdminMetrics() {
            // Delegar toda la lógica a la función centralizada que maneja
            // tanto datos del servidor como fallback local completo (día/semana/mes)
            if (typeof window.updateDashboardMetrics === 'function') {
                window.updateDashboardMetrics();
            }
        }

        // Funciones de configuración
        let lastSettingsUpdate = 0;

        function updateSettings(key, value) {
            lastSettingsUpdate = Date.now();
            
            // Manejo específico para IVA: asegurar número válido y actualizar UI
            if (key === 'ivaPercentage') {
                const pct = parseFloat(value);
                settings.ivaPercentage = (!isNaN(pct) && pct >= 0) ? pct : 19;
                saveToLocalStorage();
                updateSettingsUI();
                updateCartTable();
                
                // Sincronizar cambios al servidor si hay conexión
                if (window.USE_API && window.saveSettings && currentUser) {
                    const store = currentUser.store || 'principal';
                    window.saveSettings(store, settings).catch(e => console.warn('Sync settings error:', e));
                }
                return;
            }

            settings[key] = value;
            saveToLocalStorage();

            // Sincronizar cambios al servidor si hay conexión
            if (window.USE_API && window.saveSettings && currentUser) {
                const store = currentUser.store || 'principal';
                window.saveSettings(store, settings).catch(e => console.warn('Sync settings error:', e));
            }

            if (key === 'storeName') {
                applyBrandName();
                updateSettingsUI();
            }
            
            if (key === 'ivaEnabled') {
                document.getElementById('iva-settings').classList.toggle('hidden', !value);
                updateCartTable();
            }
            
            if (key === 'alertsEnabled') {
                document.getElementById('alert-threshold-container').classList.toggle('hidden', !value);
            }
            
            if (key === 'imeiEnabled') {
                updateInventoryForm();
            }

            if (key === 'barModeEnabled') {
                const barBtn = document.getElementById('bar-btn');
                if (barBtn) barBtn.classList.toggle('hidden', !value);
                const panel = document.getElementById('bar-config-panel');
                if (panel) panel.classList.toggle('hidden', !value);
                if (value) {
                    if (!Array.isArray(settings.barTablesConfig) || settings.barTablesConfig.length === 0) {
                        buildBarTablesConfig();
                    }
                    renderBarTablesConfig();
                }
            }

            if (key === 'barTablesCount' || key === 'barSeatsPerTable') {
                buildBarTablesConfig();
                renderBarTablesConfig();
            }

            if (key === 'heladeriaEnabled') {
                _applyInventoryTabsUI();
                updateSettingsUI();
                updateInventoryForm();
                updateInventoryTable();
                updateProductsGrid();
                updateCategoryFilter();
            }

            if (key === 'recipesEnabled') {
                _applyInventoryTabsUI();
                updateSettingsUI();
                updateInventoryForm();
                updateInventoryTable();
                updateProductsGrid();
                updateCategoryFilter();
            }
            
            // El cambio de porcentaje de IVA se maneja arriba con sanitización
            
            if (key === 'currency' || key === 'exchangeRate') {
                // Actualizar toda la interfaz cuando cambia la moneda
                updateProductsGrid();
                updateCartTable();
                updateInventoryTable();
                updateReports();
                updateMetrics();
            }
            
            if (key === 'primaryColor') {
                applyAppearanceSettings();
            }
            
            if (key === 'darkMode') {
                applyAppearanceSettings();
            }
        
            // Persistir configuración en servidor (mejor esfuerzo)
            try {
                const store = (window.currentUser && window.currentUser.store) ? window.currentUser.store : 'principal';
                if (window.saveSettings) { 
                    // Log para depuración
                    console.log(`[Settings] Saving setting ${key} = ${value} for store ${store}`);
                    window.saveSettings(store, settings)
                        .then(res => console.log('[Settings] Save success:', res))
                        .catch(err => console.error('[Settings] Save error:', err));
                }
            } catch (e) { console.error('[Settings] Critical save error:', e); }
        }

        function toggleForceLocalMode(enabled) {
            if (enabled) {
                localStorage.setItem('pos_force_local', '1');
                window.USE_API = false;
                showSuccess('Modo local activado', 'El sistema usará solo datos locales. Los datos del servidor no se cargarán.', 4000);
            } else {
                localStorage.removeItem('pos_force_local');
                showInfo('Modo local desactivado', 'El sistema se reconectará al servidor en el próximo ciclo.', 3000);
                if (window.refreshApiStatus) window.refreshApiStatus();
            }
        }
        window.toggleForceLocalMode = toggleForceLocalMode;

        function updateSettingsUI() {
            document.getElementById('imei-toggle').checked = settings.imeiEnabled;
            document.getElementById('iva-toggle').checked = settings.ivaEnabled;
            document.getElementById('alerts-toggle').checked = settings.alertsEnabled;
            document.getElementById('price-negotiation-toggle').checked = settings.priceNegotiationEnabled;
            const recipesToggle = document.getElementById('recipes-toggle');
            if (recipesToggle) recipesToggle.checked = !!settings.recipesEnabled;
            const forceLocalToggle = document.getElementById('force-local-toggle');
            if (forceLocalToggle) forceLocalToggle.checked = localStorage.getItem('pos_force_local') === '1';
            document.getElementById('iva-percentage').value = settings.ivaPercentage;
            document.getElementById('alert-threshold').value = settings.alertThreshold;
            document.getElementById('currency-select').value = settings.currency;
            document.getElementById('exchange-rate').value = settings.exchangeRate;
            document.getElementById('dark-mode-toggle').checked = settings.darkMode;
            document.getElementById('iva-settings').classList.toggle('hidden', !settings.ivaEnabled);
            document.getElementById('alert-threshold-container').classList.toggle('hidden', !settings.alertsEnabled);
            const storeInput = document.getElementById('store-name-input');
            if (storeInput) storeInput.value = settings.storeName || '';
            
            // Mostrar/ocultar campo de tasa de cambio según la moneda
            document.getElementById('exchange-rate-container').style.display = 
                settings.currency !== 'COP' ? 'flex' : 'none';

            try { updateInventoryForm(); } catch (_) {}

            // Modo Bar
            const barToggle = document.getElementById('bar-mode-toggle');
            if (barToggle) barToggle.checked = !!settings.barModeEnabled;
            const barBtn = document.getElementById('bar-btn');
            if (barBtn) barBtn.classList.toggle('hidden', !settings.barModeEnabled);
            const barPanel = document.getElementById('bar-config-panel');
            if (barPanel) barPanel.classList.toggle('hidden', !settings.barModeEnabled);
            if (settings.barModeEnabled) {
                const tc = document.getElementById('bar-tables-count');
                if (tc) tc.value = settings.barTablesCount || 8;
                const sp = document.getElementById('bar-seats-per-table');
                if (sp) sp.value = settings.barSeatsPerTable || 4;
                renderBarTablesConfig();
            }

            // Modo Heladería
            const heladeriaToggle = document.getElementById('heladeria-toggle');
            if (heladeriaToggle) heladeriaToggle.checked = !!settings.heladeriaEnabled;
        }

        function openInvoiceThermalSettings() {
            const modal = document.getElementById('invoice-thermal-modal');
            if (!modal) return;

            const nameEl = document.getElementById('invoice-business-name');
            const nitEl = document.getElementById('invoice-nit');
            const addrEl = document.getElementById('invoice-address');
            const msgEl = document.getElementById('invoice-footer-message');

            const fallbackName = (settings && settings.storeName) ? String(settings.storeName) : '';
            if (nameEl) nameEl.value = (settings.invoiceBusinessName || fallbackName || '').trim();
            if (nitEl) nitEl.value = (settings.invoiceNit || '').trim();
            if (addrEl) addrEl.value = (settings.invoiceAddress || '').trim();
            if (msgEl) msgEl.value = (settings.invoiceFooterMessage || '').trim();

            renderInvoiceThermalPreview();

            modal.classList.add('open');
            modal.classList.remove('hidden');
            modal.style.display = 'flex';
            document.body.classList.add('no-scroll');
        }

        function closeInvoiceThermalSettings(e) {
            if (e && e.stopPropagation) {
                e.stopPropagation();
            }
            const modal = document.getElementById('invoice-thermal-modal');
            if (!modal) return;
            modal.classList.remove('open');
            modal.classList.add('hidden');
            modal.style.display = 'none';
            document.body.classList.remove('no-scroll');
        }

        function saveInvoiceThermalSettings() {
            const nameEl = document.getElementById('invoice-business-name');
            const nitEl = document.getElementById('invoice-nit');
            const addrEl = document.getElementById('invoice-address');
            const msgEl = document.getElementById('invoice-footer-message');

            const businessName = nameEl ? String(nameEl.value || '').trim() : '';
            const nit = nitEl ? String(nitEl.value || '').trim() : '';
            const address = addrEl ? String(addrEl.value || '').trim() : '';
            const footerMessage = msgEl ? String(msgEl.value || '').trim() : '';

            updateSettings('invoiceBusinessName', businessName);
            updateSettings('invoiceNit', nit);
            updateSettings('invoiceAddress', address);
            updateSettings('invoiceFooterMessage', footerMessage);

            try { showToast('success', 'Guardado', 'Información de factura actualizada'); } catch (_) {}
        }

        function renderInvoiceThermalPreview() {
            const box = document.getElementById('invoice-thermal-preview');
            if (!box) return;

            const esc = (s) => String(s || '')
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;')
                .replace(/"/g, '&quot;')
                .replace(/'/g, '&#39;');

            const nameEl = document.getElementById('invoice-business-name');
            const nitEl = document.getElementById('invoice-nit');
            const addrEl = document.getElementById('invoice-address');
            const msgEl = document.getElementById('invoice-footer-message');

            const businessName = (nameEl && nameEl.value) ? String(nameEl.value).trim() : (settings.invoiceBusinessName || settings.storeName || '');
            const nitRaw = (nitEl && nitEl.value) ? String(nitEl.value).trim() : (settings.invoiceNit || '');
            const address = (addrEl && addrEl.value) ? String(addrEl.value).trim() : (settings.invoiceAddress || '');
            const footerMessage = (msgEl && msgEl.value) ? String(msgEl.value).trim() : (settings.invoiceFooterMessage || '');

            const nitLine = nitRaw ? `NIT ${nitRaw}` : 'NIT';
            const sep = '--------------------------------';

            const ivaPct = (settings && settings.ivaEnabled) ? Number(settings.ivaPercentage || 0) : null;

            const html = `
                <div style="font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace; font-size: 12px; line-height: 1.25;">
                    <div style="text-align:center; font-weight:700;">${esc(businessName || 'NOMBRE DEL LOCAL')}</div>
                    <div style="text-align:center;">${esc(nitLine)}</div>
                    <div style="text-align:center;">${esc(address || 'CIUDAD - DIRECCIÓN')}</div>
                    <div style="margin:8px 0;">${sep}</div>
                    <div>Factura No. 000123</div>
                    <div>Fecha: 2026-02-20 14:35</div>
                    <div>Cliente: Consumidor Final</div>
                    <div>Vendedor: Usuario</div>
                    <div style="margin:8px 0;">${sep}</div>
                    <div style="display:flex; justify-content:space-between; gap:10px;">
                        <div>Producto A</div><div>1 x 10.000</div>
                    </div>
                    <div style="display:flex; justify-content:space-between; gap:10px;">
                        <div>Producto B</div><div>2 x 5.000</div>
                    </div>
                    <div style="margin:8px 0;">${sep}</div>
                    <div style="display:flex; justify-content:space-between;"><div>Subtotal</div><div>20.000</div></div>
                    <div style="display:flex; justify-content:space-between;"><div>Descuento</div><div>-0</div></div>
                    ${ivaPct !== null ? `<div style="display:flex; justify-content:space-between;"><div>IVA (${esc(ivaPct)}%)</div><div>0</div></div>` : ''}
                    <div style="display:flex; justify-content:space-between; font-weight:700;"><div>Total</div><div>20.000</div></div>
                    <div>Método: Efectivo</div>
                    <div style="margin:8px 0;">${sep}</div>
                    <div style="text-align:center;">${esc(footerMessage || 'Gracias por su compra')}</div>
                </div>
            `;

            box.innerHTML = html;
        }

        function getMonthlyCertificateConfig() {
            const src = (settings && settings.monthlyCertificate && typeof settings.monthlyCertificate === 'object') ? settings.monthlyCertificate : {};
            return {
                imageDataUrl: String(src.imageDataUrl || ''),
                title: String(src.title || 'Certificado Mensual'),
                bodyTemplate: String(src.bodyTemplate || 'Se certifica que {{store}} realizó ventas en el periodo {{period}}.'),
                footer: String(src.footer || ''),
                titleX: Number(src.titleX !== undefined ? src.titleX : 20),
                titleY: Number(src.titleY !== undefined ? src.titleY : 30),
                titleFontSize: Number(src.titleFontSize !== undefined ? src.titleFontSize : 20),
                summaryX: Number(src.summaryX !== undefined ? src.summaryX : 20),
                summaryY: Number(src.summaryY !== undefined ? src.summaryY : 45),
                summaryFontSize: Number(src.summaryFontSize !== undefined ? src.summaryFontSize : 12),
                dateX: Number(src.dateX !== undefined ? src.dateX : 150),
                dateY: Number(src.dateY !== undefined ? src.dateY : 30),
                dateFontSize: Number(src.dateFontSize !== undefined ? src.dateFontSize : 10),
                signImageDataUrl: String(src.signImageDataUrl || ''),
                signX: Number(src.signX !== undefined ? src.signX : 120),
                signY: Number(src.signY !== undefined ? src.signY : 255),
                signWidth: Number(src.signWidth !== undefined ? src.signWidth : 70),
                signHeight: Number(src.signHeight !== undefined ? src.signHeight : 20),
                summaryWidth: Number(src.summaryWidth !== undefined ? src.summaryWidth : 170),
                summaryHeight: Number(src.summaryHeight !== undefined ? src.summaryHeight : 18),
                bodyX: Number(src.bodyX !== undefined ? src.bodyX : 20),
                bodyY: Number(src.bodyY !== undefined ? src.bodyY : 70),
                bodyFontSize: Number(src.bodyFontSize !== undefined ? src.bodyFontSize : 11),
                maxWidth: Number(src.maxWidth !== undefined ? src.maxWidth : 170)
            };
        }

        function applyTemplateVars(tpl, vars) {
            return String(tpl || '').replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, k) => (vars && vars[k] !== undefined) ? String(vars[k]) : '');
        }

        function ensureCertificateHasSalesTotal(tpl) {
            const s = String(tpl || '');
            if (/\{\{\s*salesTotal\s*\}\}/.test(s)) return s;
            const trimmed = s.replace(/\s+$/g, '');
            const joiner = trimmed ? '\n' : '';
            return trimmed + joiner + 'Ventas totales: {{salesTotal}}';
        }

        function openMonthlyCertificateSettings() {
            const modal = document.getElementById('monthly-certificate-modal');
            if (!modal) {
                try { showToast('error', 'Error', 'No se encontró el modal de certificado'); } catch (_) {}
                return;
            }
            const cfg = getMonthlyCertificateConfig();
            const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
            setVal('mc-image-data', cfg.imageDataUrl || '');
            setVal('mc-title', cfg.title || '');
            setVal('mc-body', cfg.bodyTemplate || '');
            setVal('mc-footer', cfg.footer || '');
            setVal('mc-title-x', cfg.titleX);
            setVal('mc-title-y', cfg.titleY);
            setVal('mc-title-fs', cfg.titleFontSize);
            setVal('mc-summary-x', cfg.summaryX);
            setVal('mc-summary-y', cfg.summaryY);
            setVal('mc-summary-fs', cfg.summaryFontSize);
            setVal('mc-date-x', cfg.dateX);
            setVal('mc-date-y', cfg.dateY);
            setVal('mc-date-fs', cfg.dateFontSize);
            setVal('mc-sign-image-data', cfg.signImageDataUrl || '');
            setVal('mc-sign-x', cfg.signX);
            setVal('mc-sign-y', cfg.signY);
            setVal('mc-sign-w', cfg.signWidth);
            setVal('mc-sign-h', cfg.signHeight);
            setVal('mc-body-x', cfg.bodyX);
            setVal('mc-body-y', cfg.bodyY);
            setVal('mc-body-fs', cfg.bodyFontSize);
            setVal('mc-maxw', cfg.maxWidth);

            modal.classList.add('open');
            modal.classList.remove('hidden');
            modal.style.display = 'flex';
            document.body.classList.add('no-scroll');
            setTimeout(() => { try { renderMonthlyCertificatePreviewFromModal(); } catch (_) {} }, 0);
        }

        function closeMonthlyCertificateSettings(e) {
            if (e && e.stopPropagation) e.stopPropagation();
            const modal = document.getElementById('monthly-certificate-modal');
            if (!modal) return;
            modal.classList.remove('open');
            modal.classList.add('hidden');
            modal.style.display = 'none';
            document.body.classList.remove('no-scroll');
        }

        function readMonthlyCertificateDraftFromModal() {
            const get = (id) => document.getElementById(id);
            const base = getMonthlyCertificateConfig();
            const imageDataUrl = String((get('mc-image-data') && get('mc-image-data').value) || '');
            const signImageDataUrl = String((get('mc-sign-image-data') && get('mc-sign-image-data').value) || '');
            return {
                imageDataUrl,
                signImageDataUrl,
                title: String((get('mc-title') && get('mc-title').value) || ''),
                bodyTemplate: String((get('mc-body') && get('mc-body').value) || ''),
                footer: String((get('mc-footer') && get('mc-footer').value) || ''),
                titleX: Number((get('mc-title-x') && get('mc-title-x').value) || 0),
                titleY: Number((get('mc-title-y') && get('mc-title-y').value) || 0),
                titleFontSize: Number((get('mc-title-fs') && get('mc-title-fs').value) || 0),
                summaryX: Number((get('mc-summary-x') && get('mc-summary-x').value) || 0),
                summaryY: Number((get('mc-summary-y') && get('mc-summary-y').value) || 0),
                summaryFontSize: Number((get('mc-summary-fs') && get('mc-summary-fs').value) || 0),
                dateX: Number((get('mc-date-x') && get('mc-date-x').value) || 0),
                dateY: Number((get('mc-date-y') && get('mc-date-y').value) || 0),
                dateFontSize: Number((get('mc-date-fs') && get('mc-date-fs').value) || 0),
                signX: Number((get('mc-sign-x') && get('mc-sign-x').value) || 0),
                signY: Number((get('mc-sign-y') && get('mc-sign-y').value) || 0),
                signWidth: Number((get('mc-sign-w') && get('mc-sign-w').value) || 0),
                signHeight: Number((get('mc-sign-h') && get('mc-sign-h').value) || 0),
                summaryWidth: Number(base.summaryWidth || 170),
                summaryHeight: Number(base.summaryHeight || 18),
                bodyX: Number((get('mc-body-x') && get('mc-body-x').value) || 0),
                bodyY: Number((get('mc-body-y') && get('mc-body-y').value) || 0),
                bodyFontSize: Number((get('mc-body-fs') && get('mc-body-fs').value) || 0),
                maxWidth: Number((get('mc-maxw') && get('mc-maxw').value) || 0)
            };
        }

        function handleMonthlyCertificateFileChange(e) {
            try {
                const file = e && e.target && e.target.files && e.target.files[0];
                if (!file) return;
                fileToOptimizedImageDataUrl(file, { maxSide: 1400, mime: 'image/jpeg', quality: 0.72, fill: '#ffffff', targetBytes: 450 * 1024 })
                    .then((dataUrl) => {
                        const hidden = document.getElementById('mc-image-data');
                        if (hidden) hidden.value = String(dataUrl || '');
                        renderMonthlyCertificatePreviewFromModal();
                    })
                    .catch(() => {
                        try { showToast('error', 'Imagen', 'No se pudo procesar la imagen'); } catch (_) {}
                    });
            } catch (_) {}
        }

        function handleMonthlyCertificateSignatureFileChange(e) {
            try {
                const file = e && e.target && e.target.files && e.target.files[0];
                if (!file) return;
                fileToOptimizedImageDataUrl(file, { maxSide: 600, mime: 'image/png' })
                    .then((dataUrl) => {
                        const hidden = document.getElementById('mc-sign-image-data');
                        if (hidden) hidden.value = String(dataUrl || '');
                        renderMonthlyCertificatePreviewFromModal();
                    })
                    .catch(() => {
                        try { showToast('error', 'Firma', 'No se pudo procesar la firma'); } catch (_) {}
                    });
            } catch (_) {}
        }

        function fileToOptimizedImageDataUrl(file, opts) {
            const maxSide = Number(opts && opts.maxSide) || 1600;
            const mime = String((opts && opts.mime) || 'image/jpeg');
            const quality0 = (opts && typeof opts.quality === 'number') ? opts.quality : 0.82;
            const fill = (opts && opts.fill) ? String(opts.fill) : null;
            const targetBytes = Number(opts && opts.targetBytes) || 0;
            return new Promise((resolve, reject) => {
                try {
                    const url = URL.createObjectURL(file);
                    const img = new Image();
                    img.onload = () => {
                        try {
                            const w0 = img.naturalWidth || img.width || 1;
                            const h0 = img.naturalHeight || img.height || 1;
                            const max0 = Math.max(w0, h0);
                            const scale = max0 > maxSide ? (maxSide / max0) : 1;
                            const w = Math.max(1, Math.round(w0 * scale));
                            const h = Math.max(1, Math.round(h0 * scale));
                            const canvas = document.createElement('canvas');
                            canvas.width = w;
                            canvas.height = h;
                            const ctx = canvas.getContext('2d');
                            if (!ctx) throw new Error('no_ctx');
                            if (fill) {
                                ctx.fillStyle = fill;
                                ctx.fillRect(0, 0, w, h);
                            }
                            ctx.drawImage(img, 0, 0, w, h);
                            URL.revokeObjectURL(url);

                            let out = '';
                            if (mime === 'image/jpeg' || mime === 'image/jpg') {
                                let q = Math.max(0.4, Math.min(0.95, quality0));
                                out = canvas.toDataURL('image/jpeg', q);
                                if (targetBytes > 0) {
                                    for (let i = 0; i < 6; i++) {
                                        const approxBytes = Math.floor((out.length * 3) / 4);
                                        if (approxBytes <= targetBytes) break;
                                        q = Math.max(0.4, q - 0.08);
                                        out = canvas.toDataURL('image/jpeg', q);
                                    }
                                }
                            } else {
                                out = canvas.toDataURL(mime);
                            }
                            resolve(out);
                        } catch (e) {
                            try { URL.revokeObjectURL(url); } catch (_) {}
                            reject(e);
                        }
                    };
                    img.onerror = () => {
                        try { URL.revokeObjectURL(url); } catch (_) {}
                        reject(new Error('load_failed'));
                    };
                    img.src = url;
                } catch (e) {
                    reject(e);
                }
            });
        }

        function renderMonthlyCertificatePreviewFromModal() {
            const box = document.getElementById('mc-preview');
            if (!box) return;
            const cfg = readMonthlyCertificateDraftFromModal();
            const w = box.clientWidth || 360;
            const mmToPx = w / 210;
            const h = Math.round(297 * mmToPx);
            box.style.position = 'relative';
            box.style.height = h + 'px';
            box.style.backgroundImage = cfg.imageDataUrl ? `url(${cfg.imageDataUrl})` : 'linear-gradient(180deg,#fff,#f7f7f7)';
            box.style.backgroundSize = 'cover';
            box.style.backgroundPosition = 'center';
            box.style.fontFamily = 'Helvetica, Arial, sans-serif';
            box.innerHTML = '';

            const sampleVars = {
                store: (settings && settings.storeName) ? settings.storeName : ((window.currentUser && window.currentUser.store) || 'principal'),
                month: 'Febrero 2026',
                period: '2026-02-01 a 2026-02-29',
                salesTotal: '$ 120.000',
                costTotal: '$ 70.000',
                profit: '$ 50.000',
                expensesTotal: '$ 10.000',
                net: '$ 40.000',
                salesCount: '15',
                avgTicket: '$ 8.000'
            };

            const sampleStart = new Date('2025-09-01T00:00:00');
            const sampleEnd = new Date('2025-09-30T00:00:00');
            const sampleMonthOnly = new Intl.DateTimeFormat('es-CO', { month: 'long' }).format(sampleStart);
            const sampleYear = sampleStart.getFullYear();
            const summaryText = `Detalle del ${sampleStart.getDate()} al ${sampleEnd.getDate()} de ${sampleMonthOnly} ${formatCurrency(3546000)} ${sampleYear}`;
            const dateText = `Fecha: ${new Intl.DateTimeFormat('es-CO', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())}`;

            const renderTemplateRich = (container, template, vars) => {
                container.innerHTML = '';
                const raw = String(template || '');
                const parts = raw.split(/(\{\{\s*[a-zA-Z0-9_]+\s*\}\})/g);
                parts.forEach(part => {
                    if (!part) return;
                    const m = part.match(/^\{\{\s*([a-zA-Z0-9_]+)\s*\}\}$/);
                    if (m) {
                        const key = m[1];
                        const span = document.createElement('span');
                        span.setAttribute('contenteditable', 'false');
                        span.dataset.var = key;
                        span.textContent = (vars && vars[key] !== undefined) ? String(vars[key]) : '';
                        span.title = `{{${key}}}`;
                        span.style.textDecoration = 'underline dotted';
                        span.style.textUnderlineOffset = '2px';
                        span.style.cursor = 'default';
                        container.appendChild(span);
                    } else {
                        container.appendChild(document.createTextNode(part));
                    }
                });
            };

            const buildTemplateFromRich = (container) => {
                let out = '';
                container.childNodes.forEach(node => {
                    if (node.nodeType === Node.TEXT_NODE) {
                        out += node.textContent || '';
                        return;
                    }
                    if (node.nodeType === Node.ELEMENT_NODE) {
                        const el = node;
                        if (el && el.dataset && el.dataset.var) {
                            out += `{{${el.dataset.var}}}`;
                            return;
                        }
                        out += (el.innerText !== undefined ? el.innerText : (el.textContent || ''));
                    }
                });
                return out;
            };

            const mkSummary = () => {
                const el = document.createElement('div');
                el.style.position = 'absolute';
                el.style.left = (Number(cfg.summaryX || 0) * mmToPx) + 'px';
                el.style.top = (Number(cfg.summaryY || 0) * mmToPx) + 'px';
                el.style.width = (Number(cfg.summaryWidth || 170) * mmToPx) + 'px';
                el.style.height = (Number(cfg.summaryHeight || 18) * mmToPx) + 'px';
                el.style.padding = '6px 8px';
                el.style.boxSizing = 'border-box';
                el.style.border = '1px solid rgba(0,0,0,0.45)';
                el.style.borderRadius = '8px';
                el.style.background = 'rgba(255,255,255,0.45)';
                el.style.color = '#111';
                el.style.fontSize = Math.max(10, Math.round((Number(cfg.summaryFontSize || 12)) * mmToPx * 0.9)) + 'px';
                el.style.fontWeight = '700';
                el.style.fontFamily = 'Helvetica, Arial, sans-serif';
                el.style.whiteSpace = 'nowrap';
                el.style.overflow = 'hidden';
                el.style.textOverflow = 'ellipsis';
                el.style.cursor = 'move';
                el.textContent = summaryText;

                const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
                let startClientX = 0;
                let startClientY = 0;
                let startLeft = 0;
                let startTop = 0;
                let dragging = false;

                el.addEventListener('pointerdown', (ev) => {
                    if (ev.button !== undefined && ev.button !== 0) return;
                    dragging = true;
                    startClientX = ev.clientX;
                    startClientY = ev.clientY;
                    startLeft = parseFloat(el.style.left) || 0;
                    startTop = parseFloat(el.style.top) || 0;
                    try { el.setPointerCapture(ev.pointerId); } catch (_) {}
                });

                el.addEventListener('pointermove', (ev) => {
                    if (!dragging) return;
                    const dx = ev.clientX - startClientX;
                    const dy = ev.clientY - startClientY;
                    const newLeft = clamp(startLeft + dx, 0, Math.max(0, (w - 20)));
                    const newTop = clamp(startTop + dy, 0, Math.max(0, (h - 20)));
                    el.style.left = newLeft + 'px';
                    el.style.top = newTop + 'px';
                });

                el.addEventListener('pointerup', (ev) => {
                    if (!dragging) return;
                    dragging = false;
                    try { el.releasePointerCapture(ev.pointerId); } catch (_) {}
                    const leftPx = parseFloat(el.style.left) || 0;
                    const topPx = parseFloat(el.style.top) || 0;
                    const xMmNew = Math.round((leftPx / mmToPx) * 100) / 100;
                    const yMmNew = Math.round((topPx / mmToPx) * 100) / 100;
                    const setVal = (id, v) => { const inp = document.getElementById(id); if (inp) inp.value = String(v); };
                    setVal('mc-summary-x', xMmNew);
                    setVal('mc-summary-y', yMmNew);
                    renderMonthlyCertificatePreviewFromModal();
                });

                return el;
            };

            const mkDate = () => {
                const el = document.createElement('div');
                el.style.position = 'absolute';
                el.style.left = (Number(cfg.dateX || 0) * mmToPx) + 'px';
                el.style.top = (Number(cfg.dateY || 0) * mmToPx) + 'px';
                el.style.padding = '2px 3px';
                el.style.boxSizing = 'border-box';
                el.style.borderRadius = '6px';
                el.style.outline = '1px dashed rgba(0,0,0,0.18)';
                el.style.background = 'rgba(255,255,255,0.0)';
                el.style.color = '#111';
                el.style.fontSize = Math.max(10, Math.round((Number(cfg.dateFontSize || 10)) * mmToPx * 0.9)) + 'px';
                el.style.fontWeight = '600';
                el.style.fontFamily = 'Helvetica, Arial, sans-serif';
                el.style.whiteSpace = 'nowrap';
                el.style.cursor = 'move';
                el.textContent = dateText;

                const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
                let startClientX = 0;
                let startClientY = 0;
                let startLeft = 0;
                let startTop = 0;
                let dragging = false;

                el.addEventListener('pointerdown', (ev) => {
                    if (ev.button !== undefined && ev.button !== 0) return;
                    dragging = true;
                    startClientX = ev.clientX;
                    startClientY = ev.clientY;
                    startLeft = parseFloat(el.style.left) || 0;
                    startTop = parseFloat(el.style.top) || 0;
                    try { el.setPointerCapture(ev.pointerId); } catch (_) {}
                });

                el.addEventListener('pointermove', (ev) => {
                    if (!dragging) return;
                    const dx = ev.clientX - startClientX;
                    const dy = ev.clientY - startClientY;
                    const newLeft = clamp(startLeft + dx, 0, Math.max(0, (w - 20)));
                    const newTop = clamp(startTop + dy, 0, Math.max(0, (h - 20)));
                    el.style.left = newLeft + 'px';
                    el.style.top = newTop + 'px';
                });

                el.addEventListener('pointerup', (ev) => {
                    if (!dragging) return;
                    dragging = false;
                    try { el.releasePointerCapture(ev.pointerId); } catch (_) {}
                    const leftPx = parseFloat(el.style.left) || 0;
                    const topPx = parseFloat(el.style.top) || 0;
                    const xMmNew = Math.round((leftPx / mmToPx) * 100) / 100;
                    const yMmNew = Math.round((topPx / mmToPx) * 100) / 100;
                    const setVal = (id, v) => { const inp = document.getElementById(id); if (inp) inp.value = String(v); };
                    setVal('mc-date-x', xMmNew);
                    setVal('mc-date-y', yMmNew);
                    renderMonthlyCertificatePreviewFromModal();
                });

                return el;
            };

            const mkEditable = (kind, template, xMm, yMm, fontMm, weight, draggable) => {
                const el = document.createElement('div');
                el.style.position = 'absolute';
                el.style.left = (Number(xMm || 0) * mmToPx) + 'px';
                el.style.top = (Number(yMm || 0) * mmToPx) + 'px';
                el.style.fontSize = Math.max(10, Math.round((Number(fontMm || 10)) * mmToPx * 0.9)) + 'px';
                el.style.fontWeight = weight || '600';
                el.style.whiteSpace = 'pre-wrap';
                el.style.color = '#111';
                el.style.fontFamily = 'Helvetica, Arial, sans-serif';
                el.style.maxWidth = (cfg.maxWidth * mmToPx) + 'px';
                el.style.padding = '2px 3px';
                el.style.borderRadius = '6px';
                el.style.outline = '1px dashed rgba(0,0,0,0.18)';
                el.style.background = 'rgba(255,255,255,0.0)';
                el.style.cursor = draggable ? 'move' : 'text';
                el.tabIndex = 0;
                el.dataset.kind = kind;

                renderTemplateRich(el, String(template || ''), sampleVars);

                el.addEventListener('mouseenter', () => {
                    if (el.dataset.editing === '1') return;
                    el.style.outline = '1px dashed rgba(0,0,0,0.30)';
                    el.style.background = 'rgba(255,255,255,0.18)';
                });
                el.addEventListener('mouseleave', () => {
                    if (el.dataset.editing === '1') return;
                    el.style.outline = '1px dashed rgba(0,0,0,0.18)';
                    el.style.background = 'rgba(255,255,255,0.0)';
                });

                el.addEventListener('dblclick', (ev) => {
                    ev.stopPropagation();
                    el.dataset.editing = '1';
                    el.setAttribute('contenteditable', 'true');
                    el.style.outline = '2px solid rgba(32,99,155,0.55)';
                    el.style.background = 'rgba(255,255,255,0.35)';
                    el.style.cursor = 'text';
                    try { el.focus(); } catch (_) {}
                });

                el.addEventListener('blur', () => {
                    if (el.dataset.editing !== '1') return;
                    el.dataset.editing = '0';
                    el.setAttribute('contenteditable', 'false');
                    const built = buildTemplateFromRich(el);
                    const setVal = (id, v) => { const inp = document.getElementById(id); if (inp) inp.value = v; };
                    if (kind === 'title') setVal('mc-title', built);
                    if (kind === 'body') setVal('mc-body', built);
                    if (kind === 'footer') setVal('mc-footer', built);
                    renderMonthlyCertificatePreviewFromModal();
                });

                if (draggable) {
                    const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
                    let startClientX = 0;
                    let startClientY = 0;
                    let startLeft = 0;
                    let startTop = 0;
                    let dragging = false;

                    el.addEventListener('pointerdown', (ev) => {
                        if (el.dataset.editing === '1') return;
                        if (ev.button !== undefined && ev.button !== 0) return;
                        dragging = true;
                        startClientX = ev.clientX;
                        startClientY = ev.clientY;
                        startLeft = parseFloat(el.style.left) || 0;
                        startTop = parseFloat(el.style.top) || 0;
                        try { el.setPointerCapture(ev.pointerId); } catch (_) {}
                    });

                    el.addEventListener('pointermove', (ev) => {
                        if (!dragging) return;
                        const dx = ev.clientX - startClientX;
                        const dy = ev.clientY - startClientY;
                        const newLeft = clamp(startLeft + dx, 0, Math.max(0, (w - 20)));
                        const newTop = clamp(startTop + dy, 0, Math.max(0, (h - 20)));
                        el.style.left = newLeft + 'px';
                        el.style.top = newTop + 'px';
                    });

                    el.addEventListener('pointerup', (ev) => {
                        if (!dragging) return;
                        dragging = false;
                        try { el.releasePointerCapture(ev.pointerId); } catch (_) {}
                        const leftPx = parseFloat(el.style.left) || 0;
                        const topPx = parseFloat(el.style.top) || 0;
                        const xMmNew = Math.round((leftPx / mmToPx) * 100) / 100;
                        const yMmNew = Math.round((topPx / mmToPx) * 100) / 100;
                        const setVal = (id, v) => { const inp = document.getElementById(id); if (inp) inp.value = String(v); };
                        if (kind === 'title') {
                            setVal('mc-title-x', xMmNew);
                            setVal('mc-title-y', yMmNew);
                        } else if (kind === 'body') {
                            setVal('mc-body-x', xMmNew);
                            setVal('mc-body-y', yMmNew);
                        }
                        renderMonthlyCertificatePreviewFromModal();
                    });
                }

                return el;
            };

            const mkSignatureImage = () => {
                const wrap = document.createElement('div');
                wrap.style.position = 'absolute';
                wrap.style.left = (Number(cfg.signX || 0) * mmToPx) + 'px';
                wrap.style.top = (Number(cfg.signY || 0) * mmToPx) + 'px';
                wrap.style.width = (Number(cfg.signWidth || 70) * mmToPx) + 'px';
                wrap.style.height = (Number(cfg.signHeight || 20) * mmToPx) + 'px';
                wrap.style.cursor = 'move';
                wrap.style.userSelect = 'none';

                const line = document.createElement('div');
                line.style.position = 'absolute';
                line.style.left = '0';
                line.style.right = '0';
                line.style.bottom = '0';
                line.style.borderTop = '2px solid rgba(0,0,0,0.85)';

                if (cfg.signImageDataUrl) {
                    const img = document.createElement('img');
                    img.src = String(cfg.signImageDataUrl);
                    img.style.position = 'absolute';
                    img.style.left = '50%';
                    img.style.bottom = '4px';
                    img.style.transform = 'translateX(-50%)';
                    img.style.maxWidth = '100%';
                    img.style.maxHeight = '100%';
                    img.style.objectFit = 'contain';
                    img.style.pointerEvents = 'none';
                    wrap.appendChild(img);
                } else {
                    const hint = document.createElement('div');
                    hint.textContent = 'Sube una firma (PNG)';
                    hint.style.position = 'absolute';
                    hint.style.left = '0';
                    hint.style.right = '0';
                    hint.style.top = '0';
                    hint.style.bottom = '8px';
                    hint.style.display = 'flex';
                    hint.style.alignItems = 'center';
                    hint.style.justifyContent = 'center';
                    hint.style.fontSize = '12px';
                    hint.style.color = 'rgba(0,0,0,0.55)';
                    hint.style.outline = '1px dashed rgba(0,0,0,0.18)';
                    hint.style.borderRadius = '6px';
                    wrap.appendChild(hint);
                }

                wrap.appendChild(line);

                const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
                let startClientX = 0;
                let startClientY = 0;
                let startLeft = 0;
                let startTop = 0;
                let dragging = false;

                wrap.addEventListener('pointerdown', (ev) => {
                    if (ev.button !== undefined && ev.button !== 0) return;
                    dragging = true;
                    startClientX = ev.clientX;
                    startClientY = ev.clientY;
                    startLeft = parseFloat(wrap.style.left) || 0;
                    startTop = parseFloat(wrap.style.top) || 0;
                    try { wrap.setPointerCapture(ev.pointerId); } catch (_) {}
                });

                wrap.addEventListener('pointermove', (ev) => {
                    if (!dragging) return;
                    const dx = ev.clientX - startClientX;
                    const dy = ev.clientY - startClientY;
                    const newLeft = clamp(startLeft + dx, 0, Math.max(0, (w - 20)));
                    const newTop = clamp(startTop + dy, 0, Math.max(0, (h - 20)));
                    wrap.style.left = newLeft + 'px';
                    wrap.style.top = newTop + 'px';
                });

                wrap.addEventListener('pointerup', (ev) => {
                    if (!dragging) return;
                    dragging = false;
                    try { wrap.releasePointerCapture(ev.pointerId); } catch (_) {}
                    const leftPx = parseFloat(wrap.style.left) || 0;
                    const topPx = parseFloat(wrap.style.top) || 0;
                    const xMmNew = Math.round((leftPx / mmToPx) * 100) / 100;
                    const yMmNew = Math.round((topPx / mmToPx) * 100) / 100;
                    const setVal = (id, v) => { const inp = document.getElementById(id); if (inp) inp.value = String(v); };
                    setVal('mc-sign-x', xMmNew);
                    setVal('mc-sign-y', yMmNew);
                    renderMonthlyCertificatePreviewFromModal();
                });

                return wrap;
            };

            box.appendChild(mkSummary());
            box.appendChild(mkDate());
            box.appendChild(mkSignatureImage());
            box.appendChild(mkEditable('title', cfg.title, cfg.titleX, cfg.titleY, cfg.titleFontSize, '700', true));
            box.appendChild(mkEditable('body', cfg.bodyTemplate, cfg.bodyX, cfg.bodyY, cfg.bodyFontSize, '500', true));
            if (cfg.footer) {
                box.appendChild(mkEditable('footer', cfg.footer, cfg.bodyX, 280, 10, '500', false));
            }
        }

        function saveMonthlyCertificateSettingsFromModal() {
            const cfg = readMonthlyCertificateDraftFromModal();
            settings.monthlyCertificate = cfg;
            saveToLocalStorage();
            try {
                const store = 'principal';
                const patch = { monthlyCertificate: cfg };
                const p = (window.USE_API && window.saveSettings && currentUser) ? window.saveSettings(store, patch) : Promise.resolve(null);
                p.then(() => { try { showToast('success', 'Guardado', 'Certificado mensual actualizado'); } catch (_) {} })
                 .catch(() => { try { showToast('error', 'Error', 'No se pudo guardar el certificado en el servidor'); } catch (_) {} });
            } catch (_) {
                try { showToast('success', 'Guardado', 'Certificado mensual actualizado'); } catch (_) {}
            }
        }

        async function exportMonthlyCertificate() {
            const range = parseRangeFromInputs();
            if (!range) return;
            const cfg = getMonthlyCertificateConfig();
            const { startDate, endDate } = range;
            try {
                const salesList = await fetchSalesByRange(startDate, endDate);
                const expensesList = await fetchExpensesByRange(startDate, endDate);
                const salesTotalNum = salesList.reduce((s, x) => s + (Number(x.total) || 0), 0);
                let costTotalNum = 0;
                salesList.forEach(sale => {
                    const itemsArr = Array.isArray(sale.items) ? sale.items : Object.values(sale.items || {});
                    itemsArr.forEach(it => {
                        const q = Number(it.qty !== undefined ? it.qty : it.quantity) || 0;
                        costTotalNum += (Number(it.cost) || 0) * q;
                    });
                });
                const profitNum = salesTotalNum - costTotalNum;
                const expensesTotalNum = expensesList.reduce((s, x) => s + (Number(x.amount) || 0), 0);
                const netNum = profitNum - expensesTotalNum;
                const salesCountNum = salesList.length;
                const avgTicketNum = salesCountNum > 0 ? (salesTotalNum / salesCountNum) : 0;

                const storeLabel = (settings && settings.storeName) ? settings.storeName : ((window.currentUser && window.currentUser.store) || 'principal');
                const monthLabel = new Intl.DateTimeFormat('es-CO', { month: 'long', year: 'numeric' }).format(startDate);
                const startISO = startDate.toISOString().slice(0, 10);
                const endISO = endDate.toISOString().slice(0, 10);

                const vars = {
                    store: storeLabel,
                    month: monthLabel,
                    period: `${startISO} a ${endISO}`,
                    salesTotal: formatCurrency(salesTotalNum),
                    costTotal: formatCurrency(costTotalNum),
                    profit: formatCurrency(profitNum),
                    expensesTotal: formatCurrency(expensesTotalNum),
                    net: formatCurrency(netNum),
                    salesCount: String(salesCountNum),
                    avgTicket: formatCurrency(avgTicketNum)
                };

                const { jsPDF } = window.jspdf || {};
                const Doc = (jsPDF ? jsPDF : (window.jspdf && window.jspdf.jsPDF ? window.jspdf.jsPDF : jsPDF));
                const doc = new Doc('p', 'mm', 'a4');
                const html2canvasFn = window.html2canvas;
                if (!html2canvasFn) throw new Error('Falta html2canvas para exportar el certificado');

                const exportWidthPx = 210 * 8;
                const exportMmToPx = exportWidthPx / 210;
                const exportHeightPx = Math.round(297 * exportMmToPx);

                const monthOnly = new Intl.DateTimeFormat('es-CO', { month: 'long' }).format(startDate);
                const yearOnly = startDate.getFullYear();
                const summaryText = `Detalle del ${startDate.getDate()} al ${endDate.getDate()} de ${monthOnly} ${formatCurrency(salesTotalNum)} ${yearOnly}`;
                const dateText = `Fecha: ${new Intl.DateTimeFormat('es-CO', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())}`;

                const stage = document.createElement('div');
                stage.style.position = 'fixed';
                stage.style.left = '-10000px';
                stage.style.top = '0';
                stage.style.width = exportWidthPx + 'px';
                stage.style.height = exportHeightPx + 'px';
                stage.style.backgroundColor = '#ffffff';
                stage.style.backgroundImage = cfg.imageDataUrl ? `url(${cfg.imageDataUrl})` : 'linear-gradient(180deg,#fff,#f7f7f7)';
                stage.style.backgroundSize = 'cover';
                stage.style.backgroundPosition = 'center';
                stage.style.fontFamily = 'Helvetica, Arial, sans-serif';
                stage.style.color = '#111';
                stage.style.boxSizing = 'border-box';
                stage.style.overflow = 'hidden';

                const elSummary = document.createElement('div');
                elSummary.style.position = 'absolute';
                elSummary.style.left = (Number(cfg.summaryX || 0) * exportMmToPx) + 'px';
                elSummary.style.top = (Number(cfg.summaryY || 0) * exportMmToPx) + 'px';
                elSummary.style.width = (Number(cfg.summaryWidth || 170) * exportMmToPx) + 'px';
                elSummary.style.height = (Number(cfg.summaryHeight || 18) * exportMmToPx) + 'px';
                elSummary.style.padding = '6px 8px';
                elSummary.style.boxSizing = 'border-box';
                elSummary.style.border = '1px solid rgba(0,0,0,0.45)';
                elSummary.style.borderRadius = '8px';
                elSummary.style.background = 'rgba(255,255,255,0.45)';
                elSummary.style.fontSize = Math.max(10, Math.round((Number(cfg.summaryFontSize || 12)) * exportMmToPx * 0.9)) + 'px';
                elSummary.style.fontWeight = '700';
                elSummary.style.whiteSpace = 'nowrap';
                elSummary.style.overflow = 'hidden';
                elSummary.style.textOverflow = 'ellipsis';
                elSummary.textContent = summaryText;
                stage.appendChild(elSummary);

                const elDate = document.createElement('div');
                elDate.style.position = 'absolute';
                elDate.style.left = (Number(cfg.dateX || 0) * exportMmToPx) + 'px';
                elDate.style.top = (Number(cfg.dateY || 0) * exportMmToPx) + 'px';
                elDate.style.padding = '2px 3px';
                elDate.style.boxSizing = 'border-box';
                elDate.style.fontSize = Math.max(10, Math.round((Number(cfg.dateFontSize || 10)) * exportMmToPx * 0.9)) + 'px';
                elDate.style.fontWeight = '600';
                elDate.style.whiteSpace = 'nowrap';
                elDate.textContent = dateText;
                stage.appendChild(elDate);

                const elSignWrap = document.createElement('div');
                elSignWrap.style.position = 'absolute';
                elSignWrap.style.left = (Number(cfg.signX || 0) * exportMmToPx) + 'px';
                elSignWrap.style.top = (Number(cfg.signY || 0) * exportMmToPx) + 'px';
                elSignWrap.style.width = (Number(cfg.signWidth || 70) * exportMmToPx) + 'px';
                elSignWrap.style.height = (Number(cfg.signHeight || 20) * exportMmToPx) + 'px';

                const elSignLine = document.createElement('div');
                elSignLine.style.position = 'absolute';
                elSignLine.style.left = '0';
                elSignLine.style.right = '0';
                elSignLine.style.bottom = '0';
                elSignLine.style.borderTop = '2px solid rgba(0,0,0,0.85)';
                elSignWrap.appendChild(elSignLine);

                if (cfg.signImageDataUrl) {
                    const elSignImg = document.createElement('img');
                    elSignImg.src = String(cfg.signImageDataUrl);
                    elSignImg.style.position = 'absolute';
                    elSignImg.style.left = '50%';
                    elSignImg.style.bottom = '4px';
                    elSignImg.style.transform = 'translateX(-50%)';
                    elSignImg.style.maxWidth = '100%';
                    elSignImg.style.maxHeight = '100%';
                    elSignImg.style.objectFit = 'contain';
                    elSignWrap.appendChild(elSignImg);
                }

                stage.appendChild(elSignWrap);

                const elTitle = document.createElement('div');
                elTitle.style.position = 'absolute';
                elTitle.style.left = (Number(cfg.titleX || 0) * exportMmToPx) + 'px';
                elTitle.style.top = (Number(cfg.titleY || 0) * exportMmToPx) + 'px';
                elTitle.style.padding = '2px 3px';
                elTitle.style.boxSizing = 'border-box';
                elTitle.style.fontSize = Math.max(10, Math.round((Number(cfg.titleFontSize || 20)) * exportMmToPx * 0.9)) + 'px';
                elTitle.style.fontWeight = '700';
                elTitle.style.whiteSpace = 'pre-wrap';
                elTitle.style.maxWidth = (Number(cfg.maxWidth || 170) * exportMmToPx) + 'px';
                elTitle.textContent = applyTemplateVars(cfg.title, vars) || 'Certificado Mensual';
                stage.appendChild(elTitle);

                const elBody = document.createElement('div');
                elBody.style.position = 'absolute';
                elBody.style.left = (Number(cfg.bodyX || 0) * exportMmToPx) + 'px';
                elBody.style.top = (Number(cfg.bodyY || 0) * exportMmToPx) + 'px';
                elBody.style.padding = '2px 3px';
                elBody.style.boxSizing = 'border-box';
                elBody.style.fontSize = Math.max(10, Math.round((Number(cfg.bodyFontSize || 11)) * exportMmToPx * 0.9)) + 'px';
                elBody.style.fontWeight = '500';
                elBody.style.whiteSpace = 'pre-wrap';
                elBody.style.lineHeight = '1.25';
                elBody.style.maxWidth = (Number(cfg.maxWidth || 170) * exportMmToPx) + 'px';
                elBody.textContent = applyTemplateVars(cfg.bodyTemplate, vars);
                stage.appendChild(elBody);

                const footerText = applyTemplateVars(cfg.footer, vars);
                if (footerText) {
                    const elFooter = document.createElement('div');
                    elFooter.style.position = 'absolute';
                    elFooter.style.left = (Number(cfg.bodyX || 0) * exportMmToPx) + 'px';
                    elFooter.style.top = (280 * exportMmToPx) + 'px';
                    elFooter.style.padding = '2px 3px';
                    elFooter.style.boxSizing = 'border-box';
                    elFooter.style.fontSize = Math.max(10, Math.round(10 * exportMmToPx * 0.9)) + 'px';
                    elFooter.style.fontWeight = '500';
                    elFooter.style.whiteSpace = 'pre-wrap';
                    elFooter.style.lineHeight = '1.2';
                    elFooter.style.maxWidth = (Number(cfg.maxWidth || 170) * exportMmToPx) + 'px';
                    elFooter.textContent = footerText;
                    stage.appendChild(elFooter);
                }

                document.body.appendChild(stage);
                await new Promise(r => requestAnimationFrame(() => r()));
                const canvas = await html2canvasFn(stage, { backgroundColor: '#ffffff', scale: 1.25, useCORS: true });
                try { document.body.removeChild(stage); } catch (_) {}

                const imgData = canvas.toDataURL('image/jpeg', 0.88);
                doc.addImage(imgData, 'JPEG', 0, 0, 210, 297, undefined, 'FAST');

                const safeMonth = monthLabel.replace(/\s+/g, '_');
                doc.save(`Certificado_${safeMonth}.pdf`);
            } catch (e) {
                alert('No se pudo generar el certificado: ' + (e && e.message ? e.message : e));
            }
        }

        window.openMonthlyCertificateSettings = openMonthlyCertificateSettings;
        window.exportMonthlyCertificate = exportMonthlyCertificate;

        function updateInventoryForm() {
            document.getElementById('imei-field-container').classList.toggle('hidden', !settings.imeiEnabled);

            // Heladería: estructura armable en productos
            const heladeriaStructSlot = document.getElementById('heladeria-structure-slot');
            if (heladeriaStructSlot) {
                if (settings.heladeriaEnabled && inventoryActiveTab === 'productos') {
                    const editingCode = document.getElementById('inventory-edit-id')?.value;
                    const editingProduct = editingCode ? products.find(p => p.code === editingCode) : null;
                    heladeriaStructSlot.innerHTML = renderHeladeriaStructureForm(editingProduct?.heladeriaStructure || []);
                } else {
                    heladeriaStructSlot.innerHTML = '';
                }
            }

            const insumoBox = document.getElementById('new-product-is-component-container');
            const chk = document.getElementById('new-product-is-component');
            const isComponent = !!(chk && chk.checked);
            const priceEl = document.getElementById('new-product-price');
            const costContainer = document.getElementById('new-product-cost-container');
            const costEl = document.getElementById('new-product-arrival-price');
            // Campo Grupo de ingrediente (heladería + insumos)
            const groupContainer = document.getElementById('new-product-group-container');
            if (groupContainer) {
                const showGroup = settings.heladeriaEnabled && inventoryActiveTab === 'insumos';
                groupContainer.classList.toggle('hidden', !showGroup);
                if (showGroup) populateIngredientGroupSelect();
            }
            // En heladería+insumos: ocultar categoría (la reemplaza el grupo)
            // En otros modos: mostrar categoría
            const stockCatRow = document.getElementById('new-product-stock-category-row');
            const catSel = document.getElementById('new-product-category');
            if (stockCatRow) {
                const hideCategory = settings.heladeriaEnabled && inventoryActiveTab === 'insumos';
                if (catSel) catSel.style.display = hideCategory ? 'none' : '';
            }

            if (settings.recipesEnabled || settings.heladeriaEnabled) {
                if (inventoryActiveTab === 'insumos') {
                    // ── Tab INSUMOS: nombre, código, stock, costo, grupo ──────────
                    if (insumoBox) insumoBox.classList.add('hidden');
                    if (chk) chk.checked = true;
                    // Sin precio de venta
                    if (priceEl) { priceEl.disabled = true; priceEl.style.display = 'none'; priceEl.value = ''; }
                    // Con costo (opcional en heladería)
                    if (costContainer) costContainer.style.display = '';
                    if (costEl) costEl.disabled = false;
                    // Con stock — asegurar que el row y los campos son visibles
                    const stockCatRowIns = document.getElementById('new-product-stock-category-row');
                    if (stockCatRowIns) stockCatRowIns.style.display = '';
                    const stockFields = document.getElementById('new-product-stock-fields');
                    if (stockFields) stockFields.style.display = 'flex';
                    // Sin receta
                    const recipeSection = document.getElementById('new-product-recipe-section');
                    if (recipeSection) recipeSection.classList.add('hidden');
                    // Sin precio variable
                    const varPriceLabel = document.getElementById('new-product-variable-price')?.closest('div');
                    if (varPriceLabel) varPriceLabel.style.display = 'none';

                } else if (inventoryActiveTab === 'productos') {
                    // ── Tab PRODUCTOS: nombre, código, precio venta, estructura ───
                    if (insumoBox) insumoBox.classList.add('hidden');
                    if (chk) chk.checked = false;
                    // Con precio de venta
                    if (priceEl) { priceEl.disabled = false; priceEl.style.display = ''; }
                    // Sin costo ni stock
                    if (costContainer) costContainer.style.display = 'none';
                    if (costEl) { costEl.disabled = true; costEl.value = ''; }
                    const stockFields = document.getElementById('new-product-stock-fields');
                    if (stockFields) stockFields.style.display = 'none';
                    // Sin precio variable en heladería
                    const varPriceLabel = document.getElementById('new-product-variable-price')?.closest('div');
                    if (varPriceLabel) varPriceLabel.style.display = settings.heladeriaEnabled ? 'none' : '';
                    // Receta: solo si NO es heladería
                    const recipeSection = document.getElementById('new-product-recipe-section');
                    if (recipeSection) {
                        if (settings.heladeriaEnabled) recipeSection.classList.add('hidden');
                        else recipeSection.classList.remove('hidden');
                    }
                    // Ocultar categoría en heladería productos
                    const catSel2 = document.getElementById('new-product-category');
                    if (catSel2) catSel2.style.display = settings.heladeriaEnabled ? 'none' : '';
                    const stockCatRow2 = document.getElementById('new-product-stock-category-row');
                    if (stockCatRow2) stockCatRow2.style.display = settings.heladeriaEnabled ? 'none' : '';
                } else {
                    // Sin pestañas activas (modo 'todos'): mostrar checkbox manual
                    if (insumoBox) {
                        insumoBox.classList.remove('hidden');
                        insumoBox.style.opacity = '1';
                        insumoBox.style.pointerEvents = 'auto';
                    }
                    const isComp = !!(chk && chk.checked);
                    if (isComp) {
                        if (priceEl) { priceEl.disabled = true; priceEl.style.display = 'none'; priceEl.value = ''; }
                        if (costContainer) costContainer.style.display = '';
                        if (costEl) costEl.disabled = false;
                    } else {
                        if (priceEl) { priceEl.disabled = false; priceEl.style.display = ''; }
                        if (costContainer) costContainer.style.display = 'none';
                        if (costEl) { costEl.disabled = true; costEl.value = ''; }
                    }
                }
            } else {
                // Recetas desactivadas: formulario normal con todo visible
                if (insumoBox) insumoBox.classList.add('hidden');
                if (chk) chk.checked = false;
                if (priceEl) { priceEl.disabled = false; priceEl.style.display = ''; }
                if (costContainer) costContainer.style.display = '';
                if (costEl) costEl.disabled = false;
                const stockFields = document.getElementById('new-product-stock-fields');
                if (stockFields) stockFields.style.display = 'flex';
                const recipeSection = document.getElementById('new-product-recipe-section');
                if (recipeSection) recipeSection.classList.add('hidden');
            }
        }
        function updateInventoryCategorySelect() {
            const el = document.getElementById('new-product-category');
            if (!el) return;
            const role = (currentUser && currentUser.role) ? currentUser.role : 'admin';
            const storeId = (currentUser && currentUser.store) ? currentUser.store : null;
            let list = products;
            if (role !== 'admin' && storeId) {
                list = products.filter(p => (p.store === storeId) || (p.store === 'all') || !p.store);
            }
            const set = new Set(list.map(p => p.category).filter(Boolean));
            const categories = Array.from(set);
            el.innerHTML = '';
            const opt0 = document.createElement('option');
            opt0.value = '';
            opt0.textContent = 'Seleccionar categoría';
            el.appendChild(opt0);
            categories.forEach(c => {
                const o = document.createElement('option');
                o.value = c;
                o.textContent = c;
                el.appendChild(o);
            });
            const add = document.createElement('option');
            add.value = '__add__';
            add.textContent = 'Añadir categoría…';
            el.appendChild(add);
            const del = document.createElement('option');
            del.value = '__delete__';
            del.textContent = 'Eliminar categoría…';
            el.appendChild(del);
        }
        function openAddCategoryModal() {
            const modal = document.getElementById('utility-modal');
            const body = document.getElementById('utility-modal-body');
            const titleEl = document.getElementById('utility-modal-title');
            if (!modal || !body) return;
            try { const sel = document.getElementById('new-product-category'); if (sel) sel.blur(); } catch (_) {}
            if (titleEl) titleEl.textContent = 'Añadir categoría';
            body.innerHTML = '';
            const wrap = document.createElement('div');
            wrap.style.display = 'flex';
            wrap.style.flexDirection = 'column';
            wrap.style.gap = '12px';
            const input = document.createElement('input');
            input.type = 'text';
            input.id = 'new-category-input';
            input.placeholder = 'Nueva categoría';
            input.autocomplete = 'off';
            input.inputMode = 'text';
            input.setAttribute('inputmode','text');
            const actions = document.createElement('div');
            actions.className = 'action-buttons';
            const save = document.createElement('button');
            save.className = 'primary';
            save.textContent = 'Guardar';
            const cancel = document.createElement('button');
            cancel.className = 'secondary';
            cancel.textContent = 'Cancelar';
            actions.appendChild(save);
            actions.appendChild(cancel);
            wrap.appendChild(input);
            wrap.appendChild(actions);
            body.appendChild(wrap);
            modal.classList.add('open');
            modal.classList.remove('hidden');
            modal.style.display = 'flex';
            document.body.classList.add('no-scroll');
            try { input.focus(); input.click(); } catch (_) {}
            setTimeout(() => { try { input.focus(); input.click(); input.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (_) {} }, 350);
            save.onclick = () => {
                const val = (document.getElementById('new-category-input').value || '').trim();
                if (!val) { showToast('error','Error','Ingrese un nombre de categoría'); return; }
                const role = (currentUser && currentUser.role) ? currentUser.role : 'admin';
                const storeId = (currentUser && currentUser.store) ? currentUser.store : null;
                let list = products;
                if (role !== 'admin' && storeId) {
                    list = products.filter(p => (p.store === storeId) || (p.store === 'all') || !p.store);
                }
                const exists = list.some(p => String(p.category || '').toLowerCase() === val.toLowerCase());
                if (exists) { showToast('error','Error','Ya existe una categoría con ese nombre'); return; }
                const sel = document.getElementById('new-product-category');
                if (sel) {
                    const opt = document.createElement('option');
                    opt.value = val;
                    opt.textContent = val;
                    const addOpt = Array.from(sel.options).find(o => o.value === '__add__');
                    if (addOpt) sel.insertBefore(opt, addOpt); else sel.appendChild(opt);
                    sel.value = val;
                }
                closeUtilityModal();
            };
            cancel.onclick = () => { closeUtilityModal(); };
            setTimeout(() => { try { input.focus(); } catch (_) {} }, 50);
        }
        function handleInventoryCategoryChange() {
            const el = document.getElementById('new-product-category');
            if (!el) return;
            if (el.value === '__add__') showInlineAddCategory();
            else if (el.value === '__delete__') showInlineDeleteCategory();
        }
        function showInlineAddCategory() {
            const sel = document.getElementById('new-product-category');
            if (!sel) return;
            let host = sel.parentElement;
            if (!host) host = document.getElementById('inventory-screen');
            let box = document.getElementById('new-category-inline');
            if (!box) {
                box = document.createElement('div');
                box.id = 'new-category-inline';
                box.style.display = 'flex';
                box.style.gap = '8px';
                box.style.marginTop = '8px';
                const input = document.createElement('input');
                input.type = 'text';
                input.id = 'new-category-inline-input';
                input.placeholder = 'Nueva categoría';
                input.autocomplete = 'off';
                input.inputMode = 'text';
                const save = document.createElement('button');
                save.className = 'primary';
                save.textContent = 'Guardar';
                const cancel = document.createElement('button');
                cancel.className = 'secondary';
                cancel.textContent = 'Cancelar';
                box.appendChild(input);
                box.appendChild(save);
                box.appendChild(cancel);
                host.appendChild(box);
                setTimeout(() => { try { input.focus(); } catch (_) {} }, 50);
                save.onclick = () => {
                    const val = (document.getElementById('new-category-inline-input').value || '').trim();
                    if (!val) { showToast('error','Error','Ingrese un nombre de categoría'); return; }
                    const role = (currentUser && currentUser.role) ? currentUser.role : 'admin';
                    const storeId = (currentUser && currentUser.store) ? currentUser.store : null;
                    let list = products;
                    if (role !== 'admin' && storeId) {
                        list = products.filter(p => (p.store === storeId) || (p.store === 'all') || !p.store);
                    }
                    const exists = list.some(p => String(p.category || '').toLowerCase() === val.toLowerCase());
                    if (exists) { showToast('error','Error','Ya existe una categoría con ese nombre'); return; }
                    const addOpt = Array.from(sel.options).find(o => o.value === '__add__');
                    const opt = document.createElement('option');
                    opt.value = val;
                    opt.textContent = val;
                    if (addOpt) sel.insertBefore(opt, addOpt); else sel.appendChild(opt);
                    sel.value = val;
                    box.remove();
                };
                cancel.onclick = () => {
                    sel.value = '';
                    box.remove();
                };
            }
        }

        function showInlineDeleteCategory() {
            const sel = document.getElementById('new-product-category');
            if (!sel) return;
            let host = sel.parentElement;
            if (!host) host = document.getElementById('inventory-screen');
            let box = document.getElementById('delete-category-inline');
            if (!box) {
                box = document.createElement('div');
                box.id = 'delete-category-inline';
                box.style.display = 'flex';
                box.style.gap = '8px';
                box.style.marginTop = '8px';
                const pick = document.createElement('select');
                pick.id = 'delete-category-select';
                const role = (currentUser && currentUser.role) ? currentUser.role : 'admin';
                const storeId = (currentUser && currentUser.store) ? currentUser.store : null;
                let list = products;
                if (role !== 'admin' && storeId) {
                    list = products.filter(p => (p.store === storeId) || (p.store === 'all') || !p.store);
                }
                const categories = [...new Set(list.map(p => p.category).filter(Boolean))];
                const opt0 = document.createElement('option');
                opt0.value = '';
                opt0.textContent = 'Seleccione categoría a eliminar';
                pick.appendChild(opt0);
                categories.forEach(c => {
                    const o = document.createElement('option');
                    o.value = c;
                    o.textContent = c;
                    pick.appendChild(o);
                });
                const delBtn = document.createElement('button');
                delBtn.className = 'danger';
                delBtn.textContent = 'Eliminar';
                const cancel = document.createElement('button');
                cancel.className = 'secondary';
                cancel.textContent = 'Cancelar';
                box.appendChild(pick);
                box.appendChild(delBtn);
                box.appendChild(cancel);
                host.appendChild(box);
                delBtn.onclick = async () => {
                    const target = (document.getElementById('delete-category-select').value || '').trim();
                    if (!target) { showToast('error','Error','Seleccione la categoría a eliminar'); return; }
                    const affected = products.filter(p => (p.category || '') === target);
                    if (affected.length) {
                        affected.forEach(p => { p.category = 'General'; p.updated_at = new Date().toISOString(); });
                        saveToLocalStorage();
                        updateInventoryTable();
                        updateCategoryFilter();
                        updateInventoryCategorySelect();
                        if (window.safeApiPut) {
                            for (const p of affected) {
                                try { await window.safeApiPut(`/products/${encodeURIComponent(p.code)}`, { category: 'General' }, { cacheKey: 'pos_cache_products' }); } catch (_) {}
                            }
                        } else if (window.USE_API && window.apiPut) {
                            for (const p of affected) {
                                try { await window.apiPut(`/products/${encodeURIComponent(p.code)}`, { category: 'General' }); } catch (_) {}
                            }
                        }
                    }
                    const toRemove = Array.from(sel.options).find(o => o.value === target);
                    if (toRemove) sel.removeChild(toRemove);
                    sel.value = '';
                    box.remove();
                    showToast('success','Categoría eliminada', `Se eliminó "${target}" y se reasignó a General`);
                };
                cancel.onclick = () => {
                    sel.value = '';
                    box.remove();
                };
            }
        }

        // Función para agregar nuevo producto
        async function addNewProduct() {
            if (!window.hasRole(['admin','super_admin'])) { showToast('error','Acceso denegado','No tienes permiso para agregar productos'); return; }
            const name = document.getElementById('new-product-name').value.trim();
            const code = document.getElementById('new-product-code').value.trim();
            const priceStr = document.getElementById('new-product-price').value.trim();
            const arrivalPriceStr = (document.getElementById('new-product-arrival-price')?.value || '').trim();
            const stockUnit = (document.getElementById('new-product-stock-unit')?.value || 'unit');
            let stockRaw = (document.getElementById('new-product-stock').value || '').trim();
            let stock = 0;
            if (stockUnit === 'kg') {
                stockRaw = stockRaw.replace(',', '.');
                const s = parseFloat(stockRaw);
                stock = (isNaN(s) || s < 0) ? 0 : s;
            } else {
                const s = parseInt(stockRaw);
                stock = (isNaN(s) || s < 0) ? 0 : s;
            }
            const category = document.getElementById('new-product-category').value.trim();
            const imei = document.getElementById('new-product-imei').value.trim();
            // Usar el tab activo como fuente de verdad (independiente de settings.recipesEnabled)
            const isProductosTab = inventoryActiveTab === 'productos';
            const isInsumosTab  = inventoryActiveTab === 'insumos';
            const isComponent = isInsumosTab ? true
                : isProductosTab ? false
                : !!(settings.recipesEnabled && document.getElementById('new-product-is-component') && document.getElementById('new-product-is-component').checked);

            // Validaciones comunes
            if (!name) { showToast('error', 'Error', 'El nombre es obligatorio'); return; }
            if (!code)  { showToast('error', 'Error', 'El código es obligatorio'); return; }
            if (products.find(p => p.code === code)) { showToast('error', 'Error', 'Ya existe un producto con este código'); return; }

            if (isProductosTab) {
                // -- Pestaña PRODUCTOS --
                if (!priceStr) { showToast('error', 'Error', 'El precio de venta es obligatorio'); return; }
                const price = parsePriceInput(priceStr);
                if (isNaN(price) || price <= 0) { showToast('error', 'Error', 'Ingrese un precio válido'); return; }

                // Heladería: obtener estructura armable
                const heladeriaStructure = settings.heladeriaEnabled ? getHeladeriaStructureFromForm() : [];
                const isHeladeriaProduct = heladeriaStructure.length > 0;

                if (settings.heladeriaEnabled && !isHeladeriaProduct) {
                    showToast('error', 'Sin estructura', 'Agrega al menos un ingrediente fijo o un grupo al producto');
                    return;
                }

                // Receta requerida solo si heladería no está activo
                if (!settings.heladeriaEnabled && !isHeladeriaProduct && !newProductRecipe.length) {
                    showToast('error', 'Error', 'Agrega al menos un ingrediente a la receta');
                    return;
                }

                const newProduct = {
                    code, name, price,
                    cost: 0,
                    stock: 0,
                    stockUnit: 'unit',
                    category: category || 'General',
                    store: 'all',
                    isComponent: false,
                    recipe: newProductRecipe.map(r => ({ code: r.code, qty: r.qty })),
                    heladeriaStructure: isHeladeriaProduct ? heladeriaStructure : undefined,
                    imei: settings.imeiEnabled ? imei : undefined
                };
                products.push(newProduct);
                saveToLocalStorage();
                try { syncSaveProduct(newProduct).catch(() => {}); } catch (_) {}

                // Limpiar
                newProductRecipe = [];
                renderNewProductRecipePreview();
                ['new-product-name','new-product-code','new-product-price'].forEach(id => {
                    const el = document.getElementById(id); if (el) el.value = '';
                });
                document.getElementById('new-product-category').value = '';
                populateNewProductInsumoSelect();
                updateInventoryTable();
                updateProductsGrid();
                updateCategoryFilter();
                updateInventoryCategorySelect();
                showToast('success', 'Producto creado', `"${name}" agregado con receta de ${newProductRecipe.length || newProduct.recipe.length} ingrediente(s)`);
                return;
            }

            const variablePrice = !!(document.getElementById('new-product-variable-price')?.checked);

            // -- Pestaña INSUMOS o modo normal --
            if (!isComponent && !variablePrice && !priceStr) {
                showToast('error', 'Error', 'El precio del producto es obligatorio');
                return;
            }

            let price = 0;
            if (!isComponent && !variablePrice) {
                price = parsePriceInput(priceStr);
                if (isNaN(price) || price <= 0) { showToast('error', 'Error', 'Ingrese un precio válido'); return; }
            }

            let cost = undefined;
            if (isInsumosTab && isComponent) {
                const parsedArrival = parsePriceInput(arrivalPriceStr);
                if (!isNaN(parsedArrival) && parsedArrival > 0) {
                    cost = parsedArrival;
                } else if (!settings.heladeriaEnabled) {
                    // En modo recetas (sin heladería) el costo es obligatorio
                    showToast('error', 'Error', 'Ingrese un precio de llegada válido');
                    return;
                }
                // En modo heladería el costo es opcional (puede quedar en 0)
                if (cost === undefined) cost = 0;
            } else if (arrivalPriceStr) {
                const parsedArrival = parsePriceInput(arrivalPriceStr);
                if (!isNaN(parsedArrival) && parsedArrival > 0) cost = parsedArrival;
            }

            // Si precio variable → automáticamente no descuenta inventario
            const noStockDiscount = variablePrice;

            // Guardar grupo de ingrediente si aplica (heladería + insumo)
            let ingredientGroupId = (settings.heladeriaEnabled && isComponent)
                ? (document.getElementById('new-product-ingredient-group')?.value || '')
                : '';

            // Auto-link: si el usuario eligió una categoría que coincide con un grupo, asignar el grupo
            if (settings.heladeriaEnabled && isComponent && !ingredientGroupId) {
                const matchedGroup = ingredientGroups.find(g =>
                    g.name.toLowerCase() === (category || '').toLowerCase()
                );
                if (matchedGroup) ingredientGroupId = matchedGroup.id;
            }

            // En heladería, el grupo es obligatorio para los insumos
            if (settings.heladeriaEnabled && isComponent && !ingredientGroupId) {
                showToast('error', 'Grupo requerido', 'Selecciona a qué grupo pertenece este insumo');
                return;
            }

            // Si tiene grupo, usar el nombre del grupo como categoría (coherencia)
            const finalGroup = ingredientGroups.find(g => g.id === ingredientGroupId);
            const finalCategory = finalGroup ? finalGroup.name : (category || 'General');

            const newProduct = {
                code, name, price,
                cost: (typeof cost === 'number') ? cost : (isComponent ? 0 : (price * 0.8)),
                stock, stockUnit,
                category: finalCategory,
                store: 'all',
                isComponent,
                variablePrice,
                noStockDiscount,
                recipe: [],
                ingredientGroupId: ingredientGroupId || undefined,
                imei: settings.imeiEnabled ? imei : undefined
            };

            products.push(newProduct);
            saveToLocalStorage();
            try { syncSaveProduct(newProduct).catch(() => {}); } catch (_) {}

            if (stock > 0) {
                try { registerMovement(code, 'in', stock, currentUser.username, 'Stock inicial del producto'); } catch (_) {}
            }

            checkLowStockBadge();
            updateCategoryFilter();
            updateInventoryCategorySelect();

            if (settings.recipesEnabled && (inventoryActiveTab === 'insumos' || inventoryActiveTab === 'productos')) {
                // Resetear el tab activo — limpia form y re-filtra la tabla correctamente
                switchInventoryTab(inventoryActiveTab);
            } else {
                // Modo normal sin recetas: limpiar manualmente
                ['new-product-name','new-product-code','new-product-price','new-product-arrival-price','new-product-stock'].forEach(id => {
                    const el = document.getElementById(id); if (el) el.value = '';
                });
                const stockUnitEl = document.getElementById('new-product-stock-unit');
                if (stockUnitEl) stockUnitEl.value = 'unit';
                document.getElementById('new-product-category').value = '';
                try { const imeiEl = document.getElementById('new-product-imei'); if (imeiEl) imeiEl.value = ''; } catch (_) {}
                const isCompEl = document.getElementById('new-product-is-component');
                if (isCompEl) isCompEl.checked = false;
                const vpEl = document.getElementById('new-product-variable-price');
                if (vpEl) vpEl.checked = false;
                try { updateInventoryForm(); } catch (_) {}
                updateInventoryTable();
            }

            showToast('success', isInsumosTab ? 'Insumo agregado' : 'Producto agregado', `Se agregó "${name}" al inventario`);
        }

        // Función para agregar nuevo cliente
        function addNewCustomer() {
            const name = document.getElementById('new-customer-name').value.trim();
            const email = document.getElementById('new-customer-email').value.trim();
            const phone = document.getElementById('new-customer-phone').value.trim();
            const address = document.getElementById('new-customer-address').value.trim();
            const id = document.getElementById('new-customer-id').value.trim();

            // Validaciones
            if (!name) {
                showToast('error', 'Error', 'El nombre del cliente es obligatorio');
                return;
            }

            // Verificar si ya existe un cliente con el mismo nombre
            if (customers.find(c => c.name.toLowerCase() === name.toLowerCase())) {
                showToast('error', 'Error', 'Ya existe un cliente con este nombre');
                return;
            }

            // Crear nuevo cliente
            const newCustomer = {
                id: Date.now().toString(),
                name: name,
                email: email,
                phone: phone,
                address: address,
                idNumber: id,
                purchases: 0,
                totalSpent: 0,
                loyaltyPoints: 0,
                registrationDate: new Date().toISOString()
            };

            // Agregar cliente
            customers.push(newCustomer);
            saveToLocalStorage();

            // Limpiar formulario
            document.getElementById('new-customer-name').value = '';
            document.getElementById('new-customer-email').value = '';
            document.getElementById('new-customer-phone').value = '';
            document.getElementById('new-customer-address').value = '';
            document.getElementById('new-customer-id').value = '';

            // Actualizar lista de clientes
            updateCustomersList();

            showToast('success', 'Cliente Agregado', `Se agregó "${name}" a la base de datos`);
        }

        // Funciones de gestión de descuentos
        function addProductDiscount() {
            const productCode = document.getElementById('promo-product-code').value;
            const percentage = parseFloat(document.getElementById('promo-percentage').value) || 0;
            
            if (!productCode || percentage <= 0 || percentage > 100) {
                alert('Ingrese un código de producto y un porcentaje válido (1-100)');
                return;
            }
            
            const product = products.find(p => p.code === productCode);
            if (!product) {
                alert('No se encontró ningún producto con ese código');
                return;
            }
            
            // Verificar permisos para productos de otras tiendas
            // Permitir a local si el producto no tiene tienda definida o es de su misma tienda
            if (currentUser.role !== 'admin' && product.store && product.store !== currentUser.store) {
                alert('No tiene permisos para aplicar descuentos a productos de otras tiendas');
                return;
            }
            
            // Verificar si ya existe un descuento para este producto
            const existingDiscountIndex = productDiscounts.findIndex(d => d.productCode === productCode);
            
            if (existingDiscountIndex !== -1) {
                productDiscounts[existingDiscountIndex].percentage = percentage;
            } else {
                productDiscounts.push({
                    productCode,
                    percentage,
                    productName: product.name
                });
            }
            
            saveToLocalStorage();
            updateDiscountsList();
            updateProductsGrid();
            updateInventoryTable();

            // Notificar al administrador si un usuario local aplica/actualiza un descuento
            try {
                if (currentUser && currentUser.role === 'local') {
                    addAdminNotification({
                        kind: 'discount',
                        message: 'Usuario local aplicó/actualizó un descuento',
                        details: {
                            producto: product.name,
                            codigo: product.code,
                            porcentaje: percentage,
                            tienda: product.store || currentUser.store,
                            actor: currentUser.username
                        }
                    });
                }
            } catch (_) {}
            
            document.getElementById('promo-product-code').value = '';
            document.getElementById('promo-percentage').value = '';
            
            alert(`Descuento del ${percentage}% aplicado al producto ${product.name}`);
        }

        function updateDiscountsList() {
            const promoList = document.getElementById('promo-list');
            promoList.innerHTML = '';
            
            // Filtrar descuentos por tienda si el usuario no es admin
            let discountsToShow = productDiscounts;
            if (currentUser.role !== 'admin') {
                discountsToShow = productDiscounts.filter(d => {
                    const product = products.find(p => p.code === d.productCode);
                    // Incluir descuentos de productos sin tienda definida o de la misma tienda
                    return product && (!product.store || product.store === currentUser.store);
                });
            }
            
            if (discountsToShow.length === 0) {
                promoList.innerHTML = '<p style="text-align: center; padding: 20px; color: #666;">No hay productos con descuento</p>';
                return;
            }
            
            discountsToShow.forEach(discount => {
                const item = document.createElement('div');
                item.className = 'promo-item';
                item.innerHTML = `
                    <div>
                        <strong>${discount.productName}</strong>
                        <div style="font-size: 13px; color: #666;">
                            Código: ${discount.productCode}
                        </div>
                    </div>
                    <div>
                        <span class="discount-badge">-${discount.percentage}%</span>
                        <button class="danger" onclick="removeDiscount('${discount.productCode}')" style="padding: 3px 8px; margin-left: 10px;">
                            <i class="fas fa-times"></i> Eliminar
                        </button>
                    </div>
                `;
                promoList.appendChild(item);
            });
        }

        function removeDiscount(productCode) {
            const product = products.find(p => p.code === productCode);
            if (!product) return;
            
            // Verificar permisos para productos de otras tiendas
            // Permitir a local si el producto no tiene tienda definida o es de su misma tienda
            if (currentUser.role !== 'admin' && product.store && product.store !== currentUser.store) {
                alert('No tiene permisos para eliminar descuentos de productos de otras tiendas');
                return;
            }
            
            if (!confirm('¿Eliminar descuento de este producto?')) return;
            
            productDiscounts = productDiscounts.filter(d => d.productCode !== productCode);
            saveToLocalStorage();
            updateDiscountsList();
            updateProductsGrid();
            updateInventoryTable();

            // Notificar al administrador si un usuario local elimina un descuento
            try {
                if (currentUser && currentUser.role === 'local') {
                    addAdminNotification({
                        kind: 'discount',
                        message: 'Usuario local eliminó un descuento',
                        details: {
                            producto: product.name,
                            codigo: product.code,
                            tienda: product.store || currentUser.store,
                            actor: currentUser.username
                        }
                    });
                }
            } catch (_) {}
            
            alert('Descuento eliminado correctamente');
        }

        // Funciones de historial de movimientos
        function registerMovement(productCode, type, quantity, userId, notes = '') {
            const product = products.find(p => p.code === productCode);
            if (!product) return;
            
            const movement = {
                id: Date.now().toString(),
                date: new Date().toISOString(),
                productCode,
                productName: product.name,
                type,
                quantity,
                userId,
                userName: users.find(u => u.username === userId)?.name || userId,
                notes,
                currentStock: product.stock,
                store: product.store
            };
            
            // Notificar al administrador si un usuario local realiza entrada/ajuste de inventario
            try {
                const actor = users.find(u => u.username === userId);
                const isLocalUser = actor && actor.role === 'local';
                const t = String(type).toLowerCase();
                const affectsInventory = t === 'in' || t === 'adjust' || t === 'increase';
                if (isLocalUser && affectsInventory) {
                    addAdminNotification({
                        kind: 'inventory',
                        message: 'Usuario local registró movimiento de inventario',
                        details: {
                            producto: product.name,
                            codigo: product.code,
                            tipo: type,
                            cantidad: quantity,
                            notas: notes || ''
                        }
                    });
                }
            } catch (_) {}
            
            stockMovements.unshift(movement);
            saveToLocalStorage();

            if (window.USE_API && window.apiPost) {
                try {
                    window.apiPost('/inventory/movements', movement).catch(() => {});
                } catch (_) {}
            }
            
            if (!document.getElementById('settings-screen').classList.contains('hidden')) {
                displayMovements();
            }
        }

        let __stockMovementsLastFetchKey = '';
        let __stockMovementsLastFetchAt = 0;
        async function syncFetchStockMovementsFromServer({ startDate = '', endDate = '', force = false } = {}) {
            if (!window.USE_API || !window.apiGet || !currentUser) return null;
            const storeParam = (currentUser.role === 'admin' || currentUser.role === 'super_admin')
                ? 'all'
                : ((currentUser.store || 'principal'));
            const key = `${storeParam}|${startDate}|${endDate}`;
            if (!force && key === __stockMovementsLastFetchKey && (Date.now() - __stockMovementsLastFetchAt) < 15000) {
                return stockMovements;
            }
            try {
                const qs = new URLSearchParams();
                qs.set('store', storeParam);
                if (startDate) qs.set('start', startDate);
                if (endDate) qs.set('end', endDate);
                const data = await window.apiGet(`/inventory/movements?${qs.toString()}`);
                if (Array.isArray(data)) {
                    stockMovements = data;
                    __stockMovementsLastFetchKey = key;
                    __stockMovementsLastFetchAt = Date.now();
                    try {
                        localStorage.setItem(getAccountStorageKey('pos_movements'), JSON.stringify(stockMovements));
                    } catch (_) {}
                }
                return stockMovements;
            } catch (_) {
                return null;
            }
        }

        function displayMovements(filteredMovements = null) {
            // Filtrar movimientos por tienda si el usuario no es admin
            let movementsToShow = stockMovements;
            if (currentUser.role !== 'admin') {
                movementsToShow = stockMovements.filter(m => (m.store === currentUser.store) || (m.store === 'all') || !m.store);
            }
            
            movementsToShow = filteredMovements || movementsToShow;
            const container = document.getElementById('movements-list');
            if (!container) return;
            container.innerHTML = '';
            
            if (movementsToShow.length === 0) {
                container.innerHTML = '<p style="text-align: center; padding: 20px; color: #666;">No hay movimientos registrados</p>';
                return;
            }
            
            movementsToShow.forEach(movement => {
                const movementEl = document.createElement('div');
                movementEl.className = 'movement-row';
                
                const typeClass = movement.type === 'in' ? 'movement-type-in' : 'movement-type-out';
                const typeText = movement.type === 'in' ? 'ENTRADA' : 'SALIDA';
                
                movementEl.innerHTML = `
                    <div style="flex: 1;">
                        <div style="display: flex; justify-content: space-between;">
                            <strong>${movement.productName}</strong>
                            <span class="${typeClass}">${typeText}</span>
                        </div>
                        <div style="display: flex; justify-content: space-between; margin-top: 5px;">
                            <small>Cantidad: ${movement.quantity}</small>
                            <small>Stock: ${movement.currentStock}</small>
                        </div>
                        <small style="color: #666; display: block; margin-top: 5px;">
                            ${new Date(movement.date).toLocaleString()} • Por: ${movement.userName}
                            ${currentUser.role === 'admin' ? `• Local: ${movement.store}` : ''}
                        </small>
                        ${movement.notes ? `<div style="margin-top: 5px; font-size: 13px; color: #666;">Notas: ${movement.notes}</div>` : ''}
                    </div>
                `;
                
                container.appendChild(movementEl);
            });
        }

        async function filterMovements() {
            const startDate = document.getElementById('movement-start-date').value;
            const endDate = document.getElementById('movement-end-date').value;

            try {
                await syncFetchStockMovementsFromServer({ startDate, endDate, force: true });
            } catch (_) {}
            
            // Filtrar movimientos por tienda si el usuario no es admin
            let filtered = stockMovements;
            if (currentUser.role !== 'admin') {
                filtered = filtered.filter(m => (m.store === currentUser.store) || (m.store === 'all') || !m.store);
            }
            
            if (startDate) {
                filtered = filtered.filter(m => m.date >= startDate);
            }
            
            if (endDate) {
                filtered = filtered.filter(m => m.date <= endDate + 'T23:59:59');
            }
            
            displayMovements(filtered);
        }

        // Funciones de apariencia
        function changePrimaryColor(color) {
            settings.primaryColor = color;
            updateSettings('primaryColor', color);
            
            // Forzar guardado inmediato en servidor para sincronización
            if (window.USE_API && window.saveSettings && currentUser) {
                const store = currentUser.store || 'principal';
                window.saveSettings(store, settings).catch(e => console.warn('Color sync error:', e));
            }
            
            // Actualizar selector de color
            document.getElementById('primary-color-picker').value = color;
            document.getElementById('color-value').textContent = color;
            document.getElementById('color-preview-box').style.backgroundColor = color;
            
            // Actualizar selección visual de opciones predefinidas
            document.querySelectorAll('.color-option').forEach(option => {
                option.classList.remove('selected');
                if (option.style.backgroundColor === color || option.style.backgroundColor === color.replace('#', '')) {
                    option.classList.add('selected');
                }
            });
            
            // Aplicar el color inmediatamente
            applyAppearanceSettings();
        }

        function toggleDarkMode() {
            settings.darkMode = !settings.darkMode;
            updateSettings('darkMode', settings.darkMode);
        }

        function toggleDarkModeSetting(isDark) {
            settings.darkMode = isDark;
            updateSettings('darkMode', isDark);
        }

        function applyAppearanceSettings() {
            if (settings.darkMode) {
                document.body.classList.add('dark-mode');
            } else {
                document.body.classList.remove('dark-mode');
            }
            
            // Aplicar color primario
            document.documentElement.style.setProperty('--primary-color', settings.primaryColor);
            document.body.style.setProperty('--primary-color', settings.primaryColor);
            
            // Calcular color secundario (más oscuro)
            const secondaryColor = adjustColorBrightness(settings.primaryColor, -20);
            document.documentElement.style.setProperty('--secondary-color', secondaryColor);
            document.body.style.setProperty('--secondary-color', secondaryColor);

            // Calcular hover del primario
            const primaryHover = adjustColorBrightness(settings.primaryColor, -10);
            document.documentElement.style.setProperty('--primary-hover', primaryHover);
            document.body.style.setProperty('--primary-hover', primaryHover);

            // Aplicar acentos
            document.documentElement.style.setProperty('--accent-color', settings.primaryColor);
            document.body.style.setProperty('--accent-color', settings.primaryColor);
            
            // Actualizar checkbox
            document.getElementById('dark-mode-toggle').checked = settings.darkMode;
            
            // Actualizar selector de color si existe
            const colorPicker = document.getElementById('primary-color-picker');
            if (colorPicker) {
                colorPicker.value = settings.primaryColor;
                document.getElementById('color-value').textContent = settings.primaryColor;
                document.getElementById('color-preview-box').style.backgroundColor = settings.primaryColor;
            }
        }

        function adjustColorBrightness(color, percent) {
            const num = parseInt(color.replace('#', ''), 16);
            const R = (num >> 16) + percent;
            const G = ((num >> 8) & 0x00FF) + percent;
            const B = (num & 0x0000FF) + percent;
            
            const newR = R < 255 ? (R < 0 ? 0 : R) : 255;
            const newG = G < 255 ? (G < 0 ? 0 : G) : 255;
            const newB = B < 255 ? (B < 0 ? 0 : B) : 255;
            
            return '#' + ((newR << 16) + (newG << 8) + newB).toString(16).padStart(6, '0');
        }

        // Funciones de roles y permisos
        function updateRoleBadges() {
            const roleTargets = [
                '#inventory-role-badge',
                '#cash-control-role-badge',
                '#utilities-role-badge',
                '#settings-role-badge',
                '#staff-role-badge',
                '#current-role-badge',
                '#pos-role-badge'
            ];
            const roleMap = {
                'admin': 'ADMINISTRADOR',
                'local': 'CAJERO',
                'cashier': 'CAJERO',
                'super_admin': 'SUPER ADMIN'
            };
            const txt = roleMap[currentUser && currentUser.role] || (currentUser && currentUser.role) || 'USUARIO';
            roleTargets.forEach(sel => {
                const badge = document.querySelector(sel);
                if (!badge) return;
                badge.textContent = txt;
                if (txt === 'SUPER ADMIN') {
                    badge.style.background = 'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)';
                    badge.style.color = 'white';
                } else {
                    badge.style.background = '';
                    badge.style.color = '';
                }
            });
        }

        function checkAdminFeatures() {
            const isAdmin = currentUser && currentUser.role === 'admin';
            const isSuperAdmin = currentUser && (currentUser.role === 'super_admin' || (currentUser.username && currentUser.username.toLowerCase() === 'andres'));
            const isLocal = currentUser && currentUser.role === 'local';

            // Mostrar botón Admin Panel
            const adminBtn = document.getElementById('admin-btn');
            if (adminBtn) {
                adminBtn.classList.toggle('hidden', !isSuperAdmin);
            }

            // Mostrar/ocultar métricas de administrador
            const adminMetrics = document.getElementById('admin-metrics');
            const metricsTabBtn = document.getElementById('metrics-tab-btn');
            if (adminMetrics) adminMetrics.classList.toggle('hidden', !isAdmin);
            if (metricsTabBtn) metricsTabBtn.classList.toggle('hidden', !isAdmin);

            // Mostrar/ocultar campos de costo en productos (solo admin)
            const costInputs = document.querySelectorAll('input[placeholder*="Costo"], input[placeholder*="cost"]');
            costInputs.forEach(input => {
                if (input.parentElement) {
                    input.parentElement.classList.toggle('hidden', !isAdmin);
                }
            });

            // Sidebar: asegurar que "Control de Caja" esté visible también para local
            const cashBtn = document.getElementById('cash-control-btn');
            const staffBtn = document.getElementById('staff-btn');
            if (cashBtn) cashBtn.classList.remove('hidden');
            // Mostrar "Ingreso a personal" en el menú también para local
            if (staffBtn) staffBtn.classList.remove('hidden');

            try {
                const allowedForLocal = new Set(['customers', 'expenses', 'vouchers', 'invoices', 'notes']);
                document.querySelectorAll('.utility-card').forEach(card => {
                    if (card.id === 'create-profile-card') {
                        return;
                    }
                    const panel = card.getAttribute('data-panel');
                    if (isLocal) {
                        card.style.display = allowedForLocal.has(panel) ? '' : 'none';
                    } else {
                        card.style.display = '';
                    }
                });
            } catch (_) {}

            try {
                const createProfileCard = document.getElementById('create-profile-card');
                if (createProfileCard) {
                    createProfileCard.style.display = isSuperAdmin ? '' : 'none';
                }
            } catch (_) {}

            // Settings: para local solo permitir Promociones
            try {
                const generalTab = document.getElementById('general-settings-tab');
                const promoTab = document.getElementById('promo-settings-tab');
                const appearanceTab = document.querySelector('#settings-screen .tabs .tab[onclick*="appearance-settings"]');
                const generalContent = document.getElementById('general-settings');
                const promoContent = document.getElementById('promo-settings');
                const appearanceContent = document.getElementById('appearance-settings');
                if (isLocal) {
                    if (generalTab) generalTab.classList.add('hidden');
                    if (appearanceTab) appearanceTab.classList.add('hidden');
                    if (generalContent) generalContent.classList.remove('active');
                    if (appearanceContent) appearanceContent.classList.remove('active');
                    if (promoTab) promoTab.classList.add('active');
                    if (promoContent) promoContent.classList.add('active');
                } else {
                    if (generalTab) generalTab.classList.remove('hidden');
                    if (appearanceTab) appearanceTab.classList.remove('hidden');
                }
            } catch (_) {}

            // Caja: ocultar "Efectivo esperado" para local
            try {
                const expectedCashRow = Array.from(document.querySelectorAll('#cash-control-screen .cash-summary p'))
                    .find(p => (p.textContent || '').toLowerCase().includes('efectivo esperado'));
                if (expectedCashRow) expectedCashRow.classList.toggle('hidden', !!isLocal);
            } catch (_) {}

            document.querySelectorAll('.admin-only').forEach(el => {
                const canSeeAdminOnly = isAdmin || isSuperAdmin;
                el.style.display = canSeeAdminOnly ? 'block' : 'none';
            });
        }

        // Notificaciones para administrador
        function addAdminNotification(notification) {
            try {
                const raw = localStorage.getItem('admin_notifications');
                const list = raw ? JSON.parse(raw) : [];
                list.unshift({ id: Date.now(), date: new Date().toISOString(), ...notification });
                localStorage.setItem('admin_notifications', JSON.stringify(list));
            } catch (_) {}
        }

        function showAdminNotificationsIfAny() {
            try {
                if (!(currentUser && currentUser.role === 'admin')) return;
                const raw = localStorage.getItem('admin_notifications');
                const list = raw ? JSON.parse(raw) : [];
                if (Array.isArray(list) && list.length) {
                    showToast('info', 'Notificaciones', `Tienes ${list.length} notificación(es) pendientes del usuario local`);
                }
            } catch (_) {}
        }

        // Funciones de atajos de teclado
        function setupKeyboardShortcuts() {
            document.addEventListener('keydown', function(e) {
                // F5 - Imprimir factura
                if (e.key === 'F5') {
                    e.preventDefault();
                    if (!document.getElementById('pos-screen').classList.contains('hidden')) {
                        showInvoicePreview();
                    }
                }
                
                // F2 - Nueva venta
                if (e.key === 'F2') {
                    e.preventDefault();
                    if (!document.getElementById('pos-screen').classList.contains('hidden')) {
                        resetSale();
                    }
                }
            });
        }

        // --- Auto-Sync Settings ---
        async function syncSettings() {
             if (!window.USE_API || !currentUser || typeof window.fetchSettings !== 'function') return;
             
             // Evitar sobrescribir solo si se actualizó hace menos de 2s para no bloquear actualizaciones remotas
             if (Date.now() - lastSettingsUpdate < 2000) return;

             try {
                 const store = currentUser.store || 'principal';
                 // Forzar fetch de red para obtener datos frescos del servidor
                 const remoteSettings = await window.fetchSettings(store);
                 
                 if (remoteSettings && typeof remoteSettings === 'object') {
                     const oldColor = settings.primaryColor;
                     const oldName = settings.storeName;
                     const oldMode = settings.darkMode;
                     
                     // IMPORTANTE: Priorizar SIEMPRE la configuración remota para branding global
                     if (remoteSettings.storeName) settings.storeName = remoteSettings.storeName;
                     if (remoteSettings.primaryColor) settings.primaryColor = remoteSettings.primaryColor;
                     if (remoteSettings.darkMode !== undefined) settings.darkMode = remoteSettings.darkMode;
                     
                     // Persistir cambios
                     try {
                        const key = (typeof getAccountStorageKey === 'function') 
                            ? getAccountStorageKey('pos_settings') 
                            : 'pos_settings';
                        localStorage.setItem(key, JSON.stringify(settings));
                     } catch (_) {}
                     
                     // Aplicar cambios visuales inmediatamente si hubo diferencias
                     if (settings.primaryColor !== oldColor || settings.darkMode !== oldMode) {
                         applyAppearanceSettings();
                         // Actualizar inputs si están visibles
                         try { 
                             const picker = document.getElementById('primary-color-picker');
                             if (picker) picker.value = settings.primaryColor;
                             const toggle = document.getElementById('dark-mode-toggle');
                             if (toggle) toggle.checked = settings.darkMode;
                         } catch(_) {}
                     }
                     if (settings.storeName !== oldName) {
                         applyBrandName();
                         updateSettingsUI();
                     }
                 }
             } catch (e) {
                 // Silenciar errores de red comunes en polling
                 if (e.message !== 'Failed to fetch') console.error('Sync settings failed:', e);
             }
        }

        // Inicialización
        document.addEventListener('DOMContentLoaded', function() {
            // Sync de settings cada 30s (era 5s — innecesariamente frecuente)
            setInterval(syncSettings, 30000);

            initializeData();
            try { normalizeUsers(); } catch (_) {}
            // Asegurar credenciales del usuario local
            try {
                const idx = users.findIndex(u => String(u.username).toLowerCase() === 'local');
                if (idx === -1) {
                    users.push({ username: 'local', password: 'local1234', name: 'Usuario Local', role: 'local', store: 'principal', status: 'activo' });
                    saveToLocalStorage();
                } else {
                    // Forzar contraseña solicitada y estado activo
                    users[idx].password = 'local1234';
                    users[idx].status = users[idx].status || 'activo';
                    users[idx].store = 'principal';
                    saveToLocalStorage();
                }
                // Forzar también la tienda del usuario admin a 'principal' para que ambos compartan inventario
                const adminIdx = users.findIndex(u => String(u.username).toLowerCase() === 'admin');
                if (adminIdx !== -1) {
                    users[adminIdx].store = 'principal';
                    saveToLocalStorage();
                }
            } catch (_) {}
            setupKeyboardShortcuts();
            // Aplicar layout según OS/tipo de dispositivo y visibilidad inicial del botón menú
            applyDeviceLayout();
            updateMobileMenuButtonVisibility();
            
            try {
                const meta = document.querySelector('meta[name="viewport"]');
                if (meta) {
                    const base = meta.getAttribute('content') || 'width=device-width, initial-scale=1.0';
                    const cleaned = base
                        .replace(/,\s*maximum-scale\s*=\s*[^,]+/gi, '')
                        .replace(/,\s*user-scalable\s*=\s*[^,]+/gi, '');
                    const locked = cleaned.includes('maximum-scale') ? cleaned : `${cleaned}, maximum-scale=1.0`;
                    const shouldAffect = (target) => {
                        if (!document.body.classList.contains('os-ios')) return false;
                        if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement)) return false;
                        const loginScreen = document.getElementById('login-screen');
                        return !!(loginScreen && loginScreen.contains(target));
                    };
                    document.addEventListener('focusin', (e) => {
                        if (shouldAffect(e.target)) meta.setAttribute('content', locked);
                    }, true);
                    document.addEventListener('focusout', (e) => {
                        if (shouldAffect(e.target)) meta.setAttribute('content', cleaned);
                    }, true);
                }
            } catch (_) {}

            try {
                const isIOS = document.body.classList.contains('os-ios');
                const vv = window.visualViewport;
                if (isIOS && vv) {
                    const loginScreen = document.getElementById('login-screen');
                    const shouldAffect = (target) => {
                        if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement)) return false;
                        return !!(loginScreen && loginScreen.contains(target));
                    };
                    const applyVV = () => {
                        const h = Math.max(0, Math.round(vv.height || 0));
                        if (h) document.documentElement.style.setProperty('--ios-vv-height', `${h}px`);
                        document.documentElement.style.setProperty('--ios-vv-offset-top', `${Math.max(0, Math.round(vv.offsetTop || 0))}px`);
                    };
                    const onFocusIn = (e) => {
                        if (!shouldAffect(e.target)) return;
                        document.body.classList.add('ios-kb-open');
                        applyVV();
                        vv.addEventListener('resize', applyVV);
                        vv.addEventListener('scroll', applyVV);
                    };
                    const onFocusOut = (e) => {
                        if (!shouldAffect(e.target)) return;
                        setTimeout(() => {
                            if (loginScreen && loginScreen.contains(document.activeElement)) return;
                            document.body.classList.remove('ios-kb-open');
                            vv.removeEventListener('resize', applyVV);
                            vv.removeEventListener('scroll', applyVV);
                        }, 50);
                    };
                    applyVV();
                    vv.addEventListener('resize', applyVV);
                    window.addEventListener('orientationchange', applyVV);
                    document.addEventListener('focusin', onFocusIn, true);
                    document.addEventListener('focusout', onFocusOut, true);
                }
            } catch (_) {}

  // Asegurar que la pantalla de login se muestre al cargar (o restaurar sesión si existe)
  if (currentUser) {
      // Sesión restaurada tras recarga de iOS/Safari — mostrar POS directamente
      document.getElementById('sidebar').classList.remove('hidden');
      showScreen('pos-screen');
      try { updateCashRegisterUI(); } catch (_) {}
      try { updateRoleBadges(); } catch (_) {}
      try { updateEmployeeSelect(); } catch (_) {}
      try { checkAdminFeatures(); } catch (_) {}
      try { checkLowStockBadge(); } catch (_) {}
      if (window.navigator.onLine) {
          try { syncFetchProductsAndReplace(); } catch (_) {}
          try { syncFetchEmployees(); } catch (_) {}
      }
  } else {
      showScreen('login-screen');
      document.getElementById('sidebar').classList.add('hidden');
  }
  applyBrandName();
  // Aplicar configuración visual inicial
  try { updateSettingsUI(); } catch (_) {}
  try { applyAppearanceSettings(); } catch (_) {}
            
            // Establecer fechas por defecto
            const today = new Date();
            const lastWeek = new Date();
            lastWeek.setDate(today.getDate() - 7);

            // iOS touch fallback: asegurar navegación con touchend en botones del sidebar
            try {
                // Implementación robusta para detectar scroll vs click
                // Solo activamos si NO se ha movido el dedo significativamente
                
                let startY = 0;
                let isScrolling = false;
                let lastSidebarScrollAt = 0;
                let lastSidebarTouchEndAt = 0;
                const sidebar = document.getElementById('sidebar');
                
                if (sidebar) {
                    sidebar.addEventListener('touchstart', (e) => {
                        startY = e.touches[0].clientY;
                        isScrolling = false;
                    }, { passive: true });
                    
                    sidebar.addEventListener('touchmove', (e) => {
                        if (Math.abs(e.touches[0].clientY - startY) > 6) {
                            isScrolling = true;
                        }
                    }, { passive: true });

                    sidebar.addEventListener('scroll', () => { lastSidebarScrollAt = Date.now(); }, { passive: true });
                }

                const handleTap = (screenOrAction) => {
                    if (isScrolling) return; // Ignorar si fue un scroll
                    closeMobileMenu();
                    const now = Date.now();
                    lastSidebarTouchEndAt = now;
                    if (now - lastSidebarScrollAt < 80) return;
                    setTimeout(() => {
                        if (typeof screenOrAction === 'function') {
                            screenOrAction();
                        } else {
                            showScreen(screenOrAction);
                        }
                    }, 0);
                };

                const ua = navigator.userAgent || '';
                const isIOS = /iPhone|iPad|iPod/i.test(ua);
                const isCoarse = (() => { try { return window.matchMedia('(pointer: coarse)').matches; } catch(_) { return /Mobi|Android|iPad|iPhone/i.test(ua); } })();
                
                if (isIOS || isCoarse) {
                    const map = [
                        { id: 'pos-btn', screen: 'pos-screen' },
                        { id: 'inventory-btn', screen: 'inventory-screen' },
                        { id: 'cash-control-btn', screen: 'cash-control-screen' },
                        { id: 'staff-btn', screen: 'staff-screen' },
                        { id: 'utilities-btn', screen: 'utilities-screen' },
                        { id: 'settings-btn', screen: 'settings-screen' }
                    ];
                    
                    map.forEach(({ id, screen }) => {
                        const el = document.getElementById(id);
                        if (el) {
                            try { el.onclick = null; } catch (_) {}
                            ['touchend'].forEach(evt => {
                                el.addEventListener(evt, function(e) {
                                    try { e.preventDefault(); e.stopPropagation(); } catch(_) {}
                                    if (isScrolling) return; 
                                    lastSidebarTouchEndAt = Date.now();
                                    if (Date.now() - lastSidebarScrollAt < 80) return;
                                    
                                    // Comprobación de límites: verificar si el dedo sigue dentro del botón
                                    const touch = e.changedTouches[0];
                                    const rect = el.getBoundingClientRect();
                                    const isInside = (
                                        touch.clientX >= rect.left &&
                                        touch.clientX <= rect.right &&
                                        touch.clientY >= rect.top &&
                                        touch.clientY <= rect.bottom
                                    );
                                    
                                    if (!isInside) return; // El usuario deslizó el dedo fuera del botón

                                    handleTap(screen);
                                }, { passive: false });
                            });
                        }
                    });

                    const logoutBtn = document.getElementById('logout-btn');
                    if (logoutBtn) {
                        try { logoutBtn.onclick = null; } catch (_) {}
                        ['touchend'].forEach(evt => {
                            logoutBtn.addEventListener(evt, function(e) {
                                try { e.preventDefault(); e.stopPropagation(); } catch(_) {}
                                if (isScrolling) return;
                                lastSidebarTouchEndAt = Date.now();
                                if (Date.now() - lastSidebarScrollAt < 80) return;

                                // Comprobación de límites para botón de salir
                                const touch = e.changedTouches[0];
                                const rect = logoutBtn.getBoundingClientRect();
                                const isInside = (
                                    touch.clientX >= rect.left &&
                                    touch.clientX <= rect.right &&
                                    touch.clientY >= rect.top &&
                                    touch.clientY <= rect.bottom
                                );
                                
                                if (!isInside) return;

                                handleTap(logout);
                            }, { passive: false });
                        });
                    }

                    if (sidebar && !sidebar.__blockGhostClick) {
                        sidebar.__blockGhostClick = true;
                        sidebar.addEventListener('click', (e) => {
                            if (Date.now() - lastSidebarTouchEndAt < 800) {
                                try { e.preventDefault(); e.stopPropagation(); } catch (_) {}
                            }
                        }, { capture: true });
                    }
                }
            } catch(_) {}

            // Delegación universal: capturar interacciones en el contenedor del sidebar
            try {
                const sidebar = document.getElementById('sidebar');
                if (sidebar) {
                    const navMap = {
                        'pos-btn': 'pos-screen',
                        'inventory-btn': 'inventory-screen',
                        'cash-control-btn': 'cash-control-screen',
                        'staff-btn': 'staff-screen',
                        'utilities-btn': 'utilities-screen',
                        'settings-btn': 'settings-screen'
                    };
                    
                    // Variables para control de scroll en delegación
                    let touchStartY = 0;
                    let isDelegatedScrolling = false;
                    let lastSidebarScrollAt = 0;
                    let lastTouchEndAt = 0;

                    sidebar.addEventListener('touchstart', (e) => {
                        touchStartY = e.touches[0].clientY;
                        isDelegatedScrolling = false;
                    }, { passive: true });

                    sidebar.addEventListener('touchmove', (e) => {
                         if (Math.abs(e.touches[0].clientY - touchStartY) > 6) {
                            isDelegatedScrolling = true;
                         }
                    }, { passive: true });

                    sidebar.addEventListener('scroll', () => { lastSidebarScrollAt = Date.now(); }, { passive: true });

                    const handler = (e) => {
                        // Si se detectó scroll, ignorar el evento final
                        if (isDelegatedScrolling && (e.type === 'touchend' || e.type === 'pointerup')) {
                            try { e.preventDefault(); e.stopPropagation(); } catch(_) {}
                            return;
                        }
                        if (Date.now() - lastSidebarScrollAt < 80) {
                            try { e.preventDefault(); e.stopPropagation(); } catch(_) {}
                            return;
                        }
                        
                        // Si es touchend, verificar también límites si es posible, pero la delegación es más compleja.
                        // Confiamos en isDelegatedScrolling para la delegación general.

                        let target = e.target;
                        while (target && target !== sidebar && !navMap[target.id] && target.tagName !== 'BUTTON') {
                            target = target.parentElement;
                        }
                        const id = target && target.id;
                        const screen = navMap[id];
                        if (screen) {
                            // Para delegación, si es touchend, verificar límites aproximados si el target es el botón
                            if (e.type === 'touchend') {
                                lastTouchEndAt = Date.now();
                                const touch = e.changedTouches[0];
                                const rect = target.getBoundingClientRect();
                                const isInside = (
                                    touch.clientX >= rect.left &&
                                    touch.clientX <= rect.right &&
                                    touch.clientY >= rect.top &&
                                    touch.clientY <= rect.bottom
                                );
                                if (!isInside) return;
                            }

                            try { e.preventDefault(); e.stopPropagation(); } catch(_) {}
                            closeMobileMenu();
                            setTimeout(() => { showScreen(screen); }, 0);
                        }
                    };
                    
                    sidebar.addEventListener('touchend', handler, { passive: false });
                    sidebar.addEventListener('click', (e) => {
                        if (Date.now() - lastTouchEndAt < 800) {
                            try { e.preventDefault(); e.stopPropagation(); } catch(_) {}
                            return;
                        }
                        if (!isDelegatedScrolling) return;
                        try { e.preventDefault(); e.stopPropagation(); } catch(_) {}
                    }, { passive: false, capture: true });
                }
            } catch(_) {}

            try {
                const overlay = document.getElementById('mobile-overlay');
                if (overlay && !overlay.__tapGuardInstalled) {
                    overlay.__tapGuardInstalled = true;
                    let sx = 0, sy = 0, moved = false, lastOverlayMoveAt = 0;
                    overlay.addEventListener('touchstart', (e) => {
                        const t = e.touches && e.touches[0];
                        if (!t) return;
                        sx = t.clientX;
                        sy = t.clientY;
                        moved = false;
                        lastOverlayMoveAt = 0;
                    }, { passive: true });
                    overlay.addEventListener('touchmove', (e) => {
                        const t = e.touches && e.touches[0];
                        if (!t) return;
                        if (Math.abs(t.clientX - sx) > 6 || Math.abs(t.clientY - sy) > 6) {
                            moved = true;
                            lastOverlayMoveAt = Date.now();
                        }
                    }, { passive: true });
                    overlay.addEventListener('touchend', (e) => {
                        if (moved || (Date.now() - lastOverlayMoveAt < 250)) {
                            try { e.preventDefault(); e.stopPropagation(); } catch(_) {}
                            return;
                        }
                        try { e.preventDefault(); e.stopPropagation(); } catch(_) {}
                        closeMobileMenu();
                    }, { passive: false });
                    overlay.addEventListener('click', (e) => {
                        try { e.preventDefault(); e.stopPropagation(); } catch(_) {}
                        closeMobileMenu();
                    }, { passive: false });
                }
            } catch(_) {}
            
            document.getElementById('report-end-date').value = today.toISOString().split('T')[0];
            document.getElementById('report-start-date').value = lastWeek.toISOString().split('T')[0];
            document.getElementById('metrics-end-date').value = today.toISOString().split('T')[0];
            document.getElementById('metrics-start-date').value = lastWeek.toISOString().split('T')[0];
            document.getElementById('movement-end-date').value = today.toISOString().split('T')[0];
            document.getElementById('movement-start-date').value = lastWeek.toISOString().split('T')[0];
            
            // Prefijar fechas de utilidades al cargar para evitar vacío en iPhone
            ensureDefaultUtilityDates();
            
            // Event listeners
            document.getElementById('product-search').addEventListener('keypress', function(e) {
                if (e.key === 'Enter') {
                    const code = this.value.trim();
                    const product = products.find(p => p.code === code);
                    if (product) {
                        addProductToCart(product.code);
                        this.value = '';
                    }
                }
            });
            
            document.getElementById('customer-search').addEventListener('input', searchCustomers);
            const moneyFormatInput = (input) => {
                const digits = (input.value || '').replace(/[^0-9]/g, '');
                input.value = digits ? digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.') : '';
            };
            const cashEl = document.getElementById('cash-amount');
            if (cashEl) {
                cashEl.addEventListener('input', function(){ moneyFormatInput(this); updateChangeAmount(); });
            }
            ['mixed-cash-amount','mixed-nequi-amount','transfer-amount','discount-amount-input','code-price','initial-cash','final-cash','new-product-price','new-product-arrival-price','expense-amount','supplier-amount'].forEach(id => {
                const el = document.getElementById(id);
                if (!el) return;
                el.addEventListener('input', function(){
                    moneyFormatInput(this);
                    if (id === 'mixed-cash-amount' || id === 'mixed-nequi-amount') updateMixedAmounts();
                    else if (id === 'transfer-amount') updateTransferAmount();
                    else if (id === 'initial-cash') { /* no live calc */ }
                    else if (id === 'final-cash') { /* no live calc */ }
                });
            });
            
            // Actualizar reloj en tiempo real
            setInterval(updateCurrentTime, 1000);
            updateCurrentTime();
            
            // La pantalla de login ya se mostró anteriormente en esta inicialización

            // ==== Mejoras de inputs (Nuevo Producto) ====
            const priceInput = document.getElementById('new-product-price');
            const stockInput = document.getElementById('new-product-stock');
            const codeInput = document.getElementById('new-product-code');

            // Formato: limpiar al enfocar, formatear con miles al salir (estilo es-CO)
            if (priceInput) {
                priceInput.addEventListener('focus', function() {
                    const val = parsePriceInput(this.value || '');
                    if (!isNaN(val)) {
                        // Mostrar número simple para edición
                        this.value = String(val).replace('.', ',');
                    }
                });
                priceInput.addEventListener('blur', function() {
                    const val = parsePriceInput(this.value || '');
                    if (!isNaN(val)) {
                        const hasDecimals = !Number.isInteger(val);
                        this.value = new Intl.NumberFormat('es-CO', {
                            useGrouping: true,
                            minimumFractionDigits: hasDecimals ? 2 : 0,
                            maximumFractionDigits: 2
                        }).format(val);
                    }
                });
            }

            // Stock: comportamiento según unidad (unidades entero, kg con decimales)
            const stockUnitSelect = document.getElementById('new-product-stock-unit');
            if (stockInput && stockUnitSelect) {
                // Inicializar step y placeholder
                const applyUnitBehavior = () => {
                    const unit = stockUnitSelect.value;
                    stockInput.step = unit === 'kg' ? '0.001' : '1';
                    stockInput.placeholder = unit === 'kg' ? 'Kilogramos (acepta gramos)' : 'Cantidad en stock';
                    if (unit === 'kg') {
                        // Iniciar en 0.000 y buffer de dígitos de gramos
                        stockInput.dataset.gramsDigits = stockInput.dataset.gramsDigits || '';
                        if (!stockInput.value) {
                            stockInput.value = '0.000';
                        }
                    } else {
                        // Limpiar buffer al pasar a unidades
                        stockInput.dataset.gramsDigits = '';
                    }
                };
                applyUnitBehavior();

                stockUnitSelect.addEventListener('change', () => {
                    applyUnitBehavior();
                    // Normalizar el valor actual al cambiar unidad
                    stockInput.dispatchEvent(new Event('blur'));
                });

                stockInput.addEventListener('input', function(e) {
                    const unit = stockUnitSelect.value;
                    if (unit === 'kg') {
                        // Buffer de dígitos de gramos (dataset)
                        let digits = this.dataset.gramsDigits || '';
                        const type = e.inputType || '';
                        const data = (e.data || '').replace(/\D/g, '');
                        if (type === 'insertText' || type === 'insertFromPaste') {
                            digits += data;
                        } else if (type === 'deleteContentBackward') {
                            digits = digits.slice(0, -1);
                        } else if (type === 'deleteContentForward') {
                            // poco común en inputs simples; ignorar
                        } else if (!type) {
                            // Fallback: reconstruir desde valor si no tenemos tipo
                            digits = (this.value || '').replace(/\D/g, '');
                        }
                        // Formatear a kg con 3 decimales
                        let formatted = '0.000';
                        if (digits.length === 0) {
                            formatted = '0.000';
                        } else if (digits.length <= 3) {
                            const padded = digits.padStart(3, '0');
                            formatted = `0.${padded}`;
                        } else {
                            const intPart = digits.slice(0, -3);
                            const decPart = digits.slice(-3);
                            formatted = `${intPart}.${decPart}`;
                        }
                        this.dataset.gramsDigits = digits;
                        this.value = formatted;
                    } else {
                        // Unidades: solo enteros
                        let v = (this.value || '');
                        this.value = v.replace(/[^0-9]/g, '');
                    }
                });
                stockInput.addEventListener('blur', function() {
                    const unit = stockUnitSelect.value;
                    if (unit === 'kg') {
                        let raw = (this.value || '').trim();
                        raw = raw.replace(',', '.');
                        // Si es solo dígitos (sin punto), interpretamos como gramos
                        const isDigitsOnly = /^[0-9]+$/.test(raw);
                        let num;
                        if (isDigitsOnly) {
                            const grams = parseInt(raw, 10);
                            num = isNaN(grams) || grams < 0 ? 0 : (grams / 1000);
                        } else {
                            num = parseFloat(raw);
                            if (isNaN(num) || num < 0) num = 0;
                        }
                        // Limitar a 3 decimales para kg
                        this.value = Number(num).toFixed(3);
                    } else {
                        const num = parseInt(this.value || '0', 10);
                        this.value = isNaN(num) || num < 0 ? '0' : String(num);
                    }
                });
            } else if (stockInput) {
                // Fallback si no existe selector de unidad: enteros
                stockInput.addEventListener('input', function() {
                    const cleaned = (this.value || '').replace(/[^0-9]/g, '');
                    this.value = cleaned;
                });
                stockInput.addEventListener('blur', function() {
                    const num = parseInt(this.value || '0', 10);
                    this.value = isNaN(num) || num < 0 ? '0' : String(num);
                });
            }

            // Código: eliminar espacios y guiones mientras se escribe
            if (codeInput) {
                codeInput.addEventListener('input', function() {
                    this.value = (this.value || '').replace(/[\s-]+/g, '');
                });
            }
        });

/* --- extracted from index.html inline scripts --- */

/* ========== INICIALIZACIÓN FIREBASE ========== */
        /* Firebase se inicializa automáticamente en app.js */

        /* ========== UTIL: formatea moneda según configuración ========== */
        // Nota: Se utiliza settings.currency y currencyFormats definidos al inicio.
        // Si la moneda no es COP, se convierte desde COP usando settings.exchangeRate.
        // Para soportar otras monedas (USD, EUR, MXN, BRL), ajuste settings.exchangeRate a COP por unidad.
        function formatCurrency(amount, currencyOverride) {
            const currency = currencyOverride || settings.currency;
            const fmt = currencyFormats[currency] || currencyFormats['COP'];
            // Convertir desde base COP cuando se formatea a otra moneda
            let valueToFormat = Number(amount) || 0;
            if (currency !== 'COP' && settings.exchangeRate) {
                valueToFormat = valueToFormat / Number(settings.exchangeRate);
            }
            return new Intl.NumberFormat(fmt.locale, fmt.options).format(valueToFormat);
        }

        /* ========== CONSULTAS A FIREBASE ========== */
        /* Devuelven promesas que resuelven arrays/objetos con los datos necesarios */

        /* Convierte date strings / timestamps: */
        function toISODateString(d) {
            // recibe Date o string
            const dt = (d instanceof Date) ? d : new Date(d);
            return dt.toISOString();
        }

        /* Rango de fechas inclusivo (startDate y endDate deben ser Date objects) */
        function fetchSalesByRange(startDate, endDate) {
            // Usar la API del servidor si está disponible (Sincronización Server-Side)
            if (window.USE_API) {
                const startStr = startDate.toISOString();
                const endStr = endDate.toISOString();
                const accId = window.POS_ACCOUNT_ID || localStorage.getItem('account_id') || 'default';
                const storeParam = (window.currentUser && window.currentUser.store) || 'principal';
                const url = `${window.API_BASE || '/api'}/sales?start=${encodeURIComponent(startStr)}&end=${encodeURIComponent(endStr)}&store=${encodeURIComponent(storeParam)}`;
                
                return fetch(url, {
                    headers: {
                        'Authorization': window.TOKEN ? `Bearer ${window.TOKEN}` : '',
                        'X-Account-ID': accId
                    }
                })
                .then(res => {
                    if (!res.ok) throw new Error(`Error ${res.status}: ${res.statusText}`);
                    return res.json();
                })
                .then(data => {
                    // Mapear formato servidor a formato local
                    return data.map(s => ({
                        id: s.id,
                        date: s.date,
                        total: Number(s.total),
                        invoice_number: s.invoice_number,
                        invoiceNumber: (s.invoice_number !== undefined && s.invoice_number !== null) ? String(s.invoice_number) : undefined,
                        user: s.cashier_user,
                        cashier: s.cashier_name || s.cashier_user || 'desconocido',
                        paymentMethod: s.payment_method,
                        payments: Array.isArray(s.payments) ? s.payments.map(p => ({
                            method: p.method,
                            amount: Number(p.amount) || 0
                        })) : [],
                        store: s.store,
                        items: (s.items || []).map(it => {
                            // Buscar por product_id o por sku (código local)
                            const p = products.find(prod => prod.id == it.product_id)
                                   || products.find(prod => prod.code === it.sku);
                            // Priorizar: nombre del servidor → nombre local por ID → nombre local por SKU → SKU → ID
                            const itemName = it.product_name || (p ? p.name : (it.sku || `Item #${it.product_id}`));
                            // Usar exactamente el costo que guardó el servidor
                            const effectiveCost = Number(it.cost) || 0;
                            return {
                                id: it.product_id,
                                productId: it.product_id,
                                code: it.sku,
                                name: itemName,
                                quantity: Number(it.qty),
                                qty: Number(it.qty), // Compatibilidad con calculateSalesSummary
                                price: Number(it.price),
                                cost: effectiveCost,
                                total: Number(it.qty) * Number(it.price)
                            };
                        })
                    }));
                })
                .catch(err => {
                    console.error('API fetch error:', err);
                    showToast('error', 'Error de servidor', `No se pudieron descargar los reportes: ${err.message}`);
                    throw err; 
                });
            }

            // Usar la función de Firebase si está disponible, sino usar datos locales
            if (window.FirebasePOS && window.FirebasePOS.getSalesByDateRange) {
                return window.FirebasePOS.getSalesByDateRange(startDate, endDate);
            }
            
            // Fallback a datos locales
            return new Promise((resolve) => {
                const res = sales.filter(sale => {
                    const date = new Date(sale.date);
                    return date >= startDate && date <= endDate;
                });
                resolve(res);
            });
        }

        function fetchExpensesByRange(startDate, endDate) {
            // Sincronización Server-Side
            if (window.USE_API) {
                const startStr = startDate.toISOString();
                const endStr = endDate.toISOString();
                const accId = window.POS_ACCOUNT_ID || localStorage.getItem('account_id') || 'default';
                const url = `${window.API_BASE || '/api'}/expenses?start=${encodeURIComponent(startStr)}&end=${encodeURIComponent(endStr)}`;
                
                return fetch(url, {
                    headers: {
                        'Authorization': window.TOKEN ? `Bearer ${window.TOKEN}` : '',
                        'X-Account-ID': accId
                    }
                })
                .then(res => {
                    if (!res.ok) throw new Error('Failed to fetch expenses');
                    return res.json();
                })
                .then(data => {
                    return data.map(e => ({
                        ...e,
                        amount: Number(e.amount)
                    }));
                })
                .catch(err => {
                    console.error('API fetch expenses error:', err);
                    return [];
                });
            }

            // Usar la función de Firebase si está disponible, sino usar datos locales
            if (window.FirebasePOS && window.FirebasePOS.getExpensesByDateRange) {
                return window.FirebasePOS.getExpensesByDateRange(startDate, endDate);
            }
            
            // Fallback a datos locales
            return new Promise((resolve) => {
                const res = expenses.filter(expense => {
                    const date = new Date(expense.date);
                    return date >= startDate && date <= endDate;
                });
                resolve(res);
            });
        }

        function fetchInventoryAll() {
            // Sincronización Server-Side
            if (window.USE_API) {
                const accId = window.POS_ACCOUNT_ID || localStorage.getItem('account_id') || 'default';
                const url = `${window.API_BASE || '/api'}/products`;
                
                return fetch(url, {
                    headers: {
                        'Authorization': window.TOKEN ? `Bearer ${window.TOKEN}` : '',
                        'X-Account-ID': accId
                    }
                })
                .then(res => {
                    if (!res.ok) throw new Error('Failed to fetch products');
                    return res.json();
                })
                .then(data => {
                    // Actualizar memoria local para consistencia inmediata en otras funciones
                    products = data.map(p => ({
                        ...p,
                        stock: Number(p.stock),
                        price: Number(p.price),
                        cost: Number(p.cost)
                    }));
                    return products;
                })
                .catch(err => {
                    console.error('API fetch inventory error:', err);
                    // Si falla inventario, usar local, pero al menos intentamos server primero
                    return products;
                });
            }

            // Usar la función de Firebase si está disponible, sino usar datos locales
            if (window.FirebasePOS && window.FirebasePOS.getAllProducts) {
                return window.FirebasePOS.getAllProducts();
            }
            
            // Fallback a datos locales
            return new Promise((resolve) => {
                resolve(products);
            });
        }

        

        /* ========== CÁLCULOS ======== */
        function getEffectiveQtyForReportItem(item) {
            const mode = item && item.unitMode ? item.unitMode : 'unit';
            let effQty = Number(item && (item.qty ?? item.quantity) || 0);
            if (mode === 'kg') effQty = Number(item && item.weightKg || 0);
            if (mode === 'g') effQty = (Number(item && item.weightGrams || 0) || 0) / 1000;
            return Number.isFinite(effQty) ? effQty : 0;
        }

        function inferSaleDiscountAmount(sale, itemsArr) {
            const itemsBaseTotal = itemsArr.reduce((sum, item) => {
                const qty = getEffectiveQtyForReportItem(item);
                const price = Number(item && item.price || 0) || 0;
                return sum + (price * qty);
            }, 0);

            let discount = Number(sale && sale.discount || 0) || 0;
            if (!(discount > 0)) {
                const saleTotal = Number(sale && sale.total || 0) || 0;
                const ivaPct = (settings && settings.ivaEnabled) ? (Number(settings.ivaPercentage) || 0) : 0;
                const divisor = (ivaPct > 0) ? (1 + (ivaPct / 100)) : 1;
                const estimatedPreTaxTotal = divisor > 0 ? (saleTotal / divisor) : saleTotal;
                const inferred = itemsBaseTotal - estimatedPreTaxTotal;
                if (inferred > 0.0001) discount = inferred;
            }

            return { itemsBaseTotal, discount };
        }

        function computeEffectiveLineTotalsForSale(sale, itemsArr) {
            const { itemsBaseTotal, discount } = inferSaleDiscountAmount(sale, itemsArr);
            const allocFactor = (itemsBaseTotal > 0 && discount > 0) ? (discount / itemsBaseTotal) : 0;
            return itemsArr.map(item => {
                const qty = getEffectiveQtyForReportItem(item);
                const price = Number(item && item.price || 0) || 0;
                const cost = Number(item && item.cost || 0) || 0;
                const baseLineTotal = price * qty;
                const discountShare = allocFactor > 0 ? (baseLineTotal * allocFactor) : 0;
                const lineTotal = baseLineTotal - discountShare;
                const unitPrice = qty > 0 ? (lineTotal / qty) : price;
                const lineCost = cost * qty;
                const lineProfit = lineTotal - lineCost;
                return { item, qty, unitPrice, lineTotal, lineCost, lineProfit };
            });
        }

        function calculateSalesSummary(sales) {
            const summary = {
                totalSales: 0,
                totalCost: 0,
                totalProfit: 0,
                count: sales.length,
                byPaymentMethod: {},
                byProduct: {}, // productId -> {name, qty, revenue, cost}
                byCashier: {}
            };

            sales.forEach(sale => {
                const total = Number(sale.total) || 0;
                summary.totalSales += total;

                const normalize = (m) => {
                    const s = String(m || '').toLowerCase().trim();
                    if (s === 'efectivo') return 'cash';
                    if (s === 'tarjeta') return 'card';
                    if (s === 'transferencia') return 'transfer';
                    if (s === 'mixto') return 'mixed';
                    return s;
                };
                const addPM = (method, amount) => {
                    const key = String(method || '').toLowerCase().trim();
                    const amt = Number(amount) || 0;
                    if (!key || !(amt > 0)) return;
                    summary.byPaymentMethod[key] = (summary.byPaymentMethod[key] || 0) + amt;
                };
                const getPaymentParts = () => {
                    const parts = [];
                    const payments = Array.isArray(sale && sale.payments) ? sale.payments : null;
                    if (payments && payments.length) {
                        payments.forEach(p => {
                            if (!p) return;
                            parts.push({ method: p.method, amount: Number(p.amount) || 0 });
                        });
                        return parts;
                    }
                    const methodRaw = sale && (sale.paymentMethod || sale.payment_method);
                    const m = normalize(methodRaw);
                    const b = sale && sale.paymentBreakdown ? sale.paymentBreakdown : null;
                    if (b && typeof b === 'object') {
                        if (m === 'transfer') {
                            parts.push({ method: b.app || 'transfer_unspecified', amount: Number(b.transfer) || 0 });
                            return parts;
                        }
                        if (m === 'credito') {
                            parts.push({ method: b.app || 'credito_unspecified', amount: Number(b.credit) || 0 });
                            return parts;
                        }
                        if (m === 'mixed') {
                            if ((Number(b.cash) || 0) > 0) parts.push({ method: 'cash', amount: Number(b.cash) || 0 });
                            if ((Number(b.digital) || 0) > 0) parts.push({ method: b.app || 'transfer_unspecified', amount: Number(b.digital) || 0 });
                            return parts;
                        }
                    }
                    if (m === 'transfer') return [{ method: 'transfer_unspecified', amount: total }];
                    if (m === 'credito') return [{ method: 'credito_unspecified', amount: total }];
                    return [{ method: m || 'otro', amount: total }];
                };

                const parts = getPaymentParts();
                parts.forEach(p => addPM(p.method, p.amount));

                // por cajero
                const cashier = sale.cashier || 'desconocido';
                summary.byCashier[cashier] = (summary.byCashier[cashier] || 0) + total;

                // items
                if (sale.items) {
                    const itemsArr = Object.values(sale.items);
                    const lines = computeEffectiveLineTotalsForSale(sale, itemsArr);
                    lines.forEach(({ item, qty, lineTotal, lineCost }) => {
                        const pid = item.productId || item.product_id || item.id || item.code || item.sku || item.name;
                        const name = item.name || item.product_name || item.productName || 'Producto';
                        if (!summary.byProduct[pid]) summary.byProduct[pid] = { name, qty: 0, revenue: 0, cost: 0 };
                        summary.byProduct[pid].qty += qty;
                        summary.byProduct[pid].revenue += lineTotal;
                        summary.byProduct[pid].cost += lineCost;
                        summary.totalCost += lineCost;
                    });
                }
            });

            summary.totalProfit = summary.totalSales - summary.totalCost;
            return summary;
        }

        /* ========== GRÁFICOS: convertir canvas a imagen (dataURL) ========== */
        async function canvasToImageDataURL(canvas) {
            return canvas.toDataURL('image/png', 1.0);
        }

        /* ========== GENERACIÓN DE PDF ========= */
        async function generatePDFReport(type, startDate, endDate, options = { currency: 'COP' }) {
            // type: 'daily'|'weekly'|'monthly'|'custom'
            // startDate, endDate: Date objects
            const sales = await fetchSalesByRange(startDate, endDate);
            const expenses = await fetchExpensesByRange(startDate, endDate);
            const inventory = await fetchInventoryAll();
            const customers = await fetchCustomersAll();

            const salesSummary = calculateSalesSummary(sales);

            // Datos clave
            const totalSales = salesSummary.totalSales || 0;
            const totalProfit = salesSummary.totalProfit || 0;
            const totalExpenses = expenses.reduce((s,e) => s + (Number(e.amount)||0), 0);
            const netProfit = totalProfit - totalExpenses;

            // Top productos vendidos
            const productsArr = Object.values(salesSummary.byProduct);
            productsArr.sort((a,b) => b.qty - a.qty);
            const topProducts = productsArr.slice(0, 10);

            // Productos estancados: stock alto y ventas 0 en el rango
            const inventoryMap = {};
            inventory.forEach(p => inventoryMap[p.id] = p);
            const soldProductIds = new Set(Object.keys(salesSummary.byProduct));
            const stalled = inventory.filter(p => (!soldProductIds.has(p.id) || (salesSummary.byProduct[p.id] && salesSummary.byProduct[p.id].qty <= 1)) && (p.stock && p.stock > 0))
                                   .sort((a,b) => b.stock - a.stock)
                                   .slice(0, 10);

            // Caja: obtener datos de caja registradora
            let cashEntries = [];
            if (window.FirebasePOS && window.FirebasePOS.getCashRegisterByDate) {
                // Obtener cajas por cada día en el rango
                const currentDate = new Date(startDate);
                while (currentDate <= endDate) {
                    const cashEntry = await window.FirebasePOS.getCashRegisterByDate(currentDate);
                    if (cashEntry) {
                        cashEntries.push(cashEntry);
                    }
                    currentDate.setDate(currentDate.getDate() + 1);
                }
            } else {
                // Fallback a datos locales: usar historial de caja
                cashEntries = (Array.isArray(cashHistory) ? cashHistory : []).filter(entry => {
                    const date = new Date(entry.date);
                    return date >= startDate && date <= endDate;
                });
            }

            // Generar gráficos en DOM temporal:
            const container = document.createElement('div');
            container.style.position = 'fixed';
            container.style.left = '-9999px';
            container.style.top = '-9999px';
            document.body.appendChild(container);

            // 1) Grafica ventas por dia (para rango)
            const salesByDay = {};
            sales.forEach(sale => {
                const d = new Date(sale.date);
                const key = d.toISOString().slice(0,10);
                salesByDay[key] = (salesByDay[key] || 0) + (Number(sale.total) || 0);
            });
            const labels = Object.keys(salesByDay).sort();
            const dataValues = labels.map(l => salesByDay[l]);

            const canvas1 = document.createElement('canvas');
            canvas1.width = 800; canvas1.height = 300;
            container.appendChild(canvas1);
            const ctx1 = canvas1.getContext('2d');
            const salesChart = new Chart(ctx1, {
                type: 'line',
                data: {
                    labels,
                    datasets: [{ label: 'Ventas', data: dataValues, fill: true, tension:0.3 }]
                },
                options: { responsive: false, maintainAspectRatio: false }
            });

            // 2) Distribución por método de pago
            const pmKeys = Object.keys(salesSummary.byPaymentMethod);
            const pmLabels = pmKeys.map(k => formatPaymentMethod(k));
            const pmValues = pmKeys.map(k => salesSummary.byPaymentMethod[k] || 0);
            const canvas2 = document.createElement('canvas'); canvas2.width = 600; canvas2.height = 300;
            container.appendChild(canvas2);
            const ctx2 = canvas2.getContext('2d');
            const pmChart = new Chart(ctx2, {
                type: 'pie',
                data: { labels: pmLabels, datasets: [{ data: pmValues }] },
                options: { responsive: false, maintainAspectRatio: false }
            });

            // Esperar pequeños ticks para que Chart.js dibuje
            await new Promise(res => setTimeout(res, 500));

            const imgSales = await canvasToImageDataURL(canvas1);
            const imgPM = await canvasToImageDataURL(canvas2);

            // Crear PDF con jsPDF
            const { jsPDF } = window.jspdf;
            const doc = new jsPDF('p', 'mm', 'a4');
            const pageWidth = doc.internal.pageSize.getWidth();

            // Encabezado
            doc.setFontSize(14);
            doc.text("TecnologyMaps POS", 14, 16);
            doc.setFontSize(10);
            doc.text(`Reporte: ${type.toUpperCase()}`, 14, 22);
            doc.text(`Período: ${startDate.toLocaleString()} - ${endDate.toLocaleString()}`, 14, 28);
            doc.text(`Generado: ${new Date().toLocaleString()}`, 14, 34);

            // Resumen numérico
            doc.setFontSize(11);
            doc.text("Resumen:", 14, 42);
            doc.setFontSize(10);
            doc.text(`Ventas Totales: ${formatCurrency(totalSales, options.currency)}`, 14, 48);
            doc.text(`Costos Totales: ${formatCurrency(salesSummary.totalCost||0, options.currency)}`, 14, 54);
            doc.text(`Ganancia (ventas - costo): ${formatCurrency(totalProfit, options.currency)}`, 14, 60);
            doc.text(`Gastos: ${formatCurrency(totalExpenses, options.currency)}`, 14, 66);
            doc.text(`Ganancia Neta: ${formatCurrency(netProfit, options.currency)}`, 14, 72);

            // Caja (si hay entries)
            if (cashEntries.length) {
                doc.setFontSize(11);
                doc.text("Cajas registradas:", 14, 80);
                let y = 86;
                cashEntries.forEach(c => {
                    const line = `Fecha: ${new Date(c.date).toLocaleString()} | Inicial: ${formatCurrency(c.initialCash||0, options.currency)} | Ventas en efectivo: ${formatCurrency(c.cashSales||0, options.currency)} | Gastos: ${formatCurrency(c.expenses||0, options.currency)} | Contado: ${formatCurrency(c.countedCash||0, options.currency)}`;
                    doc.setFontSize(9);
                    doc.text(line, 14, y);
                    y += 6;
                    if (y > 250) { doc.addPage(); y = 20; }
                });
            }

            // Imagen: ventas por día
            doc.addPage();
            doc.setFontSize(12);
            doc.text("Ventas por día", 14, 16);
            const imgProps1 = doc.getImageProperties(imgSales);
            const imgWidth1 = pageWidth - 28;
            const imgHeight1 = (imgProps1.height * imgWidth1) / imgProps1.width;
            doc.addImage(imgSales, 'PNG', 14, 20, imgWidth1, imgHeight1);

            // Imagen: distribucion por método de pago
            doc.addPage();
            doc.text("Distribución por método de pago", 14, 16);
            const imgProps2 = doc.getImageProperties(imgPM);
            const imgWidth2 = pageWidth - 28;
            const imgHeight2 = (imgProps2.height * imgWidth2) / imgProps2.width;
            doc.addImage(imgPM, 'PNG', 14, 20, imgWidth2, imgHeight2);

            // Tabla: Top productos
            doc.addPage();
            doc.text("Top productos", 14, 16);
            const topTable = topProducts.map((p, i) => [i+1, p.name || 'N/A', String(p.qty), formatCurrency(p.revenue||0, options.currency), formatCurrency(p.cost||0, options.currency)]);
            doc.autoTable({
                head: [['#', 'Producto', 'Cantidad', 'Ingresos', 'Costo']],
                body: topTable,
                startY: 22,
                styles: { fontSize: 9 },
                margin: { left: 14, right: 14 },
                theme: 'grid'
            });

            // Tabla: Productos estancados / baja rotación
            doc.addPage();
            doc.text("Productos estancados / sin rotación", 14, 16);
            const stalledTable = stalled.map((p, idx) => [idx+1, p.name || p.id, p.stock || 0, p.category || '']);
            doc.autoTable({
                head: [['#', 'Producto', 'Stock', 'Categoría']],
                body: stalledTable,
                startY: 22,
                styles: { fontSize: 9 },
                margin: { left: 14, right: 14 },
                theme: 'grid'
            });

            // Tabla: Ventas por cajero (si hay)
            doc.addPage();
            doc.text("Ventas por cajero", 14, 16);
            const cashierTable = Object.keys(salesSummary.byCashier).map((c, i) => [i+1, c, formatCurrency(salesSummary.byCashier[c], options.currency)]);
            doc.autoTable({
                head: [['#', 'Cajero', 'Ventas']],
                body: cashierTable,
                startY: 22,
                styles: { fontSize: 9 },
                margin: { left: 14, right: 14 },
                theme: 'grid'
            });

            // Pie: información adicional (gastos por categoría)
            // Preparamos tabla de gastos
            doc.addPage();
            doc.text("Gastos registrados", 14, 16);
            const expenseTable = expenses.map((e, i) => [i+1, e.date ? new Date(e.date).toLocaleDateString() : '-', e.category || '-', e.description || '-', formatCurrency(e.amount||0, options.currency)]);
            doc.autoTable({
                head: [['#', 'Fecha', 'Categoría', 'Descripción', 'Monto']],
                body: expenseTable,
                startY: 22,
                styles: { fontSize: 9 },
                margin: { left: 14, right: 14 },
                theme: 'striped'
            });

            // Pie de pagina / sello
            doc.setFontSize(9);
            doc.text("Generado por TecnologyMaps POS", 14, doc.internal.pageSize.getHeight() - 10);

            // Limpieza del DOM temporal
            document.body.removeChild(container);

            // Descargar archivo con nombre claro
            const filename = `Reporte_${type}_${startDate.toISOString().slice(0,10)}_a_${endDate.toISOString().slice(0,10)}.pdf`;
            doc.save(filename);

            return true;
        }

        /* ========== FUNCIÓN UX: enlazar botones y opciones ======== */
        /* Agrega botones en tu UI que llamen a estas funciones; ejemplo: */
        async function exportDailyReportForToday() {
            const today = new Date();
            const start = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 0,0,0);
            const end = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 23,59,59);
            await generatePDFReport('daily', start, end);
        }

        async function exportWeeklyReportThisWeek() {
            const today = new Date();
            const first = new Date(today.setDate(today.getDate() - today.getDay() + 1)); // lunes
            const start = new Date(first.getFullYear(), first.getMonth(), first.getDate(), 0,0,0);
            const end = new Date(start); end.setDate(start.getDate() + 6); end.setHours(23,59,59);
            await generatePDFReport('weekly', start, end);
        }

        async function exportMonthlyReportThisMonth() {
            const today = new Date();
            const start = new Date(today.getFullYear(), today.getMonth(), 1, 0,0,0);
            const end = new Date(today.getFullYear(), today.getMonth()+1, 0, 23,59,59); // último día del mes
            await generatePDFReport('monthly', start, end);
        }

        async function exportCustomRangeReport() {
            const startDate = document.getElementById('report-start-date').value;
            const endDate = document.getElementById('report-end-date').value;
            
            if (!startDate || !endDate) {
                alert('Por favor selecciona un rango de fechas válido');
                return;
            }
            
            const start = new Date(startDate + 'T00:00:00');
            const end = new Date(endDate + 'T23:59:59');
            
            await generatePDFReport('custom', start, end);
        }

        /* Ejemplo: crea botones en DOM o llama a estas funciones desde los botones de tu UI */
        window.exportDailyReportForToday = exportDailyReportForToday;
        window.exportWeeklyReportThisWeek = exportWeeklyReportThisWeek;
        window.exportMonthlyReportThisMonth = exportMonthlyReportThisMonth;
        window.exportCustomRangeReport = exportCustomRangeReport;

        /* ===== FUNCIONALIDADES DE UTILIDADES (Modal Interno) ===== */
        // Prefijar fechas por defecto para inputs de utilidades al cargar la app
        function ensureDefaultUtilityDates() {
            try {
                const now = new Date();
                const tzOffset = now.getTimezoneOffset();
                const localISODate = new Date(now.getTime() - tzOffset * 60000).toISOString().slice(0, 10);

                const rem = document.getElementById('reminder-date');
                if (rem && !rem.value) rem.value = localISODate;

                const sup = document.getElementById('supplier-due-date');
                if (sup && !sup.value) sup.value = localISODate;

                const vou = document.getElementById('voucher-date');
                if (vou && !vou.value) vou.value = localISODate;

                const attStart = document.getElementById('att-history-start-date');
                const attEnd = document.getElementById('att-history-end-date');
                if (attStart && !attStart.value) {
                    const startDefault = new Date(now);
                    startDefault.setDate(startDefault.getDate() - 7);
                    const startISO = new Date(startDefault.getTime() - tzOffset * 60000).toISOString().slice(0, 10);
                    attStart.value = startISO;
                }
                if (attEnd && !attEnd.value) attEnd.value = localISODate;
            } catch (e) {
                console.warn('No se pudieron establecer fechas por defecto de utilidades en carga:', e);
            }
        }
        const utilityModal = () => document.getElementById('utility-modal');
        const utilityModalBody = () => document.getElementById('utility-modal-body');
        const utilityModalTitle = () => document.getElementById('utility-modal-title');

        function showUtilityPanel(panelKey) {
            if (panelKey === 'cash' || panelKey === 'cash-panel' || panelKey === 'reports' || panelKey === 'reports-panel' || panelKey === 'employees' || panelKey === 'employees-panel') {
                if (!window.hasRole(['admin','super_admin'])) { showToast('error','Acceso denegado','Solo administradores pueden acceder a este panel'); return; }
            }
            const panelId = panelKey.endsWith('-panel') ? panelKey : `${panelKey}-panel`;
            const panel = document.getElementById(panelId);
            const modal = utilityModal();
            const body = utilityModalBody();
            const titleEl = utilityModalTitle();
            if (!panel || !modal || !body) return;

            // Título dinámico
            const titles = {
                'customers-panel': 'Clientes',
                'expenses-panel': 'Gastos',
                'vouchers-panel': 'Vales',
                'reminders-panel': 'Recordatorios de Pago',
                'suppliers-panel': 'Pago a Proveedores',
                'employees-panel': 'Empleados',
                'reports-panel': 'Reportes',
                'invoices-panel': 'Historial de facturas',
                'cash-panel': 'Caja',
                'orders-panel': 'Pedidos',
                'devoluciones-panel': 'Devoluciones'
            };
            if (titleEl) titleEl.textContent = titles[panelId] || 'Panel';

            if (panelId === 'suppliers-panel') {
                try {
                    if (typeof syncFetchSupplierPaymentsFromServer === 'function') {
                        syncFetchSupplierPaymentsFromServer();
                    }
                } catch (_) {}
            }
            if (panelId === 'reminders-panel') {
                try {
                    if (typeof syncFetchPaymentRemindersFromServer === 'function') {
                        syncFetchPaymentRemindersFromServer();
                    }
                } catch (_) {}
            }
            if (panelId === 'orders-panel') {
                try {
                    if (typeof refreshOrdersList === 'function') {
                        refreshOrdersList();
                    }
                } catch (_) {}
            }

            // Guardar contenedor original y mover el panel al modal
            if (!panel.dataset.homeSelector) {
                const parent = panel.parentElement;
                panel.dataset.homeSelector = parent && parent.id ? `#${parent.id}` : '.utilities-panels-container';
            }

            // Limpiar cuerpo y adjuntar panel
            body.innerHTML = '';
            body.appendChild(panel);

            // Mostrar modal
            modal.classList.add('open');
            modal.classList.remove('hidden');
            modal.style.display = 'flex';

            // Scroll automático y enfoque para mejorar UX (Mobile y Desktop)
            try {
                // Bloquear scroll del body principal mientras el modal está abierto
                document.body.classList.add('no-scroll');

                // Asegurar que el modal quede visible sin que el usuario tenga que bajar
                // Desplazamos suavemente la ventana hasta la posición del modal
                setTimeout(() => {
                    try {
                        modal.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    } catch (_) {
                        const container = document.getElementById('utilities-panels-container');
                        if (container) container.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }
                }, 50);

                // Asegurar enfoque y resetear scroll INTERNO del modal
                // Usamos un timeout mayor para asegurar que la animación CSS (0.25s) haya terminado
                // y el layout esté estable.
                setTimeout(() => {
                    // Resetear scroll del contenido del modal al inicio (arriba)
                    body.scrollTop = 0;

                    const dialog = modal.querySelector('.utility-modal-dialog') || modal;
                    if (dialog) {
                        // Dar foco para accesibilidad y prevenir scroll del body
                        dialog.setAttribute('tabindex', '-1');
                        dialog.focus({ preventScroll: true });
                    }
                    
                    // Asegurar que el título sea visible si existe (dentro del modal)
                    if (titleEl) {
                        // No usamos scrollIntoView en el dialog para evitar saltos en la página de fondo
                        // pero aseguramos que el contenido interno empiece arriba.
                    }
                }, 300); // 300ms > 250ms de animación modalEnter
            } catch (e) {
                console.warn('Scroll/focus en utilidades no disponible:', e);
            }

            // Prefijar fechas por defecto en inputs de utilidades (evitar que se vean en blanco)
            try {
                const localISODate = (() => {
                    const now = new Date();
                    const tzOffset = now.getTimezoneOffset();
                    const local = new Date(now.getTime() - tzOffset * 60000);
                    return local.toISOString().slice(0, 10); // YYYY-MM-DD
                })();

                if (panelId === 'reminders-panel') {
                    const rDate = document.getElementById('reminder-date');
                    if (rDate && !rDate.value) rDate.value = localISODate;
                }
                if (panelId === 'suppliers-panel') {
                    const sDue = document.getElementById('supplier-due-date');
                    if (sDue && !sDue.value) sDue.value = localISODate;
                }
                if (panelId === 'vouchers-panel') {
                    const vDate = document.getElementById('voucher-date');
                    if (vDate && !vDate.value) vDate.value = localISODate;
                }

                // Rango de fechas por defecto para el panel de reportes
                if (panelId === 'reports-panel') {
                    const rStart = document.getElementById('reports-start-date');
                    const rEnd = document.getElementById('reports-end-date');
                    if (rEnd && !rEnd.value) rEnd.value = localISODate;
                    if (rStart && !rStart.value) {
                        const startDefault = new Date();
                        startDefault.setDate(startDefault.getDate() - 7);
                        const tzOffset2 = startDefault.getTimezoneOffset();
                        const startISO = new Date(startDefault.getTime() - tzOffset2 * 60000).toISOString().slice(0, 10);
                        rStart.value = startISO;
                    }
                }
            } catch (e) {
                console.warn('No se pudo prefijar fechas por defecto:', e);
            }

            // Cargar datos según el panel
            if (panelId === 'customers-panel') {
                updateCustomersPanel();
            } else if (panelId === 'expenses-panel') {
                updateExpensesPanel();
            } else if (panelId === 'vouchers-panel') {
                updateVouchersPanel();
            } else if (panelId === 'reminders-panel') {
                updateRemindersPanel();
            } else if (panelId === 'suppliers-panel') {
                updateSuppliersPanel();
            } else if (panelId === 'employees-panel') {
                updateEmployeesPanel();
                // Preconfigurar rango de fechas histórico si vacío
                const startEl = document.getElementById('att-history-start-date');
                const endEl = document.getElementById('att-history-end-date');
                const today = new Date();
                const startDefault = new Date(); startDefault.setDate(today.getDate() - 7);
                if (startEl && !startEl.value) startEl.value = startDefault.toISOString().slice(0,10);
                if (endEl && !endEl.value) endEl.value = today.toISOString().slice(0,10);
                updateEmployeesAttendanceHistory();
            } else if (panelId === 'reports-panel') {
                if (typeof updateReportsPanelAsync === 'function') {
                    updateReportsPanelAsync();
                } else {
                    updateReportsPanel();
                }
            } else if (panelId === 'invoices-panel') {
                updateInvoicesPanel();
            } else if (panelId === 'cash-panel') {
                updateCashUtilityPanel();
            } else if (panelId === 'notes-panel') {
                startNotesPolling();
                updateNotesPanel();
            } else if (panelId === 'orders-panel') {
                refreshOrdersList();
            } else if (panelId === 'devoluciones-panel') {
                updateDevolucionesPanel();
            }
        }

        // ===== Pedidos (Encargos) - UI y API =====
        function parseMoneyInput(val) {
            try {
                const num = String(val || '').replace(/[^\d.,]/g, '').replace(/\./g, '').replace(',', '.');
                return Number(num || 0);
            } catch (_) { return 0; }
        }

        async function createOrderFromUtility() {
            try {
                const name = document.getElementById('order-customer-name').value.trim();
                const phone = document.getElementById('order-customer-phone').value.trim();
                const description = document.getElementById('order-description').value.trim();
                const totalRaw = document.getElementById('order-total').value;
                const abonoRaw = document.getElementById('order-initial-abono').value;
                const method = document.getElementById('order-abono-method').value || 'cash';
                const methodCode = normalizePaymentMethod(method);
                const filesInput = document.getElementById('order-photos');
                const total = parseMoneyInput(totalRaw);
                const abono = parseMoneyInput(abonoRaw);

                if (!phone) { alert('Ingrese el teléfono del cliente'); return; }
                if (!description) { alert('Ingrese la descripción del pedido'); return; }
                if (!(total > 0)) { alert('Ingrese un total válido'); return; }

                const payload = {
                    customer_name: name || null,
                    customer_phone: phone,
                    description,
                    total,
                    abono: abono || 0,
                    abono_method: methodCode,
                    store: (window.currentUser && window.currentUser.store) || 'principal',
                    account_id: window.POS_ACCOUNT_ID
                };

                const res = await window.apiPost('/orders', payload);
                showToast && showToast('success','Pedido creado',`Folio ${res.folio}`);
                try {
                    if (filesInput && filesInput.files && filesInput.files.length) {
                        const imgs = [];
                        const max = Math.min(3, filesInput.files.length);
                        for (let i = 0; i < max; i++) {
                            const file = filesInput.files[i];
                            const dataUrl = await compressFileToDataURL(file, 1280, 0.8);
                            imgs.push(dataUrl);
                        }
                        if (imgs.length) {
                            await window.apiPost(`/orders/${res.id}/photos`, { images: imgs, store: payload.store });
                        }
                    }
                } catch (_) {}
                // Limpiar formulario
                try {
                    document.getElementById('order-customer-name').value = '';
                    document.getElementById('order-customer-phone').value = '';
                    document.getElementById('order-description').value = '';
                    document.getElementById('order-total').value = '';
                    document.getElementById('order-initial-abono').value = '';
                    if (filesInput) filesInput.value = '';
                } catch (_) {}
                // Actualizar lista
                refreshOrdersList();
                await printOrderRawBTById(res.id);
            } catch (e) {
                alert('No se pudo crear el pedido: ' + (e && e.message ? e.message : e));
            }
        }
        window.createOrderFromUtility = createOrderFromUtility;

        function compressFileToDataURL(file, maxWidth, quality) {
            return new Promise((resolve, reject) => {
                try {
                    const img = new Image();
                    img.onload = () => {
                        const scale = Math.min(1, maxWidth / img.width);
                        const canvas = document.createElement('canvas');
                        canvas.width = Math.max(1, Math.floor(img.width * scale));
                        canvas.height = Math.max(1, Math.floor(img.height * scale));
                        const ctx = canvas.getContext('2d');
                        ctx.imageSmoothingEnabled = true;
                        ctx.imageSmoothingQuality = 'high';
                        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                        const dataUrl = canvas.toDataURL('image/jpeg', quality);
                        resolve(dataUrl);
                    };
                    img.onerror = reject;
                    img.src = URL.createObjectURL(file);
                } catch (err) {
                    reject(err);
                }
            });
        }
        window.compressFileToDataURL = compressFileToDataURL;

        function selectOrderAbonoMethod(method) {
            try {
                const container = document.getElementById('order-abono-methods');
                if (container) {
                    container.querySelectorAll('.payment-method').forEach(el => el.classList.remove('selected'));
                }
                if (event && event.currentTarget) {
                    event.currentTarget.classList.add('selected');
                }
                const input = document.getElementById('order-abono-method');
                if (input) input.value = method;
            } catch (_) {}
        }
        window.selectOrderAbonoMethod = selectOrderAbonoMethod;

        function showImageViewer(src) {
            try {
                const overlay = document.createElement('div');
                overlay.className = 'image-viewer-overlay';
                overlay.innerHTML = `<div class="image-viewer-dialog"><img src="${src}" class="image-viewer-img"><button class="image-viewer-close" aria-label="Cerrar">×</button></div>`;
                document.body.appendChild(overlay);
                const close = () => { try { document.body.removeChild(overlay); } catch (_) {} };
                overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
                overlay.querySelector('.image-viewer-close').addEventListener('click', close);
            } catch (_) {}
        }
        window.showImageViewer = showImageViewer;

        function normalizePaymentMethod(txt) {
            const t = String(txt || '').toLowerCase();
            if (t.startsWith('efe')) return 'cash';
            if (t.startsWith('tar')) return 'card';
            if (t.startsWith('tran')) return 'transfer';
            if (t.startsWith('davi')) return 'daviplata';
            if (t.startsWith('neq')) return 'nequi';
            if (t === 'cash' || t === 'card' || t === 'transfer' || t === 'daviplata' || t === 'nequi') return t;
            return 'cash';
        }
        function methodLabelES(code) {
            const c = String(code || '').toLowerCase();
            if (c === 'cash') return 'Efectivo';
            if (c === 'card') return 'Tarjeta';
            if (c === 'transfer') return 'Transferencia bancaria';
            if (c === 'daviplata') return 'Daviplata';
            if (c === 'nequi') return 'Nequi';
            return c;
        }

        async function refreshOrdersList() {
            try {
                const statusSel = document.getElementById('orders-filter-status');
                const status = statusSel ? statusSel.value : '';
                const store = (window.currentUser && window.currentUser.store) || 'principal';
                let query = `?store=${encodeURIComponent(store)}`;
                if (status) query += `&status=${encodeURIComponent(status)}`;
                const list = await window.apiGet(`/orders${query}`);
                const container = document.getElementById('utility-orders-list');
                if (!container) return;
                container.innerHTML = '';
                if (!Array.isArray(list) || list.length === 0) {
                    container.innerHTML = '<div class="expense-item"><span>Sin pedidos</span></div>';
                    return;
                }
                list.forEach(o => {
                    const el = document.createElement('div');
                    el.className = 'expense-item';
                    el.innerHTML = `
                        <div style="flex:1; cursor:pointer;" onclick="toggleOrderDetails(${o.id})">
                            <strong>${o.folio || ('#'+o.id)}</strong> — ${o.description || ''}<br>
                            <small>${o.customer_name || 'Cliente'} · ${o.customer_phone || ''}</small>
                        </div>
                        <div style="text-align:right;">
                            <div style="margin-bottom:4px;"><span class="badge badge-${o.status}">${o.status}</span></div>
                            <div style="margin-bottom:6px;">${formatCurrency(o.total || 0)}</div>
                            <div class="action-buttons" style="display:flex; gap:6px; flex-wrap:wrap; justify-content:flex-end;">
                                <select id="order-state-${o.id}" onchange="changeOrderStateFromSelect(${o.id})" style="padding:6px; border:1px solid var(--border-color); border-radius:6px;">
                                    <option value="encargado" ${o.status==='encargado'?'selected':''}>Encargado</option>
                                    <option value="comprado" ${o.status==='comprado'?'selected':''}>Comprado</option>
                                    <option value="en_local" ${o.status==='en_local'?'selected':''}>En local</option>
                                    <option value="no_disponible" ${o.status==='no_disponible'?'selected':''}>No disponible</option>
                                    <option value="cancelado" ${o.status==='cancelado'?'selected':''}>Cancelado</option>
                                </select>
                                <button class="secondary" onclick="addOrderPayment(${o.id})"><i class="fas fa-coins"></i> Abonar</button>
                                <button class="secondary" onclick="payAndDeliver(${o.id})"><i class="fas fa-check-double"></i> Pagar y entregar</button>
                            </div>
                        </div>
                        <div id="order-details-${o.id}" class="order-details" style="display:none; margin-top:8px; grid-column: 1 / -1;"></div>
                    `;
                    container.appendChild(el);
                });
            } catch (e) {
                console.warn('No se pudo cargar pedidos:', e);
            }
        }
        window.refreshOrdersList = refreshOrdersList;

        async function changeOrderStateFromSelect(id) {
            try {
                const sel = document.getElementById(`order-state-${id}`);
                if (!sel) return;
                const next = sel.value;
                const item = sel.closest('.expense-item');
                const badge = item && item.querySelector('.badge');
                const prev = badge ? badge.textContent : null;
                if (badge) { badge.textContent = next; badge.className = `badge badge-${next}`; }
                try {
                    const res = await window.apiPut(`/orders/${id}/state`, { status: next });
                    if (res && res.status) { showToast && showToast('success','Estado actualizado', res.status); }
                } catch (e) {
                    if (badge && prev) { badge.textContent = prev; badge.className = `badge badge-${prev}`; }
                    if (prev) sel.value = prev;
                    alert('No se pudo actualizar estado: ' + (e && e.message ? e.message : e));
                }
            } catch (_) {}
        }
        window.changeOrderStateFromSelect = changeOrderStateFromSelect;

        async function addOrderPayment(id) {
            try {
                ordersOpenPaymentModal({ type: 'abono', id });
            } catch (e) {
                alert('No se pudo abrir el modal de abono: ' + (e && e.message ? e.message : e));
            }
        }
        window.addOrderPayment = addOrderPayment;

        async function updateOrderState(id, status) {
            try {
                const res = await window.apiPut(`/orders/${id}/state`, { status });
                showToast && showToast('success','Estado actualizado', res.status);
                refreshOrdersList();
            } catch (e) {
                alert('No se pudo actualizar estado: ' + (e && e.message ? e.message : e));
            }
        }
        window.updateOrderState = updateOrderState;

        async function deliverOrder(id) {
            try {
                const res = await window.apiPut(`/orders/${id}/state`, { status: 'entregado' });
                showToast && showToast('success','Pedido entregado', res.folio || ('#'+id));
                refreshOrdersList();
            } catch (e) {
                if (String(e && e.message || '').includes('Saldo')) {
                    alert('El pedido tiene saldo pendiente. Agregue abono final antes de entregar.');
                } else {
                    alert('No se pudo entregar el pedido: ' + (e && e.message ? e.message : e));
                }
            }
        }
        window.deliverOrder = deliverOrder;

        async function printOrderReceiptById(id) {
            try {
                const data = await window.apiGet(`/orders/${id}`);
                await printOrderReceiptPDF(data.order);
            } catch (e) {
                alert('No se pudo imprimir: ' + (e && e.message ? e.message : e));
            }
        }
        window.printOrderReceiptById = printOrderReceiptById;

        async function printOrderRawBTById(id) {
            try {
                const data = await window.apiGet(`/orders/${id}`);
                const payments = Array.isArray(data.payments) ? data.payments : [];
                const paid = payments.reduce((s,p)=> s + (Number(p.amount)||0), 0);
                const total = Number((data.order && data.order.total) || 0);
                const saldo = Math.max(0, total - paid);
                await printOrderRawBT(data.order, { paid, saldo });
            } catch (e) {
                alert('No se pudo imprimir: ' + (e && e.message ? e.message : e));
            }
        }
        window.printOrderRawBTById = printOrderRawBTById;

        async function printOrderQRRawBTById(id) {
            try {
                const data = await window.apiGet(`/orders/${id}`);
                await printOrderQRRawBT(data.order);
            } catch (e) {
                alert('No se pudo imprimir: ' + (e && e.message ? e.message : e));
            }
        }
        window.printOrderQRRawBTById = printOrderQRRawBTById;

        async function printOrderQRRawBT(order) {
            try {
                const widthPx = 384;
                const content = [
                    'PEDIDO',
                    String(order.folio || ('#'+order.id)),
                    String(order.customer_phone || ''),
                    String(order.total || 0)
                ].join('|');
                const tmp = document.createElement('div');
                new QRCode(tmp, {
                    text: content,
                    width: widthPx,
                    height: widthPx,
                    colorDark: "#000000",
                    colorLight: "#ffffff",
                    correctLevel: QRCode.CorrectLevel.H,
                    useSVG: true
                });
                const svg = tmp.querySelector('svg');
                const img = new Image();
                img.src = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svg.outerHTML)));
                img.onload = () => {
                    const canvas = document.createElement('canvas');
                    const extra = 140;
                    canvas.width = widthPx;
                    canvas.height = widthPx + extra;
                    const ctx = canvas.getContext('2d');
                    ctx.imageSmoothingEnabled = false;
                    ctx.fillStyle = '#ffffff';
                    ctx.fillRect(0,0,canvas.width,canvas.height);
                    const qrSide = widthPx;
                    ctx.drawImage(img, 0, 0, qrSide, qrSide);
                    ctx.fillStyle = '#000000';
                    ctx.font = '18px Arial';
                    let y = qrSide + 26;
                    const lines = [
                        `Folio: ${order.folio || ('#'+order.id)}`,
                        `Tel: ${order.customer_phone || '-'}`,
                        `Total: ${formatCurrency(order.total || 0)}`
                    ];
                    lines.forEach(t => { ctx.fillText(String(t), 12, y); y += 24; });
                    const base64Data = canvas.toDataURL('image/png');
                    window.location.href = 'rawbt:' + base64Data;
                };
                img.onerror = () => {
                    const canvas = document.createElement('canvas');
                    canvas.width = widthPx;
                    canvas.height = widthPx;
                    const ctx = canvas.getContext('2d');
                    ctx.fillStyle = '#000';
                    ctx.fillRect(0,0,canvas.width,canvas.height);
                    const base64Data = canvas.toDataURL('image/png');
                    window.location.href = 'rawbt:' + base64Data;
                };
            } catch (e) {
                alert('No se pudo generar el QR: ' + (e && e.message ? e.message : e));
            }
        }
        window.printOrderQRRawBT = printOrderQRRawBT;

        async function printOrderRawBT(order, summary) {
            try {
                const escapeHtml = (text) => {
                    if (text === null || text === undefined) return '';
                    return String(text)
                        .replace(/&/g, "&amp;")
                        .replace(/</g, "&lt;")
                        .replace(/>/g, "&gt;")
                        .replace(/"/g, "&quot;")
                        .replace(/'/g, "&#039;");
                };
                const widthPx = 384;
                const storeName = (settings && settings.storeName) || 'TecnologyMaps';
                const paid = Number(summary && summary.paid || 0);
                const saldo = Math.max(0, Number(order.total || 0) - paid);
                const html = `
                    <div xmlns="http://www.w3.org/1999/xhtml" style="font-family: Roboto, Arial, sans-serif; font-size: 19px; color: black; background: white; width: ${widthPx}px; padding: 10px; box-sizing: border-box;">
                        <div style="text-align:center; margin-bottom:10px;">
                            <h2 style="margin:0; font-size:24px;">${escapeHtml(storeName)}</h2>
                            <p style="margin:2px 0;">Pedido ${escapeHtml(order.folio || ('#'+order.id))}</p>
                            <p style="margin:2px 0;">${new Date(order.created_at || Date.now()).toLocaleString()}</p>
                        </div>
                        <div style="border-bottom:1px dashed #000; margin:8px 0;"></div>
                        <div style="font-size:18px;">
                            <p style="margin:2px 0;"><strong>Cliente:</strong> ${escapeHtml(order.customer_name || '-')}</p>
                            <p style="margin:2px 0;"><strong>Teléfono:</strong> ${escapeHtml(order.customer_phone || '-')}</p>
                        </div>
                        <div style="border-top:1px dashed #000; margin-top:8px; padding-top:8px;">
                            <p style="margin:2px 0; word-wrap:break-word;"><strong>Descripción:</strong> ${escapeHtml(order.description || '')}</p>
                            <p style="margin:2px 0;"><strong>Total:</strong> ${formatCurrency(order.total || 0)}</p>
                            <p style="margin:2px 0;"><strong>Abonado:</strong> ${formatCurrency(paid)}</p>
                            <p style="margin:2px 0;"><strong>Saldo:</strong> ${formatCurrency(saldo)}</p>
                            <p style="margin:2px 0;"><strong>Estado:</strong> ${escapeHtml(order.status || 'encargado')}</p>
                        </div>
                        <div style="text-align:center; margin-top:12px; font-size:16px;">
                            <p>Gracias por su preferencia</p>
                        </div>
                    </div>`;
                const estimatedHeight = 420 + Math.min(800, (String(order.description || '').length || 0) * 0.6);
                const svg = `
                    <svg xmlns="http://www.w3.org/2000/svg" width="${widthPx}px" height="${Math.ceil(estimatedHeight)}">
                        <foreignObject width="100%" height="100%">${html}</foreignObject>
                    </svg>`;
                const img = new Image();
                img.src = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svg)));
                img.onload = () => {
                    const canvas = document.createElement('canvas');
                    canvas.width = widthPx; 
                    canvas.height = Math.ceil(estimatedHeight);
                    const ctx = canvas.getContext('2d');
                    ctx.imageSmoothingEnabled = false;
                    ctx.fillStyle = '#ffffff'; 
                    ctx.fillRect(0, 0, canvas.width, canvas.height);
                    ctx.drawImage(img, 0, 0);
                    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
                    const data = imageData.data;
                    for (let i = 0; i < data.length; i += 4) {
                        const avg = (data[i] + data[i + 1] + data[i + 2]) / 3;
                        const color = avg < 135 ? 0 : 255;
                        data[i] = data[i+1] = data[i+2] = color;
                    }
                    ctx.putImageData(imageData, 0, 0);
                    const w = canvas.width, h = canvas.height;
                    const scan = ctx.getImageData(0, 0, w, h).data;
                    let bottom = 0;
                    for (let y = h - 1; y >= 0; y--) {
                        let ink = false;
                        const rowStart = y * w * 4;
                        for (let x = 0; x < w; x++) {
                            const i = rowStart + x * 4;
                            if (scan[i] < 250 || scan[i + 1] < 250 || scan[i + 2] < 250) {
                                ink = true;
                                break;
                            }
                        }
                        if (ink) { bottom = y; break; }
                    }
                    const tailPadding = 5;
                    const croppedHeight = Math.max(1, Math.min(h, bottom + tailPadding));
                    let base64Data;
                    if (croppedHeight < h) {
                        const cropCanvas = document.createElement('canvas');
                        cropCanvas.width = w;
                        cropCanvas.height = croppedHeight;
                        const cropCtx = cropCanvas.getContext('2d');
                        cropCtx.imageSmoothingEnabled = false;
                        cropCtx.drawImage(canvas, 0, 0, w, croppedHeight, 0, 0, w, croppedHeight);
                        base64Data = cropCanvas.toDataURL('image/png');
                    } else {
                        base64Data = canvas.toDataURL('image/png');
                    }
                    window.location.href = 'rawbt:' + base64Data;
                };
            } catch (e) {
                alert('No se pudo generar el recibo: ' + (e && e.message ? e.message : e));
            }
        }
        window.printOrderRawBT = printOrderRawBT;

        async function toggleOrderDetails(id) {
            const box = document.getElementById(`order-details-${id}`);
            if (!box) return;
            if (box.style.display === 'none') {
                try {
                    const data = await window.apiGet(`/orders/${id}`);
                    const order = data.order;
                    const payments = data.payments || [];
                    const photos = data.photos || [];
                    const paid = payments.reduce((s,p)=> s + (Number(p.amount)||0), 0);
                    const saldo = (Number(order.total||0) - paid);
                    const rows = payments.map(p => `<tr><td>${new Date(p.date).toLocaleString()}</td><td>${methodLabelES(p.method)}</td><td style="text-align:right;">${formatCurrency(p.amount)}</td></tr>`).join('');
                    const gallery = Array.isArray(photos) && photos.length ? `<div style="display:flex; gap:8px; flex-wrap:wrap; margin:8px 0;">${photos.map(src => `<img src="${src}" style="width:120px; height:120px; object-fit:cover; border:1px solid var(--border-color); border-radius:8px; cursor:pointer;" onclick="showImageViewer('${src}')">`).join('')}</div>` : '';
                    box.innerHTML = `
                        <div style="display:grid; grid-template-columns: 1fr 1fr; gap:12px; margin-bottom:8px;">
                            <div>
                                <div><strong>Folio:</strong> ${order.folio || ('#'+order.id)}</div>
                                <div><strong>Fecha:</strong> ${new Date(order.created_at || Date.now()).toLocaleString()}</div>
                                <div><strong>Estado:</strong> ${order.status}</div>
                            </div>
                            <div>
                                <div><strong>Cliente:</strong> ${order.customer_name || '-'}</div>
                                <div><strong>Teléfono:</strong> ${order.customer_phone || '-'}</div>
                                <div><strong>Tienda:</strong> ${order.store || 'principal'}</div>
                            </div>
                        </div>
                        <div style="margin-bottom:8px;"><strong>Descripción:</strong><br>${order.description || ''}</div>
                        ${gallery}
                        <div style="display:flex; gap:12px; align-items:center; flex-wrap:wrap; margin-bottom:8px;">
                            <span>Total: ${formatCurrency(order.total||0)}</span>
                            <span>Abonado: ${formatCurrency(paid)}</span>
                            <span>Saldo: ${formatCurrency(Math.max(0,saldo))}</span>
                            <button class="secondary" onclick="addOrderPayment(${id})"><i class="fas fa-coins"></i> Abonar</button>
                            <button class="primary" onclick="payAndDeliver(${id})"><i class="fas fa-check-double"></i> Pagar saldo y entregar</button>
                        </div>
                        <table style="width:100%; border-collapse: collapse; font-size: 0.95rem;">
                            <thead>
                                <tr style="border-bottom:1px solid var(--border-color);">
                                    <th style="text-align:left; padding:6px;">Fecha</th>
                                    <th style="text-align:left; padding:6px;">Método</th>
                                    <th style="text-align:right; padding:6px;">Monto</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${rows || '<tr><td colspan="3" style="padding:8px; text-align:center; color:var(--text-muted)">Sin abonos</td></tr>'}
                            </tbody>
                        </table>
                    `;
                    box.style.display = 'block';
                } catch (e) { box.style.display = 'none'; }
            } else {
                box.style.display = 'none';
            }
        }
        window.toggleOrderDetails = toggleOrderDetails;

        async function payAndDeliver(id) {
            try {
                const data = await window.apiGet(`/orders/${id}`);
                const order = data.order;
                const payments = data.payments || [];
                const paid = payments.reduce((s,p)=> s + (Number(p.amount)||0), 0);
                const saldo = (Number(order.total||0) - paid);
                if (saldo > 0) {
                    ordersOpenPaymentModal({ type: 'deliver', id, amount: saldo });
                    return;
                }
                await window.apiPut(`/orders/${id}/state`, { status: 'entregado' });
                showToast && showToast('success','Pedido entregado', order.folio || ('#'+id));
                await printOrderRawBTById(id);
                try {
                    const sel = document.getElementById(`order-state-${id}`);
                    const item = sel && sel.closest('.expense-item');
                    const badge = item && item.querySelector('.badge');
                    if (badge) { badge.textContent = 'entregado'; badge.className = 'badge badge-entregado'; }
                    if (sel) { sel.disabled = true; }
                } catch (_) {}
                refreshOrdersList();
            } catch (e) {
                alert('No se pudo completar entrega: ' + (e && e.message ? e.message : e));
            }
        }
        window.payAndDeliver = payAndDeliver;

        let ordersPaymentContext = { type: null, id: null, amount: 0, method: null };
        function ordersOpenPaymentModal(ctx) {
            try {
                ordersPaymentContext = { type: ctx.type, id: ctx.id, amount: Number(ctx.amount||0), method: null };
                const modal = document.getElementById('order-payment-modal');
                const amountBox = document.getElementById('order-payment-amount-box');
                const amountInput = document.getElementById('order-payment-amount-input');
                document.querySelectorAll('#order-payment-modal .payment-method').forEach(el => el.classList.remove('selected'));
                if (ordersPaymentContext.type === 'abono') {
                    amountBox.classList.remove('hidden');
                    amountInput.value = '';
                } else {
                    amountBox.classList.add('hidden');
                    amountInput.value = String(ordersPaymentContext.amount || '');
                }
                modal.classList.remove('hidden');
            } catch (e) { alert('No se pudo abrir el modal: ' + (e && e.message ? e.message : e)); }
        }
        function ordersSelectPayment(method) {
            try {
                ordersPaymentContext.method = method;
                document.querySelectorAll('#order-payment-modal .payment-method').forEach(el => el.classList.remove('selected'));
                event.currentTarget.classList.add('selected');
            } catch (_) {}
        }
        async function ordersConfirmPayment() {
            try {
                const modal = document.getElementById('order-payment-modal');
                const amountInput = document.getElementById('order-payment-amount-input');
                const method = ordersPaymentContext.method;
                if (!method) { alert('Seleccione método de pago'); return; }
                const store = (window.currentUser && window.currentUser.store) || 'principal';
                if (ordersPaymentContext.type === 'abono') {
                    const amount = parseMoneyInput(amountInput.value);
                    if (!(amount > 0)) { alert('Ingrese un monto válido'); return; }
                    const code = normalizePaymentMethod(method);
                    const res = await window.apiPost(`/orders/${ordersPaymentContext.id}/payments`, { amount, method: code, store, account_id: window.POS_ACCOUNT_ID });
                    showToast && showToast('success','Abono registrado', `Saldo: ${formatCurrency(res.saldo || 0)}`);
                    modal.classList.add('hidden');
                    refreshOrdersList();
                    return;
                }
                if (ordersPaymentContext.type === 'deliver') {
                    if (ordersPaymentContext.amount > 0) {
                        const code = normalizePaymentMethod(method);
                        await window.apiPost(`/orders/${ordersPaymentContext.id}/payments`, { amount: ordersPaymentContext.amount, method: code, store, account_id: window.POS_ACCOUNT_ID });
                    }
                    await window.apiPut(`/orders/${ordersPaymentContext.id}/state`, { status: 'entregado' });
                    showToast && showToast('success','Pedido entregado', `#${ordersPaymentContext.id}`);
                    await printOrderRawBTById(ordersPaymentContext.id);
                    try {
                        const sel = document.getElementById(`order-state-${ordersPaymentContext.id}`);
                        const item = sel && sel.closest('.expense-item');
                        const badge = item && item.querySelector('.badge');
                        if (badge) { badge.textContent = 'entregado'; badge.className = 'badge badge-entregado'; }
                        if (sel) { sel.disabled = true; }
                    } catch (_) {}
                    modal.classList.add('hidden');
                    refreshOrdersList();
                    return;
                }
            } catch (e) { alert('No se pudo procesar el pago: ' + (e && e.message ? e.message : e)); }
        }
        function ordersCancelPayment() {
            try {
                const modal = document.getElementById('order-payment-modal');
                modal.classList.add('hidden');
                ordersPaymentContext = { type: null, id: null, amount: 0, method: null };
            } catch (_) {}
        }
        window.ordersOpenPaymentModal = ordersOpenPaymentModal;
        window.ordersSelectPayment = ordersSelectPayment;
        window.ordersConfirmPayment = ordersConfirmPayment;
        window.ordersCancelPayment = ordersCancelPayment;

        async function printOrderReceiptPDF(order) {
            try {
                const { jsPDF } = window.jspdf;
                const doc = new jsPDF('p', 'mm', 'a4');
                const pageWidth = doc.internal.pageSize.getWidth();
                const storeName = (settings && settings.storeName) || 'TecnologyMaps';
                doc.setFontSize(14);
                doc.text(`${storeName} - Comprobante de Pedido`, 14, 16);
                doc.setFontSize(10);
                doc.text(`Folio: ${order.folio || ('#'+order.id)}`, 14, 22);
                doc.text(`Fecha: ${new Date(order.created_at || Date.now()).toLocaleString()}`, 14, 28);
                doc.text(`Estado: ${order.status || 'encargado'}`, 14, 34);
                doc.setFontSize(11);
                doc.text('Cliente', 14, 44);
                doc.setFontSize(10);
                doc.text(`Nombre: ${order.customer_name || '-'}`, 14, 50);
                doc.text(`Teléfono: ${order.customer_phone || '-'}`, 14, 56);
                doc.setFontSize(11);
                doc.text('Pedido', 14, 66);
                doc.setFontSize(10);
                // Wrap descripción
                const desc = order.description || '';
                const wrapped = doc.splitTextToSize(desc, pageWidth - 28);
                doc.text(wrapped, 14, 72);
                let y = 72 + (wrapped.length * 6);
                if (y < 90) y = 90;
                doc.setFontSize(11);
                doc.text('Montos', 14, y);
                y += 6;
                doc.setFontSize(10);
                doc.text(`Total: ${formatCurrency(order.total || 0)}`, 14, y); y += 6;
                doc.text(`Abonos: Consulte en caja`, 14, y); y += 6;
                doc.text(`Saldo: Se verifica al entregar`, 14, y); y += 10;
                doc.setFontSize(9);
                doc.text('Conserve este comprobante para recoger su pedido.', 14, y); y += 6;
                doc.text('Validación rápida: presente este folio en el local.', 14, y);
                doc.save(`Comprobante_${order.folio || ('pedido_'+order.id)}.pdf`);
            } catch (e) {
                alert('No se pudo generar el comprobante: ' + (e && e.message ? e.message : e));
            }
        }
        window.printOrderReceiptPDF = printOrderReceiptPDF;

        function closeUtilityModal() {
            const modal = utilityModal();
            const body = utilityModalBody();
            const panel = body.querySelector('.utility-panel');
            if (panel) {
                const homeSelector = panel.dataset.homeSelector || '.utilities-panels-container';
                const home = document.querySelector(homeSelector) || document.querySelector('.utilities-panels-container');
                if (home) home.appendChild(panel);
            }
            modal.classList.remove('open');
            modal.classList.add('hidden');
            modal.style.display = 'none';
            try {
                const dialog = modal.querySelector('.utility-modal-dialog');
                const titleEl = utilityModalTitle();
                if (dialog) dialog.removeAttribute('tabindex');
                if (titleEl) titleEl.removeAttribute('tabindex');
            } catch (_) {}
            try { body.innerHTML = ''; } catch (_) {}
            // Restaurar scroll del body al cerrar
            document.body.classList.remove('no-scroll');

            // Si el panel de notas estaba abierto, detener polling
            try {
                stopNotesPolling();
            } catch (_) {}
        }

        // --- Funciones para Crear Perfil (Super Admin) ---
        window.showCreateProfileModal = function() {
            const modal = document.getElementById('create-profile-modal');
            if (modal) {
                modal.classList.remove('hidden');
                modal.classList.add('open'); // Por si se usan estilos de clase open
                modal.style.display = 'flex'; // Asegurar visibilidad
            }
        };

        window.closeCreateProfileModal = function() {
            const modal = document.getElementById('create-profile-modal');
            if (modal) {
                modal.classList.add('hidden');
                modal.classList.remove('open');
                modal.style.display = 'none';
                document.getElementById('create-profile-form').reset();
            }
        };

        window.createProfile = async function() {
            const accountId = document.getElementById('cp-account-id').value.trim();
            const name = document.getElementById('cp-name').value.trim();
            const username = document.getElementById('cp-username').value.trim();
            const password = document.getElementById('cp-password').value;
            const role = document.getElementById('cp-role').value;
            const store = document.getElementById('cp-store').value.trim();

            if (!accountId || !username || !password || !role) {
                showToast('error', 'Error', 'Faltan campos obligatorios');
                return;
            }

            const submitBtn = document.querySelector('#create-profile-form button[type="submit"]');
            const originalText = submitBtn.innerHTML;
            submitBtn.disabled = true;
            submitBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Creando...';

            try {
                // Usar apiPost directo
                if (!window.USE_API) throw new Error('Se requiere conexión al servidor para crear cuentas.');
                
                const res = await window.apiPost('/admin/create-profile', {
                    account_id: accountId,
                    username,
                    password,
                    role,
                    name,
                    store
                });

                if (res.success) {
                    showToast('success', 'Éxito', res.message || 'Perfil creado correctamente');
                    closeCreateProfileModal();
                } else {
                    throw new Error(res.message || 'Error desconocido');
                }
            } catch (e) {
                console.error('Error creating profile:', e);
                showToast('error', 'Error', e.message || 'No se pudo crear el perfil');
            } finally {
                if (submitBtn) {
                    submitBtn.disabled = false;
                    submitBtn.innerHTML = originalText;
                }
            }
        };
        // --- Fin Funciones Crear Perfil ---

        // Ocultar y resetear todos los paneles de utilidades (compatibilidad con modal)
        function hideAllUtilityPanels() {
            // Cerrar modal si estuviera abierto y regresar panel al contenedor
            closeUtilityModal();

            // Quitar estado 'open' de cualquier panel residual
            document.querySelectorAll('.utility-panel').forEach(p => {
                p.classList.remove('open');
                // Si por alguna razón el panel quedó dentro del modal-body, regresarlo
                if (p.parentElement && p.parentElement.id === 'utility-modal-body') {
                    const homeSelector = p.dataset.homeSelector || '.utilities-panels-container';
                    const home = document.querySelector(homeSelector) || document.querySelector('.utilities-panels-container');
                    if (home) home.appendChild(p);
                }
            });

            // Asegurar que la grilla de tarjetas esté visible
            const grid = document.querySelector('.utilities-cards-grid');
            if (grid) grid.classList.remove('hidden');
        }

        // ====== Notas (admin/local) ======
        let notes = [];
        let notesPollInterval = null;

        function getOfflineQueuedNotes() {
            try {
                const raw = localStorage.getItem('pos_offline_ops') || '[]';
                const ops = JSON.parse(raw);
                if (!Array.isArray(ops)) return [];
                const store = (window.currentUser && window.currentUser.store) ? window.currentUser.store : 'principal';
                const roleRaw = (window.currentUser && window.currentUser.role) ? String(window.currentUser.role) : 'admin';
                const senderRole = (roleRaw === 'admin' || roleRaw === 'local') ? roleRaw : 'local';
                return ops
                    .filter(op => op && op.path === '/notes' && (op.payload?.store || store) === store)
                    .map(op => ({
                        id: `offline-${op.ts || Date.now()}`,
                        store: op.payload?.store || store,
                        sender: op.payload?.sender || (window.currentUser?.username || 'sistema'),
                        sender_role: op.payload?.sender_role || senderRole,
                        message: op.payload?.message || '',
                        created_at: new Date(op.ts || Date.now()).toISOString(),
                        is_read: 0,
                        pending: true
                    }));
            } catch (_) {
                return [];
            }
        }

        async function fetchNotes(sinceDate = null) {
            const store = (window.currentUser && window.currentUser.store) ? window.currentUser.store : 'principal';
            const sinceParam = sinceDate ? `&since=${encodeURIComponent(sinceDate.toISOString())}` : '';
            const baseUrl = window.API_BASE || '';
            const url = `${baseUrl}/notes?store=${encodeURIComponent(store)}${sinceParam}`;
            try {
                const res = await fetch(url, { 
                    headers: { 
                        'Accept': 'application/json',
                        'X-Account-ID': window.POS_ACCOUNT_ID
                    } 
                });
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                const data = await res.json();
                return Array.isArray(data) ? data : [];
            } catch (e) {
                console.warn('No se pudieron obtener notas:', e);
                return [];
            }
        }

        async function sendNote() {
            const textarea = document.getElementById('note-message');
            const message = (textarea?.value || '').trim();
            if (!message) {
                alert('Escribe un mensaje antes de enviar');
                return;
            }
            const roleRaw = (window.currentUser && window.currentUser.role) ? String(window.currentUser.role) : 'admin';
            const senderRole = (roleRaw === 'admin' || roleRaw === 'local') ? roleRaw : 'local';
            const payload = {
                store: (window.currentUser && window.currentUser.store) ? window.currentUser.store : 'principal',
                sender: (window.currentUser && window.currentUser.username) ? window.currentUser.username : 'sistema',
                sender_role: senderRole,
                message
            };
            try {
                // Usar capa offline-first si está disponible
                if (window.safeApiPost) {
                    const res = await window.safeApiPost('/notes', payload);
                    if (res && res.id) {
                        // Éxito en servidor
                        notes.push(res);
                    }
                    // Refrescar UI incluyendo posibles notas encoladas
                    updateNotesPanel();
                    if (textarea) textarea.value = '';
                    if (res && res.queued) {
                        alert('Nota guardada localmente; se enviará cuando haya conexión.');
                    }
                    return;
                }

                // Fallback: intento directo y si falla, encolar manualmente
                const baseUrl = window.API_BASE || '';
                const res = await fetch(`${baseUrl}/notes`, {
                    method: 'POST',
                    headers: { 
                        'Content-Type': 'application/json',
                        'X-Account-ID': window.POS_ACCOUNT_ID
                    },
                    body: JSON.stringify(payload)
                });
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                const created = await res.json();
                notes.push(created);
                updateNotesPanel();
                if (textarea) textarea.value = '';
            } catch (e) {
                console.error('No se pudo enviar la nota, se guardará localmente:', e);
                try {
                    const raw = localStorage.getItem('pos_offline_ops') || '[]';
                    const ops = JSON.parse(raw);
                    ops.push({ path: '/notes', payload, ts: Date.now() });
                    localStorage.setItem('pos_offline_ops', JSON.stringify(ops));
                    updateNotesPanel();
                    if (textarea) textarea.value = '';
                    alert('Nota guardada localmente; se enviará cuando haya conexión.');
                } catch (_) {
                    alert('No se pudo enviar la nota. Intenta de nuevo.');
                }
            }
        }

        function renderNoteItem(note) {
            const dateStr = new Date(note.created_at || note.createdAt || Date.now()).toLocaleString();
            const statusClass = note.pending ? 'pending' : (note.is_read ? 'read' : 'unread');
            const isOffline = String(note.id || '').startsWith('offline-');
            const canMarkRead = !note.pending && !note.is_read && !isOffline;
            const canDelete = !note.pending && !isOffline;
            const actionsHtml = [
                canMarkRead ? `<button class="secondary" style="margin-left:auto" onclick="markNoteRead(${Number(note.id)})"><i class='fas fa-check'></i> Marcar leída</button>` : '',
                canDelete ? `<button class="secondary" style="margin-left:${canMarkRead ? '8px' : 'auto'}" onclick="deleteNote(${Number(note.id)})"><i class='fas fa-trash'></i> Eliminar</button>` : ''
            ].join('');
            return `
                <div class="note-item">
                    <div class="note-message">${escapeHtml(String(note.message || ''))}</div>
                    <div class="note-meta">
                        <span class="sender">${note.sender_role === 'admin' ? 'Admin' : 'Local'}: ${escapeHtml(String(note.sender || ''))}</span>
                        <span>${dateStr}</span>
                        <span class="note-status ${statusClass}">${note.pending ? 'Pendiente' : (note.is_read ? 'Leída' : 'No leída')}</span>
                        ${actionsHtml}
                    </div>
                </div>
            `;
        }

        function updateNotesPanel() {
            const listEl = document.getElementById('notes-list');
            if (!listEl) return;
            // Filtrar por tienda actual
            const store = (window.currentUser && window.currentUser.store) ? window.currentUser.store : 'principal';
            const queued = getOfflineQueuedNotes();
            const visible = notes.filter(n => (n.store || store) === store);
            const combined = [...queued, ...visible].sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
            if (!combined.length) {
                listEl.innerHTML = '<p style="text-align:center;color:#666;padding:10px">No hay notas aún</p>';
                return;
            }
            listEl.innerHTML = combined.map(renderNoteItem).join('');
        }

        async function markNoteRead(id) {
            if (!id) return;
            // Evitar marcar notas locales pendientes
            if (String(id).startsWith('offline-')) { return; }
            try {
                const baseUrl = window.API_BASE || '';
                const res = await fetch(`${baseUrl}/notes/${encodeURIComponent(id)}/read`, { 
                    method: 'PUT',
                    headers: { 'X-Account-ID': window.POS_ACCOUNT_ID }
                });
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                const idx = notes.findIndex(n => Number(n.id) === Number(id));
                if (idx >= 0) { notes[idx].is_read = 1; }
                updateNotesPanel();
            } catch (e) {
                console.warn('No se pudo marcar la nota como leída:', e);
            }
        }

        async function deleteNote(id) {
            if (!id) return;
            // Evitar eliminar notas locales pendientes
            if (String(id).startsWith('offline-')) { return; }
            const ok = confirm('¿Eliminar esta nota? Esta acción no se puede deshacer.');
            if (!ok) return;
            try {
                const baseUrl = window.API_BASE || '';
                const res = await fetch(`${baseUrl}/notes/${encodeURIComponent(id)}`, { 
                    method: 'DELETE',
                    headers: { 'X-Account-ID': window.POS_ACCOUNT_ID }
                });
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                const idx = notes.findIndex(n => Number(n.id) === Number(id));
                if (idx >= 0) { notes.splice(idx, 1); }
                updateNotesPanel();
            } catch (e) {
                console.warn('No se pudo eliminar la nota:', e);
                alert('No se pudo eliminar la nota. Intenta de nuevo.');
            }
        }

        function startNotesPolling() {
            const lastDate = notes.length ? new Date(notes[notes.length - 1].created_at || Date.now()) : null;
            // arrancar inmediato
            (async () => {
                const data = await fetchNotes(lastDate);
                if (data.length) {
                    // Si lastDate estaba, concatenar nuevas
                    if (lastDate) {
                        notes = notes.concat(data);
                    } else {
                        notes = data;
                    }
                    updateNotesPanel();
                }
            })();
            // luego cada 5s
            stopNotesPolling();
            notesPollInterval = setInterval(async () => {
                try {
                    const since = notes.length ? new Date(notes[notes.length - 1].created_at || Date.now()) : null;
                    const data = await fetchNotes(since);
                    if (data.length) {
                        notes = notes.concat(data);
                        updateNotesPanel();
                    }
                    // También intentar flush de cola offline si hay conexión
                    if (window.refreshApiStatus) { await window.refreshApiStatus(); }
                } catch (_) { /* ignore */ }
            }, 5000);

            // Escuchar evento de flush para actualizar notas inmediatamente
            window.addEventListener('offline-data-flushed', async (e) => {
                if (e.detail && e.detail.flushed > 0) {
                    try {
                        const since = notes.length ? new Date(notes[notes.length - 1].created_at || Date.now()) : null;
                        const data = await fetchNotes(since);
                        if (data.length) {
                            notes = notes.concat(data);
                            updateNotesPanel();
                        }
                    } catch (_) {}
                }
            });
        }

        function stopNotesPolling() {
            if (notesPollInterval) {
                clearInterval(notesPollInterval);
                notesPollInterval = null;
            }
        }

        // Utilidad mínima para evitar XSS en contenido de notas
        function escapeHtml(str) {
            return String(str)
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;')
                .replace(/"/g, '&quot;')
                .replace(/'/g, '&#039;');
        }

        // Las tarjetas abren el modal
        function handleUtilityCardClick(panelId) {
            showUtilityPanel(panelId);
        }
        
        // Funciones para actualizar cada panel
        async function updateCustomersPanel() {
            const customersList = document.getElementById('utility-customers-list');
            if (!customersList) return;
            customersList.innerHTML = '<div style="padding:10px;color:#666;">Cargando clientes...</div>';
            let list = [];
            try {
                list = await fetchCustomersAll();
            } catch (e) { list = []; }
            if (!list || list.length === 0) {
                customersList.innerHTML = '<div style="padding:10px;color:#666;">No hay clientes registrados.</div>';
                return;
            }
            customersList.innerHTML = list.map(customer => {
                const purchases = Number(customer.purchases || 0);
                const totalSpent = Number(customer.totalSpent || 0);
                const phone = customer.phone || 'Sin teléfono';
                const email = customer.email || 'Sin email';
                return `
                <div class="customer-item">
                    <div class="customer-info">
                        <strong>${customer.name}</strong>
                        <span>${phone}</span>
                        <span>${email}</span>
                    </div>
                    <div class="customer-stats">
                        <span>Compras: ${purchases}</span>
                        <span>Total: ${formatCurrency(totalSpent)}</span>
                    </div>
                </div>`;
            }).join('');
        }

        async function searchCustomersInUtility() {
            const input = document.getElementById('utility-customer-search');
            const term = (input && input.value || '').trim();
            const container = document.getElementById('utility-customers-list');
            if (!container) return;
            container.innerHTML = '<div style="padding:10px;color:#666;">Buscando clientes...</div>';
            let list = [];
            try {
                if (term) {
                    list = await window.apiGet(`/customers?search=${encodeURIComponent(term)}`);
                } else {
                    list = await fetchCustomersAll();
                }
            } catch (e) {
                container.innerHTML = '<div style="padding:10px;color:#a00;">Error buscando clientes</div>';
                return;
            }
            if (!list || list.length === 0) {
                container.innerHTML = '<div style="padding:10px;color:#666;">No hay clientes registrados.</div>';
                return;
            }
            container.innerHTML = list.map(customer => {
                const purchases = (typeof customer.purchases === 'number' && !isNaN(customer.purchases)) ? customer.purchases : 0;
                const totalSpent = (typeof customer.totalSpent === 'number' && !isNaN(customer.totalSpent)) ? customer.totalSpent : 0;
                const phone = customer.phone || 'Sin teléfono';
                const email = customer.email || 'Sin email';
                return `
                <div class="customer-item">
                    <div class="customer-info">
                        <strong>${customer.name}</strong>
                        <span>${phone}</span>
                        <span>${email}</span>
                    </div>
                    <div class="customer-stats">
                        <span>Compras: ${purchases}</span>
                        <span>Total: ${formatCurrency(totalSpent)}</span>
                    </div>
                </div>`;
            }).join('');
        }
        window.searchCustomersInUtility = searchCustomersInUtility;

        // Agregar cliente desde Utilidades
        async function addCustomerFromUtility() {
            const name = (document.getElementById('utility-customer-name')?.value || '').trim();
            const idNumber = (document.getElementById('utility-customer-id')?.value || '').trim();
            const phone = (document.getElementById('utility-customer-phone')?.value || '').trim();
            const email = (document.getElementById('utility-customer-email')?.value || '').trim();

            // Validaciones básicas
            if (!name) {
                showToast('error', 'Error', 'El nombre del cliente es obligatorio');
                return;
            }
            // Verificar duplicado por nombre o cédula
            if (customers.find(c => c.name.toLowerCase() === name.toLowerCase())) {
                showToast('error', 'Error', 'Ya existe un cliente con este nombre');
                return;
            }
            if (idNumber && customers.find(c => (c.idNumber || '').toLowerCase() === idNumber.toLowerCase())) {
                showToast('error', 'Error', 'Ya existe un cliente con esta cédula/NIT');
                return;
            }
            // Validación sencilla de correo (opcional)
            if (email && !/^\S+@\S+\.\S+$/.test(email)) {
                showToast('error', 'Error', 'Ingrese un correo electrónico válido');
                return;
            }

            try {
                await window.apiPost('/customers', { name, email, phone, address: '' });
                showToast('success', 'Cliente agregado', `Se agregó "${name}" (Servidor)`);
            } catch (e) {
                showToast('error', 'Error', 'No se pudo guardar en el servidor');
                return;
            }

            // Limpiar campos
            const ids = ['utility-customer-name','utility-customer-id','utility-customer-phone','utility-customer-email'];
            ids.forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });

            // Actualizar UI
            await updateCustomersPanel();
        }
        
        async function updateExpensesPanel() {
            const expensesList = document.getElementById('utility-expenses-list');
            if (!expensesList) return;
            
            // Filtrar por tienda si no es admin
            if (window.USE_API && window.apiGet) {
                try {
                    const serverExpenses = await window.apiGet('/expenses');
                    if (Array.isArray(serverExpenses)) {
                        expenses = serverExpenses.map(e => ({ ...e, amount: Number(e.amount) }));
                    }
                } catch (e) {
                    console.warn('No se pudieron cargar gastos del servidor:', e);
                }
            }
            let expensesToShow = expenses;
            if (currentUser && currentUser.role !== 'admin') {
                expensesToShow = expenses.filter(e => e.store === currentUser.store);
            }

            expensesList.innerHTML = expensesToShow.map(expense => `
                <div class="expense-item">
                    <div class="expense-info">
                        <strong>${expense.description}</strong>
                        <span>${expense.category}</span>
                        <span>${new Date(expense.date).toLocaleDateString()}</span>
                    </div>
                    <div class="expense-amount">
                        ${formatCurrency(expense.amount)}
                    </div>
                </div>
            `).join('');
        }

        // Registrar gasto desde utilidades
        async function addExpenseFromUtility() {
            const panel = document.getElementById('expenses-panel');
            const descriptionEl = panel ? (panel.querySelector('#expense-description-utility') || panel.querySelector('#expense-description')) : (document.getElementById('expense-description-utility') || document.getElementById('expense-description-main') || document.getElementById('expense-description'));
            const amountEl = panel ? panel.querySelector('#expense-amount') : document.getElementById('expense-amount');
            const dateEl = panel ? panel.querySelector('#expense-date') : document.getElementById('expense-date');

            const description = descriptionEl ? descriptionEl.value.trim() : '';
            let amount = amountEl ? parsePriceInput(amountEl.value || '') : 0;
            if (settings.currency === 'COP' && amount > 0 && amount < 1000) {
                amount = amount * 1000;
            }
            const dateValue = (dateEl && dateEl.value) ? new Date(dateEl.value).toISOString() : new Date().toISOString();
            const category = 'general';

            if (!description || amount <= 0) {
                alert('Complete la descripción y el monto correctamente');
                return;
            }

            const expensePayload = {
                description,
                amount,
                category,
                date: dateValue,
                store: currentUser.store
            };

            if (window.USE_API && window.apiPost) {
                try {
                    const saved = await window.apiPost('/expenses', expensePayload);
                    if (saved && saved.id) {
                        expenses.unshift({ ...saved, user: currentUser.username });
                    } else {
                        expenses.unshift({ id: Date.now().toString(), ...expensePayload, user: currentUser.username });
                    }
                } catch (e) {
                    console.warn('Fallo guardando gasto en servidor, usando local:', e);
                    expenses.unshift({ id: Date.now().toString(), ...expensePayload, user: currentUser.username });
                }
            } else {
                expenses.unshift({ id: Date.now().toString(), ...expensePayload, user: currentUser.username });
            }

            // Registrar movimiento de caja
            if (cashRegister.isOpen) {
                registerCashMovement(
                    `Gasto: ${description}`,
                    0,
                    amount,
                    'expense'
                );
            }

            saveToLocalStorage();
            await updateExpensesPanel();
            const expensesListEl = document.getElementById('expenses-list');
            if (expensesListEl) {
                // Actualizar también la lista de la pantalla dedicada si existe
                updateExpensesList();
            }

            if (descriptionEl) descriptionEl.value = '';
            if (amountEl) amountEl.value = '';
            if (dateEl) dateEl.value = '';

            alert('Gasto registrado correctamente');
        }

        // Panel de Vales
        async function updateVouchersPanel() {
            const vouchersList = document.getElementById('utility-vouchers-list');
            if (!vouchersList) return;

            if (window.USE_API && window.apiGet) {
                try {
                    const serverVouchers = await window.apiGet('/vouchers');
                    if (Array.isArray(serverVouchers)) {
                        vouchers = serverVouchers.map(v => ({ ...v, amount: Number(v.amount) }));
                    }
                } catch (e) {
                    console.warn('No se pudieron cargar vales del servidor:', e);
                }
            }
            let vouchersToShow = vouchers;
            if (currentUser && currentUser.role !== 'admin') {
                vouchersToShow = vouchers.filter(v => v.store === currentUser.store);
            }

            vouchersList.innerHTML = vouchersToShow.map(voucher => `
                <div class="expense-item">
                    <div class="expense-info">
                        <strong>${voucher.description}</strong>
                        <span>${voucher.employee || 'Sin empleado'}</span>
                        <span>${new Date(voucher.date).toLocaleDateString()}</span>
                    </div>
                    <div class="expense-amount">
                        ${formatCurrency(voucher.amount)}
                    </div>
                </div>
            `).join('');
        }

        // Registrar vale desde utilidades
        async function addVoucherFromUtility() {
            const dateEl = document.getElementById('voucher-date');
            const amountEl = document.getElementById('voucher-amount');
            const employeeEl = document.getElementById('voucher-employee');
            const descriptionEl = document.getElementById('voucher-description');

            const dateValue = dateEl && dateEl.value ? new Date(dateEl.value).toISOString() : null;
            let amount = amountEl ? parsePriceInput(amountEl.value || '') : NaN;
            if (!isNaN(amount) && settings.currency === 'COP' && amount > 0 && amount < 1000) {
                amount = amount * 1000;
            }
            const employee = employeeEl ? employeeEl.value.trim() : '';
            const description = descriptionEl ? descriptionEl.value.trim() : '';

            if (!dateValue || isNaN(amount) || amount <= 0 || !description) {
                alert('Complete todos los campos');
                return;
            }

            const payload = {
                date: dateValue,
                amount,
                description,
                employee,
                store: currentUser.store
            };

            if (window.USE_API && window.apiPost) {
                try {
                    const saved = await window.apiPost('/vouchers', payload);
                    if (saved && saved.id) {
                        vouchers.unshift(saved);
                    } else {
                        vouchers.unshift({ id: Date.now().toString(), ...payload });
                    }
                } catch (e) {
                    console.warn('Fallo guardando vale en servidor, usando local:', e);
                    vouchers.unshift({ id: Date.now().toString(), ...payload });
                }
            } else {
                vouchers.unshift({ id: Date.now().toString(), ...payload });
            }

            // Registrar movimiento de caja (egreso)
            if (cashRegister.isOpen) {
                registerCashMovement(
                    `Vale: ${description}${employee ? ' - ' + employee : ''}`,
                    0,
                    amount,
                    'expense'
                );
            }

            saveToLocalStorage();
            await updateVouchersPanel();

            if (dateEl) dateEl.value = '';
            if (amountEl) amountEl.value = '';
            if (employeeEl) employeeEl.value = '';
            if (descriptionEl) descriptionEl.value = '';

            alert('Vale registrado correctamente');
        }
        
        function updateRemindersPanel() {
            const remindersList = document.getElementById('utility-reminders-list');
            if (!remindersList) return;

            const items = Array.isArray(paymentReminders) ? paymentReminders : [];
            if (items.length === 0) {
                remindersList.innerHTML = '<p style="opacity:.7">No hay recordatorios. Agregue uno arriba.</p>';
                return;
            }

            remindersList.innerHTML = items.map(r => {
                const dueIn = daysUntil(r.dueDate);
                const dueInfo = (dueIn !== null) ? (dueIn > 0 ? `Faltan ${dueIn} día(s)` : (dueIn === 0 ? 'Vence hoy' : `Venció hace ${Math.abs(dueIn)} día(s)`)) : '—';
                const statusText = r.status === 'paid' ? 'Pagado' : 'Pendiente';
                const remaining = Math.max(0, parseNumber(r.amount) - parseNumber(r.paidAmount||0));
                return `
                <div class="reminder-item">
                    <div class="reminder-info">
                        <strong>${r.title}</strong>
                        <span>Fecha límite: ${r.dueDate}</span>
                        <span>Monto: ${formatCurrency(r.amount)}</span>
                        <span>${dueInfo}</span>
                        ${r.recurringMonthly ? '<span class="badge" style="background:#369703;color:#fff;padding:2px 6px;border-radius:10px;margin-left:6px">Mensual</span>' : ''}
                    </div>
                    <div class="reminder-status ${r.status}">
                        ${statusText}
                        ${r.status !== 'paid' ? `<span style="margin-left:8px">Saldo: <strong>${formatCurrency(remaining)}</strong></span>` : ''}
                        <div class="supplier-actions" style="margin-top:6px;display:flex;gap:8px;flex-wrap:wrap;">
                            ${r.status !== 'paid' ? `<button class="primary" onclick="payReminder('${r.id}')"><i class="fas fa-cash-register"></i> Pagar</button>` : ''}
                            ${r.status !== 'paid' ? `<button class="secondary" onclick="markReminderPaid('${r.id}')"><i class="fas fa-check"></i> Marcar pagado</button>` : ''}
                            <button class="danger" onclick="deleteReminder('${r.id}')"><i class="fas fa-trash"></i> Eliminar</button>
                        </div>
                    </div>
                </div>`;
            }).join('');

            // Chequear recordatorios y activar temporizador
            checkPaymentReminders();
            startPaymentReminderTimer();
        }

        async function addReminder() {
            const titleEl = document.getElementById('reminder-title');
            const dateEl = document.getElementById('reminder-date');
            const amountEl = document.getElementById('reminder-amount');
            const recurringEl = document.getElementById('reminder-recurring-monthly');
            const title = (titleEl && titleEl.value || '').trim();
            const dueDate = dateEl && dateEl.value ? dateEl.value : '';
            const amount = parseNumber(amountEl && amountEl.value);

            if (!title) { showError('Error', 'Ingrese el título del recordatorio'); return; }
            if (!dueDate) { showError('Error', 'Seleccione la fecha límite'); return; }
            if (!amount || amount <= 0) { showError('Error', 'Ingrese un monto válido'); return; }

            const reminder = {
                id: generateId('rem'),
                title,
                dueDate,
                amount,
                createdAt: new Date().toISOString(),
                status: 'pending',
                paidAmount: 0,
                paidDate: null,
                recurringMonthly: !!(recurringEl && recurringEl.checked),
                recurringDay: (() => { try { return new Date(dueDate + 'T00:00:00').getDate(); } catch (_) { return null; } })()
            };
            paymentReminders.unshift(reminder);
            saveToLocalStorage();
            if (window.USE_API) {
                try {
                    const payload = mapReminderToApi(reminder);
                    const res = await window.apiPost('/payment-reminders', payload);
                    if (res && res.id) {
                        reminder.serverId = res.id;
                        reminder.id = reminder.id || String(res.id);
                        saveToLocalStorage();
                    }
                } catch (_) {}
            }
            showSuccess('Recordatorio creado', `${title}, vence: ${dueDate}`);
            if (titleEl) titleEl.value = '';
            if (dateEl) dateEl.value = '';
            if (amountEl) amountEl.value = '';
            if (recurringEl) recurringEl.checked = false;
            updateRemindersPanel();
        }

        async function payReminder(reminderId) {
            const r = paymentReminders.find(x => x.id === reminderId);
            if (!r) { showError('Error', 'Recordatorio no encontrado'); return; }
            const remaining = Math.max(0, parseNumber(r.amount) - parseNumber(r.paidAmount||0));
            const amtStr = prompt(`Monto a pagar (saldo: ${formatCurrency(remaining)})`, String(remaining));
            const amount = parseNumber(amtStr);
            if (!amount || amount <= 0) { showError('Error', 'Ingrese un monto válido'); return; }

            const newPaid = parseNumber(r.paidAmount||0) + amount;
            r.paidAmount = newPaid;
            if (newPaid >= parseNumber(r.amount)) {
                if (r.recurringMonthly) {
                    const nextDue = nextMonthSameDay(r.dueDate, r.recurringDay);
                    r.dueDate = nextDue;
                    r.status = 'pending';
                    r.paidAmount = 0;
                    r.paidDate = null;
                } else {
                    r.status = 'paid';
                    r.paidDate = new Date().toISOString();
                }
            } else {
                r.status = 'partial';
            }

            // Registrar movimiento de caja (egreso)
            if (cashRegister.isOpen) {
                try {
                    registerCashMovement(`Pago recordatorio: ${r.title}`, 0, amount, 'expense');
                } catch (_) { /* noop */ }
            }

            saveToLocalStorage();
            if (window.USE_API && r.serverId) {
                try {
                    const payload = mapReminderToApi(r);
                    await window.apiPost(`/payment-reminders/${r.serverId}`, payload);
                } catch (_) {}
            }
            if (r.recurringMonthly && newPaid >= parseNumber(r.amount)) {
                showSuccess('Pago registrado', `${r.title}: ${formatCurrency(amount)} · Próximo vencimiento: ${r.dueDate}`);
            } else if (r.status === 'partial') {
                showSuccess('Pago registrado', `${r.title}: ${formatCurrency(amount)} · Saldo: ${formatCurrency(parseNumber(r.amount) - newPaid)}`);
            } else {
                showSuccess('Pago registrado', `${r.title}: ${formatCurrency(amount)}`);
            }
            updateRemindersPanel();
        }

        async function markReminderPaid(reminderId) {
            const r = paymentReminders.find(x => x.id === reminderId);
            if (!r) { showError('Error', 'Recordatorio no encontrado'); return; }
            if (r.recurringMonthly) {
                const nextDue = nextMonthSameDay(r.dueDate, r.recurringDay);
                r.dueDate = nextDue;
                r.status = 'pending';
                r.paidAmount = 0;
                r.paidDate = null;
            } else {
                r.status = 'paid';
                r.paidAmount = parseNumber(r.amount);
                r.paidDate = new Date().toISOString();
            }
            saveToLocalStorage();
            if (window.USE_API && r.serverId) {
                try {
                    const payload = mapReminderToApi(r);
                    await window.apiPost(`/payment-reminders/${r.serverId}`, payload);
                } catch (_) {}
            }
            if (r.recurringMonthly) {
                showInfo('Marcado como pagado', `${r.title} · Próximo vencimiento: ${r.dueDate}`);
            } else {
                showInfo('Marcado como pagado', r.title);
            }
            updateRemindersPanel();
        }

        async function deleteReminder(reminderId) {
            const id = String(reminderId || '').trim();
            const idx = paymentReminders.findIndex(x => String(x.id) === id);
            if (idx === -1) { showError('Error', 'No se encontró el recordatorio'); return; }
            const r = paymentReminders[idx];
            const ok = confirm(`Eliminar recordatorio: ${r.title}?`);
            if (!ok) return;
            paymentReminders.splice(idx, 1);
            saveToLocalStorage();
            if (window.USE_API && r.serverId) {
                try {
                    await window.apiDelete(`/payment-reminders/${r.serverId}`);
                } catch (_) {}
            }
            showSuccess('Eliminado', r.title);
            updateRemindersPanel();
        }

        function checkPaymentReminders() {
            try {
                (paymentReminders || []).forEach(r => {
                    if (r.status === 'paid') return;
                    const d = daysUntil(r.dueDate);
                    if (d === 2) {
                        showWarning('Recordatorio de Pago', `${r.title}: vence en 2 días (${r.dueDate})`);
                    } else if (d === 0) {
                        showInfo('Vence hoy', `${r.title}: ${formatCurrency(r.amount)} vence hoy (${r.dueDate})`);
                    }
                });
            } catch (e) { /* noop */ }
        }

        let paymentReminderTimer = null;
        function startPaymentReminderTimer() {
            if (paymentReminderTimer) return;
            paymentReminderTimer = setInterval(() => {
                checkPaymentReminders();
            }, 60 * 60 * 1000);
        }
        
        function updateSuppliersPanel() {
            const suppliersList = document.getElementById('utility-suppliers-list');
            if (!suppliersList) return;

            const items = (Array.isArray(supplierPayments) ? supplierPayments : []);
            if (items.length === 0) {
                suppliersList.innerHTML = '<p style="opacity:.7">No hay pagos programados. Agregue uno arriba.</p>';
                return;
            }
            suppliersList.innerHTML = items.map(p => {
                const rem = remainingBalance(p);
                const nextInst = nextUnpaidInstallment(p);
                const nextInfo = nextInst ? `${nextInst.dueDate} · ${formatCurrency(nextInst.amount)}` : '—';
                return `
                <div class="supplier-item">
                    <div class="supplier-info">
                        <strong>${p.supplierName}</strong>
                        <span>Estado: ${p.status}</span>
                        <span>Vence: ${nextInst ? nextInst.dueDate : p.installments[p.installments.length-1]?.dueDate || '—'}</span>
                    </div>
                    <div class="supplier-balance">
                        <span>Total: ${formatCurrency(p.totalAmount)}</span>
                        <span>Saldo: <strong>${formatCurrency(rem)}</strong></span>
                        <span>Próxima cuota: ${nextInfo}</span>
                        <div class="supplier-actions" style="margin-top:6px;display:flex;gap:8px;flex-wrap:wrap;">
                            <button class="primary" onclick="paySupplier('${p.id}')"><i class="fas fa-cash-register"></i> Pagar</button>
                            <button class="secondary" onclick="editSupplierInstallments('${p.id}')"><i class="fas fa-edit"></i> Editar cuotas</button>
                            <button class="secondary" onclick="markSupplierPaid('${p.id}')"><i class="fas fa-check"></i> Marcar pagado</button>
                            <button class="danger" onclick="deleteSupplierPayment('${p.id}')"><i class="fas fa-trash"></i> Eliminar</button>
                        </div>
                    </div>
                </div>`;
            }).join('');
            // Chequear recordatorios al refrescar panel
            checkSupplierPaymentReminders();
            startSupplierPaymentReminderTimer();
        }
        
        function updateEmployeesPanel() {
            const employeesList = document.getElementById('utility-employees-list');
            const employeeCount = document.getElementById('employee-count');
            if (!employeesList) return;

            // Lectura de filtros
            const nameFilterEl = document.getElementById('employee-search-name');
            const positionFilterEl = document.getElementById('employee-search-position');
            const nameFilter = nameFilterEl ? nameFilterEl.value.trim().toLowerCase() : '';
            const positionFilter = positionFilterEl ? positionFilterEl.value.trim().toLowerCase() : '';

            // Filtrar por tienda si no es admin/super_admin
            // Incluir empleados sin tienda para sincronizar visibilidad entre local y admin
            let employeesToShow = employees;
            if (currentUser && currentUser.role !== 'admin' && currentUser.role !== 'super_admin') {
                employeesToShow = employees.filter(e => !e.store || e.store === currentUser.store);
            }

            // Aplicar filtros de búsqueda
            employeesToShow = employeesToShow.filter(e => {
                const matchesName = !nameFilter || (e.name && e.name.toLowerCase().includes(nameFilter));
                const matchesPosition = !positionFilter || (e.position && e.position.toLowerCase().includes(positionFilter));
                return matchesName && matchesPosition;
            });

            // Actualizar contador
            if (employeeCount) {
                employeeCount.textContent = employeesToShow.length;
            }

            employeesList.innerHTML = employeesToShow.map(emp => `
                <div class="employee-item">
                    <div class="employee-info">
                        <strong>${emp.name}</strong>
                        <span>Cargo: ${emp.position}</span>
                        <span>Salario: ${formatCurrency(emp.salary || 0)}</span>
                        <span>Tienda: ${emp.store || 'N/A'}</span>
                        <span>Horario: ${emp.scheduleStart ? emp.scheduleStart : '--'}${emp.scheduleEnd ? ' - ' + emp.scheduleEnd : ''}</span>
                    </div>
                    <div class="employee-actions">
                        <button class="secondary btn-edit" onclick="editEmployee('${emp.id}')" title="Editar">
                            <i class="fas fa-edit"></i>
                        </button>
                        <button class="secondary btn-danger" onclick="deleteEmployee('${emp.id}')" title="Eliminar">
                            <i class="fas fa-trash"></i>
                        </button>
                        <button class="secondary btn-schedule" onclick="configureEmployeeSchedule('${emp.id}')" title="Configurar horario">
                            <i class="fas fa-clock"></i>
                        </button>
                    </div>
                </div>
            `).join('');
        }

        async function addEmployee() {
            const nameEl = document.getElementById('employee-name');
            const positionEl = document.getElementById('employee-position');
            const salaryEl = document.getElementById('employee-salary');

            const name = nameEl ? nameEl.value.trim() : '';
            const position = positionEl ? positionEl.value.trim() : '';
            const salary = salaryEl ? parseFloat(salaryEl.value) : NaN;

            if (!name || !position || isNaN(salary) || salary <= 0) {
                alert('Complete todos los campos');
                return;
            }

            // API First
            if (window.USE_API && window.apiPost) {
                try {
                    const payload = {
                        name,
                        role: position,
                        salary,
                        store: currentUser ? currentUser.store : 'store1',
                        start_date: new Date().toISOString().split('T')[0]
                    };
                    const res = await window.apiPost('/employees', payload);
                    if (res && (res.success || res.id)) {
                        await syncFetchEmployees();
                        if (nameEl) nameEl.value = '';
                        if (positionEl) positionEl.value = '';
                        if (salaryEl) salaryEl.value = '';
                        alert('Empleado agregado correctamente');
                        return;
                    }
                } catch (e) {
                    console.error('API Error adding employee:', e);
                    if (window.navigator.onLine) {
                         alert('Error agregando empleado en el servidor: ' + e.message);
                         return; // Don't fall back if online but error
                    }
                }
            }
            
            alert('Error: Operación solo permitida en línea. Verifique su conexión.');
        }

        async function editEmployee(id) {
            const emp = employees.find(e => String(e.id) === String(id));
            if (!emp) {
                console.error('Empleado no encontrado para editar:', id);
                return;
            }

            const newName = prompt('Nombre del empleado', emp.name || '');
            if (newName === null) return;
            const newPosition = prompt('Cargo', emp.position || '');
            if (newPosition === null) return;
            const salaryStr = prompt('Salario', String(emp.salary || 0));
            if (salaryStr === null) return;
            const newSalary = parseFloat(salaryStr);

            if (!newName.trim() || !newPosition.trim() || isNaN(newSalary) || newSalary <= 0) {
                alert('Complete todos los campos correctamente');
                return;
            }

            if (window.USE_API && window.POS_SESSION_TOKEN) {
                 try {
                     const payload = {
                         name: newName.trim(),
                         role: newPosition.trim(),
                         salary: newSalary
                     };
                     const res = await fetch(`${window.API_BASE}/employees/${id}`, {
                         method: 'PUT',
                         headers: { 
                            'Content-Type': 'application/json',
                            'Accept': 'application/json',
                            'X-Account-ID': window.POS_ACCOUNT_ID,
                            'Authorization': `Bearer ${window.POS_SESSION_TOKEN}`
                         },
                         body: JSON.stringify(payload)
                     });
                     if (!res.ok) throw new Error('Error actualizando');
                     
                     await syncFetchEmployees();
                     alert('Empleado actualizado');
                     return;
                 } catch(e) {
                     if (window.navigator.onLine) {
                         alert('Error servidor: ' + e.message);
                         return;
                     }
                 }
            }
            
            alert('Error: Operación solo permitida en línea.');
        }

        async function deleteEmployee(id) {
            const emp = employees.find(e => String(e.id) === String(id));
            if (!emp) {
                console.error('Empleado no encontrado:', id);
                return;
            }
            const ok = confirm(`¿Eliminar a "${emp.name}"?`);
            if (!ok) return;

            if (window.USE_API && window.apiDelete) {
                try {
                    await window.apiDelete(`/employees/${id}`);
                    await syncFetchEmployees();
                    alert('Empleado eliminado');
                    return;
                } catch(e) {
                    if (window.navigator.onLine) {
                        alert('Error servidor: ' + e.message);
                        return;
                    }
                }
            }
            
            alert('Error: Operación solo permitida en línea.');
        }
        window.deleteEmployee = deleteEmployee;

        function exportEmployeesToCSV() {
            const headers = ['ID','Nombre','Cargo','Salario','Tienda','Creado'];
            const rows = employees.map(e => [
                e.id,
                (e.name || '').replace(/\n/g,' ').replace(/"/g,'""'),
                (e.position || '').replace(/\n/g,' ').replace(/"/g,'""'),
                e.salary || 0,
                e.store || '',
                e.createdAt || ''
            ]);

            const csv = [headers.join(','), ...rows.map(r => r.map(val => typeof val === 'string' ? `"${val}"` : val).join(','))].join('\n');
            const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `empleados_${new Date().toISOString().slice(0,10)}.csv`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
        }

        // Render de asistencia dentro de Utilidades > Empleados
        function updateEmployeesAttendancePanel() {
            const tbody = document.getElementById('utility-employees-attendance-body');
            if (!tbody) return;
            tbody.innerHTML = '';

            // Filtrar empleados por tienda si el usuario no es admin/super_admin
            // Incluir empleados sin tienda para sincronizar visibilidad entre local y admin
            let employeesToShow = employees;
            if (currentUser && currentUser.role !== 'admin' && currentUser.role !== 'super_admin') {
                employeesToShow = employees.filter(e => !e.store || e.store === currentUser.store);
            }

            // Si no hay empleados
            if (employeesToShow.length === 0) {
                const tr = document.createElement('tr');
                const td = document.createElement('td');
                td.colSpan = 7;
                td.textContent = 'No hay empleados registrados';
                td.style.textAlign = 'center';
                td.style.color = '#666';
                tr.appendChild(td);
                tbody.appendChild(tr);
                return;
            }

            const todayStr = new Date().toLocaleDateString();

            employeesToShow.forEach(emp => {
                // Find all entries for this employee
                const employeeEntries = timeAttendance.filter(entry => {
                    // Check by ID first
                    const idMatch = (entry.employee_id && emp.id) && 
                                  String(entry.employee_id).trim() === String(emp.id).trim();
                    
                    // Fallback to name match (case insensitive, trimmed)
                    const entryName = (entry.user || '').toLowerCase().trim();
                    const empName = (emp.name || emp.username || '').toLowerCase().trim();
                    const nameMatch = entryName === empName;

                    return idMatch || nameMatch;
                });

                // Sort by date desc
                employeeEntries.sort((a,b) => new Date(b.clockIn) - new Date(a.clockIn));

                // Determine which entry to show
                let latest = employeeEntries.find(e => !e.clockOut); // Active session
                
                if (!latest) {
                     // Check for any entry today
                     const now = new Date();
                     const todayEntries = employeeEntries.filter(e => {
                         const d = new Date(e.clockIn);
                         return d.getDate() === now.getDate() &&
                                d.getMonth() === now.getMonth() &&
                                d.getFullYear() === now.getFullYear();
                     });
                     if (todayEntries.length > 0) {
                         latest = todayEntries[0];
                     }
                }

                const clockInTime = latest ? formatTimeHM(latest.clockIn) : '--';
                const clockOutTime = latest && latest.clockOut ? formatTimeHM(latest.clockOut) : '--';
                const status = latest ? (latest.clockOut ? 'Completado' : 'En curso') : 'Sin registro';
                const schedule = `${emp.scheduleStart ? emp.scheduleStart : '--'}${emp.scheduleEnd ? ' - ' + emp.scheduleEnd : ''}`;

                // Observación de tardanza según horario de entrada
                let observation = '--';
                if (latest && emp.scheduleStart) {
                    try {
                        const [hh, mm] = emp.scheduleStart.split(':').map(Number);
                        const sched = new Date(new Date(latest.clockIn).toLocaleDateString());
                        sched.setHours(hh, mm, 0, 0);
                        const diffMin = Math.round((new Date(latest.clockIn) - sched) / 60000);
                        if (diffMin > 0) {
                            observation = `Tarde (+${diffMin} min)`;
                        } else {
                            observation = 'A tiempo';
                        }
                    } catch (e) {
                        observation = '--';
                    }
                }

                const isClockedIn = latest && !latest.clockOut;

                const tr = document.createElement('tr');
                tr.innerHTML = `
                    <td>${emp.name || emp.username || '—'}</td>
                    <td>${clockInTime}</td>
                    <td>${clockOutTime}</td>
                    <td>${status}</td>
                    <td>${schedule}</td>
                    <td>${observation}</td>
                    <td>
                        <div class="attendance-actions">
                            ${!isClockedIn ? 
                                `<button class="secondary btn-success" onclick="clockInForEmployee('${String(emp.id).trim()}')">
                                    <i class="fas fa-sign-in-alt"></i> Entrada
                                </button>` : 
                                `<button class="secondary btn-danger" onclick="clockOutForEmployee('${String(emp.id).trim()}', '${latest.id}')">
                                    <i class="fas fa-sign-out-alt"></i> Salida
                                </button>`
                            }
                        </div>
                    </td>
                `;
                tbody.appendChild(tr);
            });
        }

// --- QR/Barcode Generator Functions (Added for Utilities) ---
window.toggleCodeOptions = function() {
    const type = document.getElementById('code-type').value;
    const contentInput = document.getElementById('code-content');
    if (type === 'qrcode') {
        contentInput.placeholder = "Texto, URL, etc.";
    } else {
        contentInput.placeholder = "Texto o números para código de barras";
    }
};

window.updateCodeSize = function(val) {
    document.getElementById('code-size-value').textContent = val + 'px';
};

window.generateCode = function() {
    const type = document.getElementById('code-type').value;
    const autoToggle = document.getElementById('code-auto-toggle');
    const isAuto = !!(autoToggle && autoToggle.checked);
    let content = document.getElementById('code-content').value;
    if (isAuto || !content) {
        content = String(Math.floor(Math.random() * 1000000)).padStart(6, '0');
        document.getElementById('code-content').value = content;
    }
    const sizeEl = document.getElementById('code-size-select') || document.getElementById('code-size-slider');
    const size = parseInt(sizeEl ? sizeEl.value : '48');
    const outputDiv = document.getElementById('code-output');
    
    if (!content) {
        alert('Por favor ingrese contenido para el código');
        return;
    }
    
    outputDiv.innerHTML = ''; // Clear previous
    
    // Crear contenedor con fondo blanco y padding (zona de silencio)
    // Ajustar padding: el usuario pidió que no sea tan grande. Usamos 10px estándar o 4px para muy pequeños.
    const padding = size < 80 ? 4 : 10;
    
    const wrapper = document.createElement('div');
    wrapper.id = 'code-wrapper';
    wrapper.style.backgroundColor = '#ffffff';
    wrapper.style.padding = padding + 'px';
    wrapper.style.display = 'inline-flex'; // Flex para alineación perfecta
    wrapper.style.flexDirection = 'column';
    wrapper.style.alignItems = 'center';
    wrapper.style.justifyContent = 'center';
    wrapper.style.borderRadius = '4px'; // Reducir radio para look más "sharp"
    outputDiv.appendChild(wrapper);

    const captionInput = document.getElementById('code-caption');
    const captionText = captionInput ? String(captionInput.value || '').trim() : '';
    if (captionText) {
        const cap = document.createElement('div');
        cap.textContent = captionText;
        const fs = Math.max(12, Math.floor(size * 0.18));
        cap.style.fontSize = fs + 'px';
        cap.style.fontWeight = '700';
        cap.style.marginBottom = '3mm';
        cap.style.textAlign = 'center';
        cap.style.maxWidth = '4cm';
        cap.style.whiteSpace = 'normal';
        cap.style.lineHeight = '1.1';
        cap.style.wordBreak = 'break-word';
        cap.style.overflow = 'hidden';
        wrapper.appendChild(cap);
    }
    if (type === 'qrcode') {
        // QRCode.js
        const qrContainer = document.createElement('div');
        qrContainer.className = 'qr-code-container';
        // Usar dimensiones CSS para el tamaño visual
        qrContainer.style.width = size + 'px';
        qrContainer.style.height = size + 'px';
        wrapper.appendChild(qrContainer);
        if (size === 64) qrContainer.style.marginTop = '-3.5mm';
        
        // Renderizar a alta resolución y luego reescalar sin suavizado para bordes nítidos
        const renderScale = 8;
        
        try {
            new QRCode(qrContainer, {
                text: content,
                width: size * renderScale,
                height: size * renderScale,
                colorDark : "#000000",
                colorLight : "#ffffff",
                correctLevel : QRCode.CorrectLevel.H
            });
            qrContainer.style.display = 'flex';
            qrContainer.style.justifyContent = 'center';
            qrContainer.style.alignItems = 'center';

            setTimeout(() => {
                const srcCanvas = qrContainer.querySelector('canvas');
                const srcImg = qrContainer.querySelector('img');
                const srcEl = srcCanvas || srcImg;
                if (!srcEl) return;

                const outCanvas = document.createElement('canvas');
                outCanvas.width = size;
                outCanvas.height = size;
                const ctx = outCanvas.getContext('2d');
                if (ctx) {
                    ctx.imageSmoothingEnabled = false;
                    ctx.clearRect(0, 0, size, size);
                    ctx.drawImage(srcEl, 0, 0, size, size);
                }

                outCanvas.style.width = '100%';
                outCanvas.style.height = '100%';
                outCanvas.style.display = 'block';
                outCanvas.style.imageRendering = 'pixelated';

                qrContainer.innerHTML = '';
                qrContainer.appendChild(outCanvas);
            }, 120);
            
        } catch (e) {
             console.error(e);
             outputDiv.innerHTML = '<p style="color:red">Error generando QR. Intente otro contenido.</p>';
        }
        const priceInput = document.getElementById('code-price');
        const priceText = priceInput ? String(priceInput.value || '').trim() : '';
        if (priceText) {
            const priceDiv = document.createElement('div');
            const digits = priceText.replace(/[^0-9]/g, '');
            const formatted = digits ? digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.') : priceText;
            priceDiv.textContent = formatted;
            const fps = Math.max(14, Math.floor(size * 0.22));
            priceDiv.style.fontSize = fps + 'px';
            priceDiv.style.fontWeight = '800';
            const mt = size <= 48 ? 1 : (size === 64 ? 3.5 : 6);
            priceDiv.style.marginTop = mt + 'mm';
            priceDiv.style.textAlign = 'center';
            priceDiv.style.maxWidth = '4cm';
            priceDiv.style.whiteSpace = 'nowrap';
            priceDiv.style.lineHeight = '1.0';
            priceDiv.style.overflow = 'hidden';
            wrapper.appendChild(priceDiv);
        }
    } else if (type === 'barcode') {
        // JsBarcode - Usar SVG para calidad infinita (Vectorial)
        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        wrapper.appendChild(svg);
        
        try {
            // Calculate bar width based on size to keep it proportional but readable
            // Aumentamos el ancho de barra mínimo para asegurar legibilidad en tamaños pequeños
            const barWidth = Math.max(1, Math.floor(size / 100) + 1); // Permitir 1px para tamaños muy pequeños
            
            // Ocultar texto si es muy pequeño para que no se vea doble o ilegible
            const showText = size >= 40; 
            
            JsBarcode(svg, content, {
                format: "CODE128",
                width: barWidth,
                height: size,
                displayValue: showText,
                fontOptions: "bold", // Negrita para mejor legibilidad
                font: "monospace",   // Fuente limpia y técnica
                textAlign: "center",
                textMargin: 2,
                fontSize: Math.max(12, size / 6), // Fuente legible
                margin: 0, // El margen lo maneja el wrapper
                background: "#ffffff",
                lineColor: "#000000"
            });
            
            // Asegurar que el SVG se comporte bien en el contenedor
            svg.style.maxWidth = '100%';
            
        } catch (e) {
            outputDiv.innerHTML = '<p style="color:red">Error generando código de barras. Verifique el contenido.</p>';
            console.error(e);
        }
    }
};

(function () {
    const STORAGE_KEY = 'POS_58MM_NORMAL_PITCH_DOTS_v1';
    const CFG_ID = 'pitch-58mm-normal-config';
    const DOTS_ID = 'pitch-58mm-normal-dots';
    const FIXED_DOTS = 216;

    function clampInt(n, min, max, fallback) {
        if (n === '' || n === null || n === undefined) return fallback;
        if (typeof n === 'string' && n.trim() === '') return fallback;
        const v = Number(n);
        if (!Number.isFinite(v)) return fallback;
        return Math.min(max, Math.max(min, Math.trunc(v)));
    }

    function readCfg() {
        try { localStorage.setItem(STORAGE_KEY, String(FIXED_DOTS)); } catch (_) {}
        return { dots: FIXED_DOTS };
    }

    function writeCfg(next) {
        try { localStorage.setItem(STORAGE_KEY, String(FIXED_DOTS)); } catch (_) {}
        return { dots: FIXED_DOTS };
    }

    function syncUI(cfg) {
        const dotsEl = document.getElementById(DOTS_ID);
        if (dotsEl) {
            dotsEl.value = String(FIXED_DOTS);
            dotsEl.disabled = true;
        }
    }

    function updateVisibility() {
        const cfgWrap = document.getElementById(CFG_ID);
        const format = document.getElementById('print-format')?.value || '58mm';
        if (cfgWrap) cfgWrap.style.display = (format === '58mm-normal') ? 'block' : 'none';
    }

    function currentCfgFromUI() {
        return writeCfg({ dots: FIXED_DOTS });
    }

    function init() {
        const cfgWrap = document.getElementById(CFG_ID);
        if (!cfgWrap) return;

        const cfg = readCfg();
        syncUI(cfg);
        updateVisibility();

        const formatEl = document.getElementById('print-format');
        if (formatEl) {
            formatEl.addEventListener('change', () => updateVisibility());
        }

        const dotsEl = document.getElementById(DOTS_ID);
        if (dotsEl) {
            dotsEl.addEventListener('change', () => syncUI(currentCfgFromUI()));
            dotsEl.addEventListener('blur', () => syncUI(currentCfgFromUI()));
        }
    }

    window.get58mmNormalPitchCfg = function () {
        return readCfg();
    };

    document.addEventListener('DOMContentLoaded', init);
})();

window.printCode = function() {
    const outputDiv = document.getElementById('code-output');
    const wrapper = document.getElementById('code-wrapper');
    const quantity = parseInt(document.getElementById('print-quantity').value) || 1;
    const format = document.getElementById('print-format').value || '58mm';
    const isQR = !!wrapper?.querySelector('.qr-code-container');
    
    if (!wrapper) return;
    
    // Clonar para manipulación segura
    const clone = wrapper.cloneNode(true);
    
    // FIX: Eliminar ID duplicado para evitar conflictos CSS y asegurar unicidad
    clone.removeAttribute('id');
    clone.classList.add('printed-code-wrapper');

    // FIX: Normalizar contenido para impresión y evitar duplicados/fantasmas
    
    // Detectar si es QR (tiene div contenedor) o Barcode (tiene SVG directo)
    const qrContainerClone = clone.querySelector('.qr-code-container');
    const svgClone = clone.querySelector('svg');

    if (qrContainerClone) {
        // --- ESTRATEGIA QR: LIMPIEZA TOTAL ---
        // 1. Encontrar la mejor fuente en el ORIGINAL (no en el clon, que puede estar sucio)
        const origQrContainer = wrapper.querySelector('.qr-code-container');
        if (origQrContainer) {
            let srcData = null;
            
            // Preferencia 1: Canvas original (tiene la data cruda de alta res)
            const origCanvas = origQrContainer.querySelector('canvas');
            if (origCanvas) {
                srcData = origCanvas.toDataURL();
            } else {
                // Preferencia 2: Imagen existente
                const origImg = origQrContainer.querySelector('img');
                if (origImg) srcData = origImg.src;
            }

            // 2. Limpiar COMPLETAMENTE el contenedor del clon
            qrContainerClone.innerHTML = '';
            
            // 3. Insertar UNA SOLA imagen limpia
            if (srcData) {
                const newImg = document.createElement('img');
                newImg.src = srcData;
                newImg.style.width = '100%';
                newImg.style.height = '100%';
                newImg.style.display = 'block';
                qrContainerClone.appendChild(newImg);
            }
        }
    } else if (svgClone) {
        // --- ESTRATEGIA BARCODE: LIMPIEZA DE BASURA ---
        // Asegurarnos de que no haya nada más que el SVG (por si acaso)
        // Eliminar cualquier hijo que NO sea el SVG
        Array.from(clone.childNodes).forEach(child => {
            if (child !== svgClone) {
                clone.removeChild(child);
            }
        });
    }

    // Repetir el contenido según la cantidad
    let repeatedContent = '';
    for (let i = 0; i < quantity; i++) {
        repeatedContent += `<div class="print-item">${clone.outerHTML}</div>`;
    }

    // Definir anchos y estilos según formato
    let cssWidth = 'auto';
    let bodyWidth = 'auto';
    let pageMargin = '0';
    let containerStyle = '';
    let itemStyle = '';
    let printedWrapperHeight = 'auto';
    let sepMm = 4; // separación por defecto para 58mm estándar
    let extraPrintCss = '';
    
    if (format === 'auto') {
        // Modo Hoja Completa (A4/Carta) - GRILLA
        bodyWidth = '100%';
        pageMargin = '10mm'; // Margen de hoja estándar
        // Flex row wrap para poner varios en una hoja
        containerStyle = `
            display: flex;
            flex-wrap: wrap;
            justify-content: center;
            align-items: flex-start;
            gap: 15px;
            padding: 10px;
        `;
        itemStyle = `
            page-break-inside: avoid;
            margin: 0;
            display: flex;
            justify-content: center;
        `;
        printedWrapperHeight = 'auto';
    } else {
        // Modo Térmico (58mm/80mm) - LISTA CONTINUA
        if (format === '58mm') {
            cssWidth = '48mm'; // Margen seguro para 58mm
            bodyWidth = '58mm';
            sepMm = 4;
        } else if (format === '80mm') {
            cssWidth = '72mm'; // Margen seguro para 80mm
            bodyWidth = '80mm';
            sepMm = 4;
        } else if (format === '58mm-normal') {
            cssWidth = '48mm';
            bodyWidth = '58mm';
            sepMm = 2;
        }
        pageMargin = '0'; // Las térmicas suelen querer margen 0
        
        containerStyle = `
            display: flex;
            flex-direction: column;
            align-items: center;
            width: 100%;
        `;
        if (isQR && (format === '58mm' || format === '58mm-normal')) {
            const pitchMm = 24 + sepMm;
            itemStyle = `
                height: ${pitchMm}mm;
                margin: 0;
                padding: 0;
                page-break-inside: avoid;
                width: 100%;
                display: flex;
                justify-content: center;
                align-items: center;
                overflow: hidden;
            `;
            printedWrapperHeight = '24mm';
            extraPrintCss = `
                .printed-code-wrapper { overflow: hidden; }
                .printed-code-wrapper > div:not(.qr-code-container) { margin: 0 !important; }
                .printed-code-wrapper .qr-code-container { margin: 0 !important; }
            `;
        } else {
            const mb = `${sepMm}mm`;
            itemStyle = `
                margin-bottom: ${mb};
                page-break-inside: avoid;
                width: 100%;
                display: flex;
                justify-content: center;
                padding-bottom: 0mm;
            `;
            printedWrapperHeight = isQR ? '24mm' : 'auto';
        }
    }

    const printWindow = window.open('', '', 'height=600,width=800');
    printWindow.document.write('<html><head><title>Imprimir Código</title>');
    printWindow.document.write(`
        <style>
            body { 
                margin: 0; 
                padding: 0;
                background-color: #ffffff; 
                width: ${bodyWidth};
            }
            .print-container {
                ${containerStyle}
            }
            .print-item {
                ${itemStyle}
            }
            .printed-code-wrapper {
                background-color: #ffffff !important;
                padding: 0px !important; 
                -webkit-print-color-adjust: exact;
                print-color-adjust: exact;
                max-width: ${format === 'auto' ? 'none' : cssWidth};
                height: ${printedWrapperHeight};
                box-sizing: border-box;
                margin: 0 auto;
                /* Asegurar que el contenido se comporte bien */
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: center;
            }
            img, canvas, svg { 
                max-width: 100%; 
                height: auto; 
                image-rendering: pixelated; 
                image-rendering: crisp-edges; 
            }
            ${extraPrintCss}
            @media print {
                @page { margin: ${pageMargin}; size: ${format === 'auto' ? 'auto' : ((format === '58mm' || format === '58mm-normal') ? '58mm auto' : '80mm auto')}; }
                body { background-color: #ffffff; width: ${bodyWidth}; }
                .printed-code-wrapper { border: none; }
                .print-item { page-break-after: auto; } /* Dejar que fluya natural */
            }
        </style>
    `);
    printWindow.document.write('</head><body>');
    printWindow.document.write('<div class="print-container">');
    printWindow.document.write(repeatedContent);
    printWindow.document.write('</div>');
    printWindow.document.write('</body></html>');
    printWindow.document.close();
    printWindow.focus();
    setTimeout(() => {
        printWindow.print();
        printWindow.close();
    }, 500);
};

// Botón inteligente: detecta Android para RawBT, PC/iOS para impresión estándar
window.smartPrint = async function() {
    try {
        const ua = navigator.userAgent || '';
        const uad = navigator.userAgentData;
        const platform = (uad && uad.platform) ? String(uad.platform).toLowerCase() : '';
        const isAndroid = /android/i.test(ua) || platform.includes('android');
        const isIOS = /iphone|ipad|ipod/i.test(ua) || platform.includes('ios');
        
        if (isAndroid && typeof window.printCodeRawBT === 'function') {
            try {
                await window.printCodeRawBT();
                return;
            } catch (_) {
                // Fallback a impresión estándar si RawBT falla
            }
        }
        // Para Windows/Mac/Linux/iOS usar impresión estándar
        if (typeof window.printCode === 'function') {
            window.printCode();
        }
    } catch (err) {
        try { window.printCode(); } catch (_) {}
    }
};

// === IMPRESIÓN TÉRMICA WINDOWS (Epson y compatibles con driver instalado) ===
    window.printReceiptWindows = function(sale) {
        // Usa el mismo pipeline HTML→SVG→Canvas que RawBT para máxima nitidez.
        // Renderiza a 640px (80mm a 203 DPI nativo de Epson) y abre ventana de impresión con la imagen PNG.
        try {
            if (!sale) return;

            const escapeHtml = (t) => {
                if (t === null || t === undefined) return '';
                return String(t).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#039;');
            };
            const formatCurrency = (n) => {
                try {
                    if (settings.currency === 'COP')
                        return new Intl.NumberFormat('es-CO',{style:'currency',currency:'COP',minimumFractionDigits:0}).format(n);
                    return new Intl.NumberFormat('en-US',{style:'currency',currency:settings.currency||'USD'}).format(n);
                } catch(_) { return '$'+Number(n).toFixed(2); }
            };
            const formatPaymentMethod = (m) => escapeHtml(({efectivo:'Efectivo',tarjeta:'Tarjeta',transferencia:'Transferencia',credito:'Crédito',mixto:'Mixto'}[m]||m));

            const width = '640px'; // 80mm × 203 DPI ÷ 25.4 ≈ 640px (resolución nativa Epson)
            const businessName    = (settings&&(settings.invoiceBusinessName||settings.storeName))||'TecnologyMaps';
            const businessNit     = (settings&&settings.invoiceNit)||'';
            const businessAddress = (settings&&settings.invoiceAddress)||'';
            const footerMessage   = (settings&&settings.invoiceFooterMessage)||'¡Gracias por su compra!';
            const subtotal        = sale.subtotal !== undefined ? sale.subtotal : (sale.total+(sale.discount||0));
            const discount        = sale.discount||0;
            const iva             = sale.iva||0;

            let itemsHTML = '';
            if (sale.items && Array.isArray(sale.items)) {
                sale.items.forEach(item => {
                    const mode = item.unitMode||'unit';
                    let effQty = Number(item.quantity||0);
                    let qtyLabel = String(effQty);
                    if (mode==='kg'){ effQty=Number(item.weightKg||0); qtyLabel=effQty.toFixed(3)+'kg'; }
                    else if (mode==='g'){ const g=Number(item.weightGrams||0); effQty=g/1000; qtyLabel=g+'g'; }
                    const lineTotal = item.price * effQty;
                    let extras = '';
                    if (item.imei)       extras+=`<br><small>IMEI: ${escapeHtml(item.imei)}</small>`;
                    if (item.discount>0) extras+=` <small>(-${item.discount}%)</small>`;
                    itemsHTML+=`<tr>
                        <td style="padding:5px 0;width:55%;word-wrap:break-word;line-height:1.3;">${escapeHtml(item.name)}${extras}</td>
                        <td style="text-align:center;padding:5px 6px;width:15%;">${escapeHtml(qtyLabel)}</td>
                        <td style="text-align:right;padding:5px 0;width:30%;">${formatCurrency(lineTotal)}</td>
                    </tr>`;
                });
            }

            const htmlContent = `
                <div xmlns="http://www.w3.org/1999/xhtml" style="font-family:Arial,sans-serif;font-size:22px;color:#000;background:#fff;width:${width};padding:12px;box-sizing:border-box;">
                    <div style="text-align:center;margin-bottom:14px;">
                        <h2 style="margin:0;font-size:34px;font-weight:700;">${escapeHtml(businessName)}</h2>
                        ${businessNit     ? `<p style="margin:3px 0;font-size:20px;">NIT: ${escapeHtml(businessNit)}</p>` : ''}
                        ${businessAddress ? `<p style="margin:2px 0;font-size:20px;">${escapeHtml(businessAddress)}</p>` : ''}
                        <p style="margin:5px 0;font-size:22px;">Factura #${escapeHtml(sale.invoiceNumber||sale.id.substring(0,6))}</p>
                        <p style="margin:2px 0;font-size:19px;">${new Date(sale.date).toLocaleString()}</p>
                    </div>
                    <div style="border-bottom:1px dashed #000;margin-bottom:10px;"></div>
                    <p style="margin:2px 0;font-size:21px;"><strong>Cliente:</strong> ${escapeHtml(sale.customer&&sale.customer.name||'-')}</p>
                    <p style="margin:2px 0;font-size:21px;"><strong>Cajero:</strong> ${escapeHtml(sale.user||'-')}</p>
                    <div style="border-bottom:1px dashed #000;margin:8px 0;"></div>
                    <table style="width:100%;border-collapse:collapse;font-size:21px;">
                        <thead><tr style="border-bottom:1px solid #000;">
                            <th style="text-align:left;padding-bottom:5px;">Desc</th>
                            <th style="text-align:center;padding-bottom:5px;">Cant</th>
                            <th style="text-align:right;padding-bottom:5px;">Total</th>
                        </tr></thead>
                        <tbody>${itemsHTML}</tbody>
                    </table>
                    <div style="border-top:1px dashed #000;margin-top:8px;padding-top:8px;font-size:22px;">
                        <div style="display:flex;justify-content:space-between;margin-bottom:4px;"><span>Subtotal:</span><span>${formatCurrency(subtotal)}</span></div>
                        ${discount>0?`<div style="display:flex;justify-content:space-between;margin-bottom:4px;"><span>Descuento:</span><span>-${formatCurrency(discount)}</span></div>`:''}
                        ${iva>0?`<div style="display:flex;justify-content:space-between;margin-bottom:4px;"><span>IVA:</span><span>${formatCurrency(iva)}</span></div>`:''}
                        <div style="display:flex;justify-content:space-between;font-size:26px;font-weight:700;border-top:1px solid #000;padding-top:5px;margin-bottom:4px;"><span>TOTAL:</span><span>${formatCurrency(sale.total)}</span></div>
                        <div style="display:flex;justify-content:space-between;font-size:21px;"><span>Pago:</span><span>${formatPaymentMethod(sale.paymentMethod)}</span></div>
                        ${sale.paymentMethod==='efectivo'?`
                        <div style="display:flex;justify-content:space-between;font-size:21px;"><span>Recibido:</span><span>${formatCurrency(sale.cashReceived)}</span></div>
                        <div style="display:flex;justify-content:space-between;font-size:21px;"><span>Cambio:</span><span>${formatCurrency((sale.cashReceived||0)-sale.total)}</span></div>`:''}
                    </div>
                    <div style="text-align:center;margin-top:20px;font-size:20px;"><p>${escapeHtml(footerMessage)}</p></div>
                </div>`;

            const estimatedHeight = 600 + (sale.items ? sale.items.length * 70 : 200);
            const svgData = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${estimatedHeight}">
                <foreignObject width="100%" height="100%">${htmlContent}</foreignObject></svg>`;

            const img = new Image();
            img.src = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svgData)));
            img.onload = function() {
                try {
                    const canvas = document.createElement('canvas');
                    canvas.width  = 640;
                    canvas.height = estimatedHeight;
                    const ctx = canvas.getContext('2d');
                    ctx.imageSmoothingEnabled = false;
                    ctx.fillStyle = '#fff';
                    ctx.fillRect(0, 0, canvas.width, canvas.height);
                    ctx.drawImage(img, 0, 0);

                    // Threshold blanco/negro puro — igual que RawBT para máxima nitidez
                    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
                    const d = imageData.data;
                    for (let i = 0; i < d.length; i += 4) {
                        const avg = (d[i]+d[i+1]+d[i+2])/3;
                        const c = avg < 135 ? 0 : 255;
                        d[i]=d[i+1]=d[i+2]=c; d[i+3]=255;
                    }
                    ctx.putImageData(imageData, 0, 0);

                    // Recortar espacio en blanco al final
                    const scan = ctx.getImageData(0,0,canvas.width,canvas.height).data;
                    let bottom = 0;
                    for (let y = canvas.height-1; y>=0; y--) {
                        let ink = false;
                        for (let x=0; x<canvas.width; x++) {
                            const i=(y*canvas.width+x)*4;
                            if (scan[i]<250||scan[i+1]<250||scan[i+2]<250){ ink=true; break; }
                        }
                        if (ink){ bottom=y; break; }
                    }
                    const croppedH = Math.min(canvas.height, bottom+20);
                    const crop = document.createElement('canvas');
                    crop.width=canvas.width; crop.height=croppedH;
                    crop.getContext('2d').drawImage(canvas,0,0,canvas.width,croppedH,0,0,canvas.width,croppedH);
                    const pngBase64 = crop.toDataURL('image/png');

                    // Abrir ventana de impresión con la imagen PNG de alta resolución
                    const printWin = window.open('','_blank','width=700,height=500');
                    if (!printWin) { alert('Permite ventanas emergentes para imprimir'); return; }
                    printWin.document.write(`<!DOCTYPE html><html><head><meta charset="UTF-8">
<style>
  @page { size: 80mm auto; margin: 0; }
  body { margin:0; padding:0; background:#fff; }
  img  { display:block; width:80mm; height:auto; }
  @media print { body { margin:0; } img { width:80mm; } }
</style></head><body>
<img src="${pngBase64}">
<script>window.onload=function(){ window.print(); setTimeout(function(){ window.close(); },1000); };<\/script>
</body></html>`);
                    printWin.document.close();
                } catch(e) {
                    console.error('printReceiptWindows canvas error:', e);
                    alert('Error al renderizar recibo: '+e.message);
                }
            };
            img.onerror = function() { alert('Error generando imagen del recibo.'); };
        } catch(e) {
            console.error('printReceiptWindows error:', e);
            alert('Error al imprimir: '+e.message);
        }
    };

// Implementación de RawBT para Android (Versión Robusta: Imagen Unificada)
// --- NUEVA FUNCIÓN DE IMPRESIÓN DE RECIBO (RawBT / Android) ---
    // --- NUEVA FUNCIÓN DE IMPRESIÓN DE RECIBO (RawBT / Android) ---
    window.printReceiptRawBT = function(sale) {
        return new Promise((resolve, reject) => {
            // Timeout de seguridad: Si RawBT no responde o la imagen falla en 5s, resolver para no bloquear
            const safetyTimeout = setTimeout(() => {
                console.warn('printReceiptRawBT timed out');
                resolve();
            }, 5000);

            try {
                // DEBUG ALERT: Removed for production
                // alert('Generando recibo...');

                if (!sale) { 
                    clearTimeout(safetyTimeout);
                    console.warn('No sale object provided to printReceiptRawBT'); 
                    resolve(); 
                    return; 
                }

                // Helper para escapar caracteres XML/HTML (CRÍTICO para SVG)
                const escapeHtml = (text) => {
                    if (text === null || text === undefined) return '';
                    return String(text)
                        .replace(/&/g, "&amp;")
                        .replace(/</g, "&lt;")
                        .replace(/>/g, "&gt;")
                        .replace(/"/g, "&quot;")
                        .replace(/'/g, "&#039;");
                };

                // Generar HTML con estilos inline específicos para impresora térmica (58mm)
                const width = "384px"; // 58mm printer width standard
                
                // Helper de formato moneda
                const formatCurrency = (amount) => {
                    let formatted = '';
                    if (settings.currency === 'COP') {
                        formatted = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 0 }).format(amount);
                    } else {
                        formatted = new Intl.NumberFormat('en-US', { style: 'currency', currency: settings.currency }).format(amount);
                    }
                    return escapeHtml(formatted);
                };
                
                const formatPaymentMethod = (method) => {
                     const methods = { 'efectivo': 'Efectivo', 'tarjeta': 'Tarjeta', 'transferencia': 'Transferencia', 'mixto': 'Mixto' };
                     return escapeHtml(methods[method] || method);
                };

                // Datos financieros completos (para coincidir con factura de sistema)
                const subtotal = sale.subtotal !== undefined ? sale.subtotal : (sale.total + (sale.discount || 0));
                const discount = sale.discount || 0;
                const iva = sale.iva || 0;
                const businessName = (settings && (settings.invoiceBusinessName || settings.storeName)) ? String(settings.invoiceBusinessName || settings.storeName).trim() : 'TecnologyMaps';
                const businessNit = (settings && settings.invoiceNit) ? String(settings.invoiceNit).trim() : '';
                const businessAddress = (settings && settings.invoiceAddress) ? String(settings.invoiceAddress).trim() : '';
                const footerMessage = (settings && settings.invoiceFooterMessage) ? String(settings.invoiceFooterMessage).trim() : '';

                let itemsHTML = '';
                if (sale.items && Array.isArray(sale.items)) {
                    sale.items.forEach(item => {
                        const mode = item.unitMode || 'unit';
                        let effQty = Number(item.quantity || 0);
                        let qtyLabel = '';
                        if (mode === 'kg') {
                            effQty = Number(item.weightKg || 0);
                            qtyLabel = `${(isNaN(effQty)?0:effQty).toFixed(3)}kg`;
                        } else if (mode === 'g') {
                             const grams = Number(item.weightGrams || 0) || 0;
                             effQty = grams / 1000;
                             qtyLabel = `${grams}g`;
                        } else {
                            qtyLabel = `${effQty}`;
                        }
                        const subtotalItem = item.price * (isNaN(effQty) ? 0 : effQty);
                        
                        // Información extra del item (IMEI, descuento)
                        let extras = '';
                        if (item.imei) extras += `<br><small>IMEI: ${escapeHtml(item.imei)}</small>`;
                        if (item.discount > 0) extras += ` <small>(-${item.discount}%)</small>`;

                        // Filas de items compactas pero legibles
                        // FIX: word-wrap: break-word para evitar cortar palabras a la mitad
                        itemsHTML += `
                            <tr>
                                <td style="padding: 4px 0; width: 55%; word-wrap: break-word; line-height: 1.2; font-weight: normal;">${escapeHtml(item.name)}${extras}</td>
                                <td style="padding: 4px 0; text-align: center; width: 15%; vertical-align: top; font-weight: normal;">${escapeHtml(qtyLabel)}</td>
                                <td style="padding: 4px 0; text-align: right; width: 30%; vertical-align: top; font-weight: normal;">${formatCurrency(subtotalItem)}</td>
                            </tr>
                        `;
                    });
                }

                // HTML completo con estilos inline forzados
                const htmlContent = `
                    <div xmlns="http://www.w3.org/1999/xhtml" style="font-family: Roboto, Arial, sans-serif; font-size: 19px; color: black; background: white; width: ${width}; padding: 10px; box-sizing: border-box; overflow: hidden; font-weight: normal;">
                        <div style="text-align: center; margin-bottom: 15px;">
                            <h2 style="margin: 0; font-size: 30px; font-weight: 600;">${escapeHtml(businessName)}</h2>
                            ${businessNit ? `<p style="margin: 4px 0 0 0; font-size: 16px;">NIT ${escapeHtml(businessNit)}</p>` : ''}
                            ${businessAddress ? `<p style="margin: 2px 0 0 0; font-size: 16px;">${escapeHtml(businessAddress)}</p>` : ''}
                            <p style="margin: 5px 0 0 0; font-size: 18px;">Factura #${escapeHtml(sale.invoiceNumber || sale.id.substring(0, 6))}</p>
                            <p style="margin: 2px 0; font-size: 16px;">${new Date(sale.date).toLocaleString()}</p>
                        </div>
                        
                        <div style="border-bottom: 1px dashed #000; margin-bottom: 10px;"></div>
                        
                        <div style="margin-bottom: 10px; font-size: 18px;">
                            <p style="margin: 2px 0;"><strong>Cliente:</strong> ${escapeHtml(sale.customer.name)}</p>
                            <p style="margin: 2px 0;"><strong>Cajero:</strong> ${escapeHtml(sale.user)}</p>
                        </div>
                        
                        <table style="width: 100%; border-collapse: collapse; font-size: 18px;">
                            <thead>
                                <tr style="border-bottom: 1px solid #000;">
                                    <th style="text-align: left; padding-bottom: 5px;">Desc</th>
                                    <th style="text-align: center; padding-bottom: 5px;">Cant</th>
                                    <th style="text-align: right; padding-bottom: 5px;">Total</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${itemsHTML}
                            </tbody>
                        </table>
                        
                        <div style="border-top: 1px dashed #000; margin-top: 10px; padding-top: 10px; font-size: 19px;">
                            <div style="display: flex; justify-content: space-between; margin-bottom: 5px;">
                                <span>Subtotal:</span>
                                <span>${formatCurrency(subtotal)}</span>
                            </div>
                            ${discount > 0 ? `
                                <div style="display: flex; justify-content: space-between; margin-bottom: 5px;">
                                    <span>Descuento:</span>
                                    <span>-${formatCurrency(discount)}</span>
                                </div>
                            ` : ''}
                            ${iva > 0 ? `
                                <div style="display: flex; justify-content: space-between; margin-bottom: 5px;">
                                    <span>IVA:</span>
                                    <span>${formatCurrency(iva)}</span>
                                </div>
                            ` : ''}

                            <div style="display: flex; justify-content: space-between; margin-bottom: 5px; font-size: 20px; border-top: 1px solid #000; padding-top: 5px; font-weight: 500;">
                                <span>Total:</span>
                                <strong>${formatCurrency(sale.total)}</strong>
                            </div>
                            
                            <div style="display: flex; justify-content: space-between; font-size: 18px; margin-top: 5px;">
                                <span>Pago:</span>
                                <span>${formatPaymentMethod(sale.paymentMethod)}</span>
                            </div>
                            ${sale.paymentMethod === 'efectivo' ? `
                                <div style="display: flex; justify-content: space-between; font-size: 18px;">
                                    <span>Recibido:</span>
                                    <span>${formatCurrency(sale.cashReceived)}</span>
                                </div>
                                <div style="display: flex; justify-content: space-between; font-size: 18px;">
                                    <span>Cambio:</span>
                                    <span>${formatCurrency(sale.cashReceived - sale.total)}</span>
                                </div>
                            ` : ''}
                        </div>
                        
                        <div style="text-align: center; margin-top: 30px; font-size: 16px;">
                            <p>${footerMessage ? escapeHtml(footerMessage) : '¡Gracias por su compra!'}</p>
                        </div>
                    </div>
                `;
                
                // Construir SVG
                // Reducir altura estimada para ser más eficiente antes del recorte
                const estimatedHeight = 500 + (sale.items ? sale.items.length * 60 : 200);
                
                const svgData = `
                    <svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${estimatedHeight}">
                        <foreignObject width="100%" height="100%">
                            ${htmlContent}
                        </foreignObject>
                    </svg>
                `;

                // Crear imagen desde SVG
                const img = new Image();
                // Usar btoa para codificar en Base64 de forma segura
                const svgBase64 = btoa(unescape(encodeURIComponent(svgData)));
                img.src = 'data:image/svg+xml;base64,' + svgBase64;
                
                img.onload = function() {
                    try {
                        // Renderizar en Canvas
                        const canvas = document.createElement('canvas');
                        canvas.width = 384; // 58mm printer width
                        canvas.height = estimatedHeight; 
                        
                        const ctx = canvas.getContext('2d');
                        
                        // Configuración de Nitidez
                        ctx.imageSmoothingEnabled = false;
                        ctx.fillStyle = '#ffffff';
                        ctx.fillRect(0, 0, canvas.width, canvas.height);
                        
                        ctx.drawImage(img, 0, 0);
                        
                        // Filtro Threshold (Blanco/Negro Puro) para nitidez máxima
                        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
                        const data = imageData.data;
                        for (let i = 0; i < data.length; i += 4) {
                            const avg = (data[i] + data[i + 1] + data[i + 2]) / 3;
                            const color = avg < 135 ? 0 : 255;
                            data[i] = data[i+1] = data[i+2] = color;
                        }
                        ctx.putImageData(imageData, 0, 0);

                        // Recortar espacio en blanco al final para evitar alimentación extra de papel
                        const w = canvas.width, h = canvas.height;
                        const scan = ctx.getImageData(0, 0, w, h).data;
                        let bottom = 0;
                        for (let y = h - 1; y >= 0; y--) {
                            let ink = false;
                            const rowStart = y * w * 4;
                            for (let x = 0; x < w; x++) {
                                const i = rowStart + x * 4;
                                // Detectar no-blanco
                                if (scan[i] < 250 || scan[i + 1] < 250 || scan[i + 2] < 250) {
                                    ink = true;
                                    break;
                                }
                            }
                            if (ink) { bottom = y; break; }
                        }
                        // Reducimos el padding final a 5px para cortar casi inmediatamente después del texto
                        const tailPadding = 5;
                        const croppedHeight = Math.max(1, Math.min(h, bottom + tailPadding));
                        let base64Data;
                        if (croppedHeight < h) {
                            const cropCanvas = document.createElement('canvas');
                            cropCanvas.width = w;
                            cropCanvas.height = croppedHeight;
                            const cropCtx = cropCanvas.getContext('2d');
                            cropCtx.imageSmoothingEnabled = false;
                            cropCtx.drawImage(canvas, 0, 0, w, croppedHeight, 0, 0, w, croppedHeight);
                            base64Data = cropCanvas.toDataURL('image/png');
                        } else {
                            base64Data = canvas.toDataURL('image/png');
                        }
                        
                        // Abrir RawBT
                        // Usamos window.location.href directamente
                        // alert('Abriendo RawBT...');
                        window.location.href = 'rawbt:' + base64Data;
                        
                        clearTimeout(safetyTimeout);
                        resolve();
                    } catch (renderError) {
                        console.error('Error renderizando recibo en canvas:', renderError);
                        alert('Error interno al procesar imagen del recibo.');
                        clearTimeout(safetyTimeout);
                        resolve();
                    }
                };
                
                img.onerror = function(e) {
                    console.error('Error generando recibo SVG', e);
                    alert('Error: No se pudo generar la imagen del recibo. Posiblemente caracteres inválidos en el nombre del producto.');
                    clearTimeout(safetyTimeout);
                    resolve();
                };
            } catch (mainError) {
                console.error('Excepción en printReceiptRawBT:', mainError);
                alert('Error inesperado al imprimir: ' + mainError.message);
                clearTimeout(safetyTimeout);
                resolve();
            }
        });
    };

    window.printCodeRawBT = async function() {    const wrapper = document.getElementById('code-wrapper');
    const quantity = parseInt(document.getElementById('print-quantity').value) || 1;
    
    if (!wrapper) return;

    // Helper: Convertir SVG string a Image Element
    const svgToImg = (svgString) => {
        return new Promise((resolve, reject) => {
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = reject;
            img.src = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svgString)));
        });
    };

    // Helper: Convertir cualquier fuente (img/canvas/svg) a una única imagen Base64 (JPG)
    const generatePrintImage = async () => {
        // 1. Obtener la fuente visual
        let sourceImg = null;
        const svg = wrapper.querySelector('svg');
        const canvas = wrapper.querySelector('canvas');
        const img = wrapper.querySelector('img');

        if (svg) {
            const serializer = new XMLSerializer();
            let svgString = serializer.serializeToString(svg);
            if (!svgString.match(/^<svg[^>]+xmlns="http\:\/\/www\.w3\.org\/2000\/svg"/)) {
                svgString = svgString.replace(/^<svg/, '<svg xmlns="http://www.w3.org/2000/svg"');
            }
            sourceImg = await svgToImg(svgString);
        } else if (canvas) {
            sourceImg = canvas; // Canvas actúa como imagen en drawImage
        } else if (img) {
            sourceImg = img;
        }

        if (!sourceImg) throw new Error("No source image found");

        // 2. Configurar dimensiones para 58mm (384px ancho estándar)
        const printerWidth = 384; 
        // Escalar manteniendo ratio
        const srcWidth = sourceImg.width || sourceImg.clientWidth || 300;
        const srcHeight = sourceImg.height || sourceImg.clientHeight || 150;
        
        // --- FIX: RESPETAR TAMAÑO DEL SLIDER & CORREGIR DPI ---
        // Obtenemos el tamaño deseado por el usuario (en px visuales de pantalla)
        const sizeEl = document.getElementById('code-size-select') || document.getElementById('code-size-slider');
        const sliderValue = parseInt(sizeEl ? sizeEl.value : '48') || 48;
        
        // CORRECCIÓN DPI & NITIDEZ EXTREMA:
        // Las impresoras térmicas son de baja resolución (203dpi), por lo que necesitamos enviar
        // una imagen con píxeles "gordos" y nítidos.
        // ESTRATEGIA: Mantener tamaño seleccionado como destino y usar alta resolución en la fuente
        const isQRPre = !!document.getElementById('code-wrapper')?.querySelector('.qr-code-container');
        const userSize = isQRPre ? (sliderValue * 2) : sliderValue; 
        
        // Definimos un margen de seguridad (0px según especificación para no añadir márgenes extra)
        const safeMargin = 0;
        const isBarcode = !!wrapper.querySelector('svg');
        const maxContentWidth = isBarcode ? Math.min(printerWidth - safeMargin, Math.round((203 * (28 / 25.4)) / 8) * 8)
                                          : (printerWidth - safeMargin);
        
        const targetWidth = Math.min(userSize, maxContentWidth);

        // NITIDEZ: Forzar dimensiones enteras para evitar sub-pixel rendering (borroso)
        let finalTargetWidth = Math.floor(targetWidth);
        const scaleFactor = finalTargetWidth / srcWidth;
        let contentHeight = Math.floor(srcHeight * scaleFactor);
        finalTargetWidth = Math.max(8, Math.round(finalTargetWidth / 8) * 8);
        contentHeight = Math.max(8, Math.round(contentHeight / 8) * 8);
        const isQR = !!document.getElementById('code-wrapper')?.querySelector('.qr-code-container');
        if (isQR) {
            contentHeight = finalTargetWidth;
        }
        const format = (document.getElementById('print-format')?.value || '58mm');
        const is58mmNormal = format === '58mm-normal';
        const pitchCfg = (is58mmNormal && typeof window.get58mmNormalPitchCfg === 'function')
            ? window.get58mmNormalPitchCfg()
            : { dots: 216 };
        let labelBodyPx = 0;
        let labelPitchPx = 0;
        if (is58mmNormal) {
            labelBodyPx = 192;
            labelPitchPx = pitchCfg.dots || 216;
        } else {
            const dpi = 203;
            const gapMm = 4;
            labelBodyPx = Math.round((dpi * (24 / 25.4)) / 8) * 8;
            const gapPx = Math.round((dpi * (gapMm / 25.4)) / 8) * 8;
            labelPitchPx = labelBodyPx + gapPx;
        }
        const maxContentHeight = Math.max(8, labelBodyPx - safeMargin);
        if (contentHeight > maxContentHeight) {
            const fit = maxContentHeight / contentHeight;
            contentHeight = Math.floor(contentHeight * fit);
            finalTargetWidth = Math.floor(finalTargetWidth * fit);
        }

        // 3. Crear Canvas Gigante para todas las copias
        const trailingBlankPx = 0;
        const totalHeight = is58mmNormal
            ? ((labelPitchPx * quantity) + trailingBlankPx)
            : (labelPitchPx * quantity + trailingBlankPx);
        
        const finalCanvas = document.createElement('canvas');
        finalCanvas.width = printerWidth;
        finalCanvas.height = totalHeight;
        const ctx = finalCanvas.getContext('2d');

        // CALIDAD SUPREMA: Desactivar TODO suavizado
        ctx.imageSmoothingEnabled = false;
        ctx.mozImageSmoothingEnabled = false;
        ctx.webkitImageSmoothingEnabled = false;
        ctx.msImageSmoothingEnabled = false;

        // Fondo Blanco PURO
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, finalCanvas.width, finalCanvas.height);

        const caption = (document.getElementById('code-caption') && document.getElementById('code-caption').value || '').trim();
        let fontSize = Math.max(12, Math.floor(finalTargetWidth * 0.22));
        const captionMaxWidthPx = Math.max(8, Math.round((203 * (40 / 25.4)) / 8) * 8);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillStyle = '#000000';
        let lines = [];
        if (caption) {
            ctx.font = `bold ${fontSize}px Arial`;
            let w = ctx.measureText(caption).width;
            while (w > captionMaxWidthPx - 6 && fontSize > 10) {
                fontSize -= 1;
                ctx.font = `bold ${fontSize}px Arial`;
                w = ctx.measureText(caption).width;
            }
            if (w > captionMaxWidthPx - 6 && caption.includes(' ')) {
                const mid = Math.floor(caption.length / 2);
                let split = caption.lastIndexOf(' ', mid);
                if (split === -1) split = caption.indexOf(' ', mid);
                if (split !== -1) {
                    lines = [caption.slice(0, split).trim(), caption.slice(split).trim()];
                    let ok = false;
                    while (!ok && fontSize > 10) {
                        ctx.font = `bold ${fontSize}px Arial`;
                        const w1 = ctx.measureText(lines[0]).width;
                        const w2 = ctx.measureText(lines[1]).width;
                        if (w1 <= captionMaxWidthPx - 6 && w2 <= captionMaxWidthPx - 6) ok = true;
                        else fontSize -= 1;
                    }
                }
            }
            if (lines.length === 0) lines = [caption];
        }
        let captionHeight = caption ? (lines.length * (fontSize + 2)) : 0;
        captionHeight = caption ? Math.max(8, Math.round(captionHeight / 8) * 8) : 0;
        const mmToDots = (mm) => is58mmNormal ? Math.round(mm * 8) : (Math.round((203 * (mm / 25.4)) / 8) * 8);
        const selectedSize = parseInt(document.getElementById('code-size-select')?.value || '48', 10);
        const captionGapPx = selectedSize <= 48 ? mmToDots(1) : mmToDots(3);
        const shiftUpPx = 0;
        const shiftRightPx = is58mmNormal ? 16 : (Math.round((203 * (2 / 25.4)) / 8) * 8);
        const priceReserveMinPx = mmToDots(6);
        const priceRaw = (document.getElementById('code-price') && document.getElementById('code-price').value || '').trim();
        let priceLines = [];
        let priceFont = Math.max(12, Math.floor(finalTargetWidth * 0.28));
        if (priceRaw) {
            const digitsP = priceRaw.replace(/[^0-9]/g, '');
            const priceDraw = digitsP ? digitsP.replace(/\B(?=(\d{3})+(?!\d))/g, '.') : priceRaw;
            ctx.font = `bold ${priceFont}px Arial`;
            let wp = ctx.measureText(priceDraw).width;
            while (wp > captionMaxWidthPx - 6 && priceFont > 12) {
                priceFont -= 1;
                ctx.font = `bold ${priceFont}px Arial`;
                wp = ctx.measureText(priceDraw).width;
            }
            priceLines = [priceDraw];
        }
        let priceHeight = priceRaw ? (priceLines.length * (priceFont + 2)) : 0;
        priceHeight = Math.max(0, Math.round(priceHeight / 8) * 8);
        const priceReservedPx = Math.max(priceReserveMinPx, priceHeight);
        let available = Math.max(8, labelBodyPx - captionHeight - captionGapPx - priceReservedPx);
        if (contentHeight > available) {
            const fit = available / contentHeight;
            contentHeight = Math.max(8, Math.floor(contentHeight * fit));
            finalTargetWidth = Math.max(8, Math.floor(finalTargetWidth * fit));
        }
        // Cuantizar a múltiplos de 8 para evitar deriva vertical
        contentHeight = Math.max(8, Math.round(contentHeight / 8) * 8);
        finalTargetWidth = Math.max(8, Math.round(finalTargetWidth / 8) * 8);
        let yOffsetAcc = 0;
        for (let i = 0; i < quantity; i++) {
            const pitchNow = is58mmNormal
                ? labelPitchPx
                : labelPitchPx;
            const yOffset = is58mmNormal ? yOffsetAcc : (i * labelPitchPx);
            // Texto al inicio del cuerpo, sin márgenes internos
            let textY = yOffset;
            if (!is58mmNormal) textY = Math.max(0, textY - (textY % 8));
            // Altura del QR dentro del cuerpo (cuadrado) y centrado horizontal
            const qrMaxSide = Math.max(8, Math.round((labelBodyPx - captionHeight - captionGapPx - priceReservedPx) / 8) * 8);
            const qrSide = isQR ? Math.min(qrMaxSide, finalTargetWidth) : contentHeight;
            const drawWidth = isQR ? qrSide : finalTargetWidth;
            const drawHeight = isQR ? qrSide : contentHeight;
            let yPos = caption ? (textY + captionHeight + captionGapPx) : yOffset;
            if (selectedSize === 64) yPos -= mmToDots(3.5);
            if (!is58mmNormal) yPos = Math.max(0, yPos - (yPos % 8));
            let xPos = Math.floor((printerWidth - drawWidth) / 2);
            if (caption) {
                ctx.font = `bold ${fontSize}px Arial`;
                const xCenter = Math.floor(xPos + (drawWidth / 2));
                for (let li = 0; li < lines.length; li++) {
                    let ly = textY + li * (fontSize + 2);
                    if (!is58mmNormal) ly = Math.max(0, ly - (ly % 8));
                    ctx.fillText(lines[li], xCenter, ly);
                }
            }
            ctx.drawImage(sourceImg, xPos, yPos, drawWidth, drawHeight);
            if (priceReservedPx > 0) {
                const xCenter = Math.floor(xPos + (drawWidth / 2));
                ctx.font = `bold ${priceFont}px Arial`;
                let py = yOffset + labelBodyPx - priceReservedPx;
                const shiftPriceUpPx = selectedSize <= 48 ? mmToDots(5) : (selectedSize === 64 ? mmToDots(3.5) : 0);
                py -= shiftPriceUpPx;
                const minPy = yPos + drawHeight + mmToDots(1);
                if (py < minPy) py = minPy;
                if (!is58mmNormal) py = Math.max(0, py - (py % 8));
                for (let pi = 0; pi < priceLines.length; pi++) {
                    let ly = py + pi * (priceFont + 2);
                    if (!is58mmNormal) ly = Math.max(0, ly - (ly % 8));
                    ctx.fillText(priceLines[pi], xCenter, ly);
                }
            }
            if (is58mmNormal) yOffsetAcc += pitchNow;
        }

        // 4. FILTRO DE UMBRAL (THRESHOLD) PARA BLANCO Y NEGRO PURO
        // Esto elimina cualquier gris y deja solo #000000 o #FFFFFF
        // Ideal para que la impresora térmica "queme" bien fuerte los puntos.
        const imageData = ctx.getImageData(0, 0, finalCanvas.width, finalCanvas.height);
        const data = imageData.data;
        for (let i = 0; i < data.length; i += 4) {
            const avg = (data[i] + data[i + 1] + data[i + 2]) / 3;
            // Umbral agresivo: si es un poco oscuro, vuélvelo NEGRO TOTAL. Si es claro, BLANCO TOTAL.
            const color = avg < 140 ? 0 : 255;
            data[i] = color;     // R
            data[i + 1] = color; // G
            data[i + 2] = color; // B
        }
        ctx.putImageData(imageData, 0, 0);

        // 5. Exportar a PNG (Sin pérdida)
        return finalCanvas.toDataURL('image/png');
    };

    generatePrintImage().then(base64Data => {
        // Volvemos al esquema 'rawbt:' directo
        // Formato: rawbt:data:image/png;base64,......
        const rawbtUrl = 'rawbt:' + base64Data;
        
        window.location.href = rawbtUrl;
        
    }).catch(err => {
        console.error(err);
        alert('Error generando imagen para impresión: ' + err.message);
    });
};

        // Configurar horario por empleado
        function configureEmployeeSchedule(id) {
            const emp = employees.find(e => String(e.id) === String(id));
            if (!emp) {
                console.error('Empleado no encontrado para horario:', id);
                return;
            }

            const startDefault = emp.scheduleStart || '09:00';
            const endDefault = emp.scheduleEnd || '18:00';

            const start = prompt('Hora de entrada (HH:MM)', startDefault);
            if (start === null) return; // cancelado
            const end = prompt('Hora de salida (HH:MM)', endDefault);
            if (end === null) return;

            const isValidTime = (t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
            if (!isValidTime(start) || !isValidTime(end)) {
                alert('Formato inválido. Use HH:MM (00-23:00-59)');
                return;
            }

            emp.scheduleStart = start;
            emp.scheduleEnd = end;
            saveToLocalStorage();
            updateEmployeesPanel();
            alert(`Horario actualizado para ${emp.name}: ${start} - ${end}`);
        }
        
        function updateReportsPanel() {
            // Deprecated in favor of updateReportsPanelAsync
            updateReportsPanelAsync();
        }

        async function updateReportsPanelAsync(isBackground = false) {
            const reportsContent = document.getElementById('reports-content');
            if (!reportsContent) return;
            const tableVisible = reportsContent.querySelector('table.report-table');
            if (tableVisible) return;
            
            // Mostrar estado de carga inicial solo si no es actualización en segundo plano
            if (!isBackground) {
                reportsContent.innerHTML = `
                    <div style="text-align: center; padding: 40px;">
                        <i class="fas fa-spinner fa-spin fa-2x"></i>
                        <p>Cargando reportes del servidor...</p>
                    </div>
                `;
            }

            let metrics = {
                today: { total: 0, profit: 0 },
                week: { total: 0, profit: 0 },
                month: { total: 0, profit: 0 }
            };

            // Intentar obtener datos del servidor (Prioridad 1)
            let serverSuccess = false;
            if (window.USE_API && window.apiGet) {
                try {
                    const accId = window.POS_ACCOUNT_ID;
                    const storeParam = (window.currentUser && window.currentUser.store) || 'principal';
                    
                    // Calcular rango 'Hoy' según hora local del cliente para consistencia de zona horaria
                    const now = new Date();
                    const start = new Date(now); start.setHours(0,0,0,0);
                    const end = new Date(now); end.setHours(23,59,59,999);
                    
                    const query = `store=${encodeURIComponent(storeParam)}&account_id=${encodeURIComponent(accId)}&start=${encodeURIComponent(start.toISOString())}&end=${encodeURIComponent(end.toISOString())}`;
                    
                    const serverData = await window.apiGet(`/dashboard/metrics?${query}`);
                    if (serverData) {
                        metrics = serverData;
                        serverSuccess = true;
                    }
                } catch (err) {
                    if (!isBackground) {
                        console.warn('Error obteniendo métricas del servidor para reportes:', err);
                        showToast('warning', 'Sin conexión', 'Usando datos locales para reportes.');
                    }
                }
            }

            // Fallback a cálculo local si falla servidor (Prioridad 2)
            if (!serverSuccess) {
                metrics.today.total = calculateDailySales();
                metrics.week.total = calculateWeeklySales();
                metrics.month.total = calculateMonthlySales();
                metrics.today.profit = calculateDailyProfit();
                // Nota: calculateWeeklyProfit y calculateMonthlyProfit existen en app.js
                metrics.week.profit = (typeof calculateWeeklyProfit === 'function') ? calculateWeeklyProfit() : 0;
                metrics.month.profit = (typeof calculateMonthlyProfit === 'function') ? calculateMonthlyProfit() : 0;
            }

            // Renderizar con los datos obtenidos
            reportsContent.innerHTML = `
                <div class="reports-grid">
                    <div class="report-card">
                        <h4><i class="fas fa-chart-line"></i> Ventas del Día</h4>
                        <div class="report-value">${formatCurrency(metrics.today.total)}</div>
                        <button class="primary" onclick="exportDailyReportForToday()">
                            <i class="fas fa-file-pdf"></i> Generar Reporte
                        </button>
                    </div>
                    
                    <div class="report-card">
                        <h4><i class="fas fa-chart-bar"></i> Ventas de la Semana</h4>
                        <div class="report-value">${formatCurrency(metrics.week.total)}</div>
                        <button class="primary" onclick="exportWeeklyReportThisWeek()">
                            <i class="fas fa-file-pdf"></i> Generar Reporte
                        </button>
                    </div>
                    
                    <div class="report-card">
                        <h4><i class="fas fa-chart-area"></i> Ventas del Mes</h4>
                        <div class="report-value">${formatCurrency(metrics.month.total)}</div>
                        <button class="primary" onclick="exportMonthlyReportThisMonth()">
                            <i class="fas fa-file-pdf"></i> Generar Reporte
                        </button>
                    </div>

                    <div class="report-card">
                        <h4><i class="fas fa-money-bill-trend-up"></i> Ganancia (Hoy)</h4>
                        <div class="report-value">${formatCurrency(metrics.today.profit)}</div>
                        <div style="font-size: 12px; color: var(--muted-text); margin-bottom: 12px;">
                            Basado en precio de llegada (costo).
                        </div>
                        <button class="secondary" onclick="showProfitDetailsAsync()">
                            <i class="fas fa-circle-info"></i> Ver detalle
                        </button>
                    </div>
                    
                </div>
            `;
            
        }

        // Sincronización automática de reportes (Polling cada 30s)
        setInterval(() => {
            const reportsContent = document.getElementById('reports-content');
            // Actualizar solo si el elemento existe y es visible
            if (reportsContent && reportsContent.offsetParent !== null && typeof updateReportsPanelAsync === 'function') {
                updateReportsPanelAsync(true);
            }
        }, 30000);
        
        // Nueva versión async de showProfitDetails para usar datos del servidor
        async function showProfitDetailsAsync() {
            if (!window.USE_API) {
                // Fallback a la versión local original
                showProfitDetails();
                return;
            }

            try {
                const accId = window.POS_ACCOUNT_ID;
                const storeParam = (window.currentUser && window.currentUser.store) || 'principal';
                const query = `store=${encodeURIComponent(storeParam)}&account_id=${encodeURIComponent(accId)}`;
                const metrics = await window.apiGet(`/dashboard/metrics?${query}`);
                
                if (metrics && metrics.today) {
                     const totalSales = metrics.today.total || 0;
                     const totalProfit = metrics.today.profit || 0;
                     const totalCosts = totalSales - totalProfit; // Invertido: Profit = Sales - Cost => Cost = Sales - Profit
                     const margin = totalSales > 0 ? (totalProfit / totalSales) * 100 : 0;
                     
                     alert(
                        `Ganancia de hoy (ventas - costo): ${formatCurrency(totalProfit)}\n` +
                        `Ingresos hoy: ${formatCurrency(totalSales)}\n` +
                        `Costos (precio de llegada): ${formatCurrency(totalCosts)}\n` +
                        `Margen: ${margin.toFixed(2)}%`
                    );
                } else {
                    showProfitDetails();
                }
            } catch (e) {
                console.error('Error fetching profit details:', e);
                showProfitDetails();
            }
        }

        // ===== Reporte tabular de ventas (Utilidades) =====
        let __lastSalesTableReport = null; // { headers, rows, startISO, endISO, totals }

        function getReportDateInputs() {
            // Compatibilidad con dos posibles IDs en HTML: reports-* y report-*
            const startEl = document.getElementById('reports-start-date') || document.getElementById('report-start-date');
            const endEl = document.getElementById('reports-end-date') || document.getElementById('report-end-date');
            return { startEl, endEl };
        }

        function parseRangeFromInputs() {
            const { startEl, endEl } = getReportDateInputs();
            
            // Auto-rellenar fechas si están vacías (últimos 7 días por defecto)
            if (startEl && !startEl.value) {
                const d = new Date();
                d.setDate(d.getDate() - 7);
                startEl.value = d.toISOString().slice(0, 10);
            }
            if (endEl && !endEl.value) {
                const d = new Date();
                endEl.value = d.toISOString().slice(0, 10);
            }

            if (!startEl || !endEl || !startEl.value || !endEl.value) {
                alert('Por favor selecciona fecha de inicio y fin.');
                return null;
            }
            // Incluir todo el día final
            const startDate = new Date(`${startEl.value}T00:00:00`);
            const endDate = new Date(`${endEl.value}T23:59:59`);
            return { startDate, endDate };
        }

        function buildSalesRowsForReport(salesList) {
            const rows = [];
            let totalQty = 0;
            let totalRevenue = 0;
            let totalCost = 0;
            // Mapa: saleId/invoiceNum → Set de códigos Y nombres de productos devueltos
            const returnedProductsByInvoice = new Map();
            (devoluciones || []).forEach(dev => {
                const keys = [String(dev.originalSaleId || ''), String(dev.originalInvoiceNumber || '')].filter(Boolean);
                keys.forEach(k => {
                    if (!returnedProductsByInvoice.has(k)) returnedProductsByInvoice.set(k, new Set());
                    (dev.items || []).forEach(it => {
                        if (it.code) returnedProductsByInvoice.get(k).add(String(it.code));
                        if (it.name) returnedProductsByInvoice.get(k).add(String(it.name));
                    });
                });
            });
            const returnedRows = new Set(); // índices de filas devueltas
            salesList.forEach(sale => {
                const saleDate = sale.date ? new Date(sale.date) : new Date();
                const fecha = saleDate.toLocaleDateString();
                const hora = saleDate.toLocaleTimeString();
                const invoiceNumber = sale.invoiceNumber || sale.invoice_number || (sale.id ? String(sale.id).slice(-6) : '-');
                const cajero = sale.cashier || '-';
                const metodo = formatPaymentMethodForReport(sale);
                // Obtener set de productos devueltos SOLO para esta venta específica
                const returnedProds = returnedProductsByInvoice.get(String(sale.id || ''))
                    || returnedProductsByInvoice.get(String(invoiceNumber))
                    || new Set();
                const itemsArr = Array.isArray(sale.items) ? sale.items : Object.values(sale.items || {});
                const lines = computeEffectiveLineTotalsForSale(sale, itemsArr);

                // Agrupar líneas del mismo producto dentro de la misma venta
                const grouped = new Map();
                lines.forEach(({ item, qty, unitPrice, lineTotal, lineCost, lineProfit }) => {
                    const code = item.code || item.sku || item.productId || item.product_id || item.id || '-';
                    const producto = item.name || item.product_name || item.productName || '-';
                    const key = code + '||' + producto;
                    if (grouped.has(key)) {
                        const g = grouped.get(key);
                        g.qty       += qty;
                        g.lineTotal += lineTotal;
                        g.lineCost  += lineCost;
                        g.lineProfit+= lineProfit;
                    } else {
                        grouped.set(key, {
                            code, producto,
                            qty, lineTotal, lineCost, lineProfit,
                            unitCost: Number(item.cost || 0)
                        });
                    }
                });

                grouped.forEach(({ code, producto, qty, lineTotal, lineCost, lineProfit, unitCost }) => {
                    const unitPrice = qty > 0 ? lineTotal / qty : 0;
                    totalQty     += qty;
                    totalRevenue += lineTotal;
                    totalCost    += lineCost;
                    // Marcar solo si ESTE producto específico fue devuelto
                    const isThisProductReturned = returnedProds.has(String(code)) || returnedProds.has(String(producto));
                    if (isThisProductReturned) returnedRows.add(rows.length);
                    rows.push([
                        fecha,
                        hora,
                        invoiceNumber,
                        cajero,
                        code,
                        producto,
                        String(qty),
                        formatCurrency(lineTotal),
                        formatCurrency(lineCost),
                        formatCurrency(lineProfit),
                        metodo
                    ]);
                });
            });
            const totals = {
                qty: totalQty,
                revenue: totalRevenue,
                cost: totalCost,
                profit: totalRevenue - totalCost
            };

            // Restar devoluciones: solo las que corresponden a ventas dentro del rango del reporte
            let devolucionRevenue = 0;
            let devolucionCost = 0;
            const saleMap = new Map();
            salesList.forEach(sale => {
                saleMap.set(String(sale.id || ''), sale);
                const inv = String(sale.invoiceNumber || sale.invoice_number || '');
                if (inv) saleMap.set(inv, sale);
            });
            (devoluciones || []).forEach(dev => {
                const key1 = String(dev.originalSaleId || '');
                const key2 = String(dev.originalInvoiceNumber || '');
                if (!saleMap.has(key1) && !saleMap.has(key2)) return;
                devolucionRevenue += Number(dev.total || 0);
                const origSale = saleMap.get(key1) || saleMap.get(key2);
                if (origSale) {
                    const origItems = Array.isArray(origSale.items) ? origSale.items : Object.values(origSale.items || {});
                    (dev.items || []).forEach(devItem => {
                        const origItem = origItems.find(oi =>
                            (devItem.code && (String(oi.code || oi.sku || '') === String(devItem.code))) ||
                            ((oi.product_name || oi.name || '') === devItem.name)
                        );
                        if (origItem) devolucionCost += Number(origItem.cost || 0) * Number(devItem.quantity || 0);
                    });
                }
            });
            totals.devolucionRevenue = devolucionRevenue;
            totals.devolucionCost = devolucionCost;
            totals.netRevenue = totals.revenue - devolucionRevenue;
            totals.netCost = totals.cost - devolucionCost;
            totals.netProfit = totals.netRevenue - totals.netCost;

            return { rows, totals, returnedRows };
        }

        async function generateReports() {
            const range = parseRangeFromInputs();
            if (!range) return;
            const { startDate, endDate } = range;
            const salesList = await fetchSalesByRange(startDate, endDate);
            const { rows, totals, returnedRows } = buildSalesRowsForReport(salesList);
            __lastSalesTableReport = {
                headers: ['Fecha','Hora','N° Factura','Vendedor','Código','Producto','Cantidad','Total Venta','Costo Total','Ganancia','Método'],
                rows,
                returnedRows,
                startISO: startDate.toISOString().slice(0,10),
                endISO: endDate.toISOString().slice(0,10),
                totals
            };

            const container = document.getElementById('reports-content');
            if (!container) return;
            const headerHTML = `
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;gap:12px;flex-wrap:wrap;">
                    <div>
                        <strong>Registro de ventas</strong>
                        <div style="font-size:12px;color:var(--muted-text)">Periodo: ${__lastSalesTableReport.startISO} a ${__lastSalesTableReport.endISO}</div>
                    </div>
                    <div style="font-size:12px;color:var(--muted-text)">
                        <span>Cantidad total: ${totals.qty}</span>
                        <span style="margin-left:12px">Ingresos: ${formatCurrency(totals.netRevenue)}</span>
                        ${totals.devolucionRevenue > 0 ? `<span style="margin-left:12px;color:#b00000">Devoluciones: -${formatCurrency(totals.devolucionRevenue)}</span>` : ''}
                        <span style="margin-left:12px">Costo: ${formatCurrency(totals.netCost)}</span>
                        <span style="margin-left:12px">Ganancia: ${formatCurrency(totals.netProfit)}</span>
                    </div>
                </div>`;

            const tableHead = __lastSalesTableReport.headers.map(h => `<th>${h}</th>`).join('');
            const tableRows = rows.map((r, idx) => {
                const cls = returnedRows.has(idx) ? ' class="report-row--returned"' : '';
                return `<tr${cls}>${r.map(c => `<td>${c}</td>`).join('')}</tr>`;
            }).join('');
            container.innerHTML = `${headerHTML}
                <div style="overflow:auto; max-height:50vh; border:1px solid var(--border-color); border-radius:8px;">
                    <table class="report-table" style="width:100%; border-collapse:collapse; font-size:13px">
                        <thead>
                            <tr>${tableHead}</tr>
                        </thead>
                        <tbody>
                            ${tableRows || '<tr><td colspan="11" style="text-align:center; padding:12px">No hay ventas en el rango seleccionado.</td></tr>'}
                        </tbody>
                    </table>
                </div>`;
        }

        async function exportReport() {
            if (!__lastSalesTableReport) {
                // Generar con el rango actual si no hay cache
                await generateReports();
                if (!__lastSalesTableReport) {
                    alert('No hay datos para exportar.');
                    return;
                }
            }
            const doc = new (window.jspdf && window.jspdf.jsPDF ? window.jspdf.jsPDF : jsPDF)({ orientation: 'landscape' });
            const pageWidth = doc.internal.pageSize.getWidth();
            doc.setFontSize(12);
            doc.text('Registro de ventas', 14, 16);
            doc.setFontSize(9);
            doc.text(`Periodo: ${__lastSalesTableReport.startISO} a ${__lastSalesTableReport.endISO}`, 14, 22);
            const _t = __lastSalesTableReport.totals;
            let _summaryLine = `Ingresos: ${formatCurrency(_t.netRevenue)}  Costo: ${formatCurrency(_t.netCost)}  Ganancia: ${formatCurrency(_t.netProfit)}`;
            if (_t.devolucionRevenue > 0) _summaryLine += `  |  Devoluciones: -${formatCurrency(_t.devolucionRevenue)}`;
            doc.text(_summaryLine, 14, 28);
            // Tabla
            const _retRows = __lastSalesTableReport.returnedRows || new Set();
            doc.autoTable({
                head: [__lastSalesTableReport.headers],
                body: __lastSalesTableReport.rows,
                startY: 34,
                styles: { fontSize: 7, cellPadding: 1, overflow: 'linebreak' },
                margin: { left: 14, right: 14 },
                theme: 'grid',
                headStyles: { fillColor: [40, 167, 69], textColor: 255, fontStyle: 'bold' },
                columnStyles: {
                    0: { cellWidth: 18 },   // Fecha
                    1: { cellWidth: 14 },   // Hora
                    2: { cellWidth: 24 },   // N° Factura
                    3: { cellWidth: 26 },   // Vendedor
                    4: { cellWidth: 20 },   // Código
                    5: { cellWidth: 50 },   // Producto
                    6: { cellWidth: 16 },   // Cantidad
                    7: { cellWidth: 20 },   // Precio
                    8: { cellWidth: 20 },   // Costo
                    9: { cellWidth: 22 },   // Ganancia
                    10: { cellWidth: 19 }   // Método
                },
                didParseCell: function(data) {
                    // Colorear filas devueltas en rojo con tachado
                    if (data.section === 'body' && _retRows.has(data.row.index)) {
                        data.cell.styles.fillColor = [255, 220, 220];
                        data.cell.styles.textColor = [180, 0, 0];
                        data.cell.styles.fontStyle = 'italic';
                        // Agregar símbolo ↩ al número de factura (columna índice 2)
                        if (data.column.index === 2) {
                            data.cell.text = [data.cell.text[0] + ' \u21A9'];
                        }
                    }
                }
            });
            const fname = `Registro_de_ventas_${__lastSalesTableReport.startISO}_a_${__lastSalesTableReport.endISO}.pdf`;
            doc.save(fname);
        }

        function exportReportExcel() {
            const buildHTML = (headers, rows, returnedRows, totals) => {
                const retRows = returnedRows || new Set();
                let html = '<html xmlns:x="urn:schemas-microsoft-com:office:excel">';
                html += '<head><meta http-equiv="content-type" content="text/plain; charset=UTF-8"/>';
                html += '<xml><x:ExcelWorkbook><x:ExcelWorksheets><x:ExcelWorksheet><x:Name>Ventas</x:Name>';
                html += '<x:WorksheetOptions><x:ProtectContents>False</x:ProtectContents></x:WorksheetOptions>';
                html += '</x:ExcelWorksheet></x:ExcelWorksheets></x:ExcelWorkbook></xml></head><body>';
                html += '<table border="1">';

                // Fila de resumen con totales (incluyendo devoluciones si las hay)
                if (totals) {
                    const colspan = headers.length;
                    let summaryText = `Ingresos: ${formatCurrency(totals.netRevenue)} | Costo: ${formatCurrency(totals.netCost)} | Ganancia: ${formatCurrency(totals.netProfit)}`;
                    if (totals.devolucionRevenue > 0) summaryText += ` | Devoluciones: -${formatCurrency(totals.devolucionRevenue)}`;
                    html += `<tr><td colspan="${colspan}" style="background-color:#e8f5e9; font-weight:bold; padding:5px;">${summaryText}</td></tr>`;
                }

                // Encabezados con estilo verde
                html += '<tr>';
                headers.forEach(h => {
                    html += `<th style="background-color: #28a745; color: white; padding: 5px; font-weight: bold;">${h}</th>`;
                });
                html += '</tr>';

                // Filas — devueltas con fondo rojo y texto tachado
                rows.forEach((row, idx) => {
                    const isRet = retRows.has(idx);
                    const rowStyle = isRet ? ' style="background-color:#ffe0e0;"' : '';
                    html += `<tr${rowStyle}>`;
                    row.forEach((cell, colIdx) => {
                        let cellStyle = 'padding: 5px;';
                        let cellContent = cell;
                        if (isRet) {
                            cellStyle += ' color:#b00000; text-decoration:line-through;';
                            if (colIdx === 2) cellContent = cell + ' ↩';
                        }
                        html += `<td style="${cellStyle}">${cellContent}</td>`;
                    });
                    html += '</tr>';
                });

                html += '</table></body></html>';
                return html;
            };

            const ensureData = async () => {
                if (!__lastSalesTableReport) {
                    await generateReports();
                }
                if (!__lastSalesTableReport) {
                    alert('No hay datos para exportar.');
                    return null;
                }
                return __lastSalesTableReport;
            };

            ensureData().then(rep => {
                if (!rep) return;
                const htmlContent = buildHTML(rep.headers, rep.rows, rep.returnedRows, rep.totals);
                const blob = new Blob([htmlContent], { type: 'application/vnd.ms-excel' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                // Cambio extensión a .xls para que Excel reconozca el formato HTML/XML
                a.download = `Registro_de_ventas_${rep.startISO}_a_${rep.endISO}.xls`;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                URL.revokeObjectURL(url);
            });
        }

        // Exponer funciones para botones de index.html
        window.generateReports = generateReports;
        window.exportReport = exportReport;
        window.exportReportExcel = exportReportExcel;
        window.exportMonthlyCertificate = exportMonthlyCertificate;
        window.openMonthlyCertificateSettings = openMonthlyCertificateSettings;

        // ===== Historial de Facturas =====
        function getNextInvoiceNumber(storeName) {
            try {
                const seq = JSON.parse(localStorage.getItem('pos_invoice_seq')) || {};
                const current = Number(seq[storeName] || 0) + 1;
                seq[storeName] = current;
                localStorage.setItem('pos_invoice_seq', JSON.stringify(seq));
                const padded = String(current).padStart(6, '0');
                const prefix = (storeName || 'POS').substring(0, 3).toUpperCase();
                return `${prefix}-${padded}`;
            } catch (e) {
                console.error('Error generando número de factura:', e);
                return Date.now().toString().slice(-6);
            }
        }

        function renderInvoicesList(list) {
            const container = document.getElementById('utility-invoices-list');
            if (!container) return;
            if (!list || list.length === 0) {
                container.innerHTML = '<p>No hay facturas para los criterios seleccionados.</p>';
                return;
            }
            // Construir set de IDs de ventas con devolución para marcarlas en rojo
            const returnedSaleIds = new Set((devoluciones || []).map(d => String(d.originalSaleId || '')));
            const html = list.map(sale => {
                const saleId = String(sale.id || '');
                const invoiceNum = sale.invoice_number || sale.invoiceNumber || saleId.substring(0,6);
                const isReturned = returnedSaleIds.has(saleId) || returnedSaleIds.has(invoiceNum);
                const returnedClass = isReturned ? ' invoice-item--returned' : '';
                const returnedBadge = isReturned ? '<span class="devolucion-badge"><i class="fas fa-undo-alt"></i> Devuelto</span>' : '';
                return `
                <div class="invoice-item${returnedClass}">
                    <div class="invoice-info">
                        <strong>#${invoiceNum}</strong>
                        ${returnedBadge}
                        <span>${new Date(sale.date).toLocaleString()}</span>
                        <span>Cliente: ${sale.customer?.name || 'Consumidor final'}</span>
                        <span>Tienda: ${sale.store}</span>
                    </div>
                    <div class="invoice-amount${isReturned ? ' invoice-amount--returned' : ''}">
                        ${formatCurrency(sale.total)}
                    </div>
                </div>
                `;
            }).join('');
            container.innerHTML = html;
        }

        async function updateInvoicesPanel() {
            const startEl = document.getElementById('invoice-start-date');
            const endEl = document.getElementById('invoice-end-date');
            const today = new Date();
            const startDefault = new Date(); startDefault.setDate(today.getDate() - 30);
            // Always update end to today (UTC) so UTC-stored dates are always in range
            if (startEl && !startEl.value) startEl.value = startDefault.toISOString().slice(0,10);
            if (endEl) endEl.value = today.toISOString().slice(0,10);

            const startISO = (startEl?.value || startDefault.toISOString().slice(0,10)) + 'T00:00:00';
            const endISO = today.toISOString().slice(0,10) + 'T23:59:59';

            if (window.USE_API) {
                try {
                    const storeParam = (currentUser && currentUser.role !== 'admin') ? (currentUser.store || 'principal') : 'all';
                    let serverList;
                    if (window.apiGet) {
                        serverList = await window.apiGet(`/sales?start=${encodeURIComponent(startISO)}&end=${encodeURIComponent(endISO)}&store=${encodeURIComponent(storeParam)}`);
                    } else {
                        const accId = window.POS_ACCOUNT_ID || localStorage.getItem('POS_ACCOUNT_ID') || 'default';
                        const r = await fetch(`${window.API_BASE || '/api'}/sales?start=${encodeURIComponent(startISO)}&end=${encodeURIComponent(endISO)}&store=${encodeURIComponent(storeParam)}`, {
                            headers: { 'X-Account-ID': accId, 'Authorization': window.POS_SESSION_TOKEN ? `Bearer ${window.POS_SESSION_TOKEN}` : '' }
                        });
                        serverList = r.ok ? await r.json() : null;
                    }
                    renderInvoicesList(Array.isArray(serverList) ? serverList : []);
                    return;
                } catch (e) {
                    console.error('Error cargando facturas del servidor:', e);
                    renderInvoicesList([]);
                    return;
                }
            }
            renderInvoicesList([]);
        }

        async function searchInvoicesInUtility() {
            const numEl = document.getElementById('invoice-number-search');
            const startEl = document.getElementById('invoice-start-date');
            const endEl = document.getElementById('invoice-end-date');
            const num = (numEl?.value || '').trim().toUpperCase();
            const today = new Date();
            const startISO = startEl?.value ? (startEl.value + 'T00:00:00') : null;
            const endISO = endEl?.value ? (endEl.value + 'T23:59:59') : (today.toISOString().slice(0,10) + 'T23:59:59');

            if (window.USE_API) {
                try {
                    const storeParam = (currentUser && currentUser.role !== 'admin') ? (currentUser.store || 'principal') : 'all';
                    let url = `/sales?end=${encodeURIComponent(endISO)}&store=${encodeURIComponent(storeParam)}`;
                    if (startISO) url += `&start=${encodeURIComponent(startISO)}`;
                    let serverList;
                    if (window.apiGet) {
                        serverList = await window.apiGet(url);
                    } else {
                        const accId = window.POS_ACCOUNT_ID || localStorage.getItem('POS_ACCOUNT_ID') || 'default';
                        const r = await fetch(`${window.API_BASE || '/api'}${url}`, {
                            headers: { 'X-Account-ID': accId, 'Authorization': window.POS_SESSION_TOKEN ? `Bearer ${window.POS_SESSION_TOKEN}` : '' }
                        });
                        serverList = r.ok ? await r.json() : [];
                    }
                    if (!Array.isArray(serverList)) serverList = [];
                    if (num) serverList = serverList.filter(s => (s.invoice_number || s.invoiceNumber || s.id).toString().toUpperCase().includes(num));
                    renderInvoicesList(serverList);
                    return;
                } catch (e) {
                    console.error('Error buscando facturas del servidor:', e);
                    renderInvoicesList([]);
                    return;
                }
            }
            renderInvoicesList([]);
        }

        async function purgeAllInvoices() {
            if (!confirm('¿Seguro que deseas borrar TODAS las facturas? Esta acción no se puede deshacer.')) return;
            try {
                if (window.USE_API) {
                    const accId = window.POS_ACCOUNT_ID || localStorage.getItem('account_id') || 'default';
                    const storeParam = 'all';
                    const r = await fetch(`${window.API_BASE || '/api'}/admin/purge-sales`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json', 'X-Account-ID': accId },
                        body: JSON.stringify({ store: storeParam })
                    });
                    if (!r.ok) {
                        const msg = await r.text();
                        throw new Error(msg || 'HTTP ' + r.status);
                    }
                }
                sales = [];
                saveToLocalStorage();
                updateInvoicesPanel();
                alert('Facturas borradas correctamente.');
            } catch (e) {
                console.error('Error purgando facturas:', e);
                alert('No se pudieron borrar las facturas: ' + e.message);
            }
        }
        window.purgeAllInvoices = purgeAllInvoices;
        window.searchInvoicesInUtility = searchInvoicesInUtility;

        // Funciones auxiliares para cálculos
        function calculateDailySales() {
            const today = new Date().toDateString();
            return sales.filter(sale => new Date(sale.date).toDateString() === today)
                       .reduce((total, sale) => total + sale.total, 0);
        }
        
        function calculateWeeklySales() {
            const weekAgo = new Date();
            weekAgo.setDate(weekAgo.getDate() - 7);
            return sales.filter(sale => new Date(sale.date) >= weekAgo)
                       .reduce((total, sale) => total + sale.total, 0);
        }
        
        function calculateMonthlySales() {
            const monthAgo = new Date();
            monthAgo.setMonth(monthAgo.getMonth() - 1);
            return sales.filter(sale => new Date(sale.date) >= monthAgo)
                       .reduce((total, sale) => total + sale.total, 0);
        }

        // Ganancias basadas en precio de llegada (costo)
        function calculateDailyProfit() {
            const todayStr = new Date().toISOString().slice(0,10);
            const todaySales = sales.filter(s => (s.date || '').startsWith(todayStr));
            return todaySales.reduce((sum, s) => sum + (Number(s.profit) || 0), 0);
        }
        function calculateWeeklyProfit() {
            const weekAgo = new Date();
            weekAgo.setDate(weekAgo.getDate() - 7);
            const weekSales = sales.filter(s => new Date(s.date) >= weekAgo);
            return weekSales.reduce((sum, s) => sum + (Number(s.profit) || 0), 0);
        }
        function calculateMonthlyProfit() {
            const monthAgo = new Date();
            monthAgo.setMonth(monthAgo.getMonth() - 1);
            const monthSales = sales.filter(s => new Date(s.date) >= monthAgo);
            return monthSales.reduce((sum, s) => sum + (Number(s.profit) || 0), 0);
        }

        function showProfitDetails() {
            try {
                const todayStr = new Date().toISOString().slice(0,10);
                const todaySales = sales.filter(s => (s.date || '').startsWith(todayStr));
                const totalSales = todaySales.reduce((sum, s) => sum + (Number(s.total) || 0), 0);
                const totalCosts = todaySales.reduce((sum, s) => sum + (Number(s.totalCost) || 0), 0);
                const totalProfit = todaySales.reduce((sum, s) => sum + (Number(s.profit) || 0), 0);
                const margin = totalSales > 0 ? (totalProfit / totalSales) * 100 : 0;
                alert(
                    `Ganancia de hoy (ventas - costo): ${formatCurrency(totalProfit)}\n` +
                    `Ingresos hoy: ${formatCurrency(totalSales)}\n` +
                    `Costos (precio de llegada): ${formatCurrency(totalCosts)}\n` +
                    `Margen: ${margin.toFixed(2)}%`
                );
            } catch (e) {
                console.error('Error mostrando detalle de ganancia:', e);
                alert('No se pudo calcular el detalle de ganancia.');
            }
        }

        window.calculateDailyProfit = calculateDailyProfit;
        window.calculateWeeklyProfit = calculateWeeklyProfit;
        window.calculateMonthlyProfit = calculateMonthlyProfit;
        window.showProfitDetails = showProfitDetails;
        
        // Función para mostrar detalles de empleado
        function showEmployeeDetails(username) {
            const employee = users.find(u => u.username === username);
            if (!employee) return;
            
            alert(`Detalles del empleado:\n\nNombre: ${employee.name}\nUsuario: ${employee.username}\nRol: ${employee.role}\nTienda: ${employee.store}`);
        }
        
        // Modificar la función showScreen para incluir la pantalla de utilidades
        const originalShowScreen = window.showScreen;
        window.showScreen = function(screenId) {
            try { hideAllUtilityPanels(); } catch (_) {}
            if (screenId === 'utilities-screen') {
                updateEmployeesPanel();
            }
            originalShowScreen(screenId);
        };
        
        // Agregar event listeners a las tarjetas cuando se cargue el DOM
        document.addEventListener('DOMContentLoaded', function() {
            // Asegurar que el botón de Utilidades navegue correctamente y quede activo
            const utilitiesBtn = document.getElementById('utilities-btn');
            if (utilitiesBtn) {
                utilitiesBtn.onclick = function() {
                    showScreen('utilities-screen');
                };
            }

            // Agregar event listeners a las tarjetas de utilidad
            document.querySelectorAll('.utility-card').forEach(card => {
                card.addEventListener('click', function() {
                    const panelId = this.getAttribute('data-panel');
                    if (panelId) {
                        handleUtilityCardClick(panelId);
                    }
                });
            });

            // iPad/tablet: lógica de cierre ya manejada en el bloque principal de eventos (lines 9937+)
            // Se elimina este bloque redundante que causaba cierres accidentales al deslizar


            const maybeCloseUtilities = () => {
                const modal = utilityModal();
                if (modal && modal.classList.contains('open')) {
                    closeUtilityModal();
                }
            };
            const sidebar = document.getElementById('sidebar');
            if (sidebar) {
                sidebar.addEventListener('mouseenter', maybeCloseUtilities, { passive: true });
                sidebar.addEventListener('touchstart', maybeCloseUtilities, { passive: true });
            }
            document.addEventListener('mousemove', (e) => {
                const modal = utilityModal();
                if (modal && modal.classList.contains('open') && e.clientX < 80) {
                    closeUtilityModal();
                }
            }, { passive: true });
        });
        // Panel utilidades: Caja
        async function updateCashUtilityPanel() {
            const summaryEl = document.getElementById('utility-cash-summary');
            const tbody = document.getElementById('utility-cash-movements');
            const histBody = document.getElementById('utility-cash-history-body');

            // Asegurar datos actuales
            loadFromLocalStorage();

            // 1. Obtener métricas del servidor (Solo Ventas, Ganancia y Gastos de HOY)
            // Se usa el endpoint /dashboard/metrics que ya devuelve {today: {total, cost, profit}}
            let metricsToday = { total: 0, profit: 0 };
            let serverExpenses = 0;

            if (window.USE_API && window.apiGet) {
                try {
                    const accId = window.POS_ACCOUNT_ID;
                    const storeParam = (window.currentUser && window.currentUser.store) || 'principal';
                    
                    // Fechas para hoy
                    const now = new Date();
                    const start = new Date(now); start.setHours(0,0,0,0);
                    const end = new Date(now); end.setHours(23,59,59,999);
                    
                    const query = `store=${encodeURIComponent(storeParam)}&account_id=${encodeURIComponent(accId)}&start=${encodeURIComponent(start.toISOString())}&end=${encodeURIComponent(end.toISOString())}`;
                    
                    // 1.1 Obtener Ventas y Ganancia
                    const serverData = await window.apiGet(`/dashboard/metrics?${query}`);
                    if (serverData && serverData.today) {
                        metricsToday = serverData.today; // {total, cost, profit}
                    }

                    // 1.2 Obtener Gastos (Expenses)
                    // Nota: Si no hay endpoint específico de gastos, usamos local como fallback o implementamos uno nuevo.
                    // Por ahora, para "Gastos", usaremos el cálculo local de la caja actual si es consistente,
                    // OJO: El usuario pidió "Ventas Hoy, Ganancias Hoy, Gastos Hoy".
                    // La caja actual (cashRegister) tiene los gastos del turno actual.
                    
                } catch (err) {
                    console.warn('Error obteniendo métricas servidor para caja:', err);
                }
            }

            // 2. Calcular datos locales de caja (Turno actual)
            const movements = (cashRegister && Array.isArray(cashRegister.movements)) ? cashRegister.movements : [];
            
            // Gastos del turno actual (Local)
            const expensesTotal = movements
                .filter(m => (m.expense || 0) > 0)
                .reduce((sum, m) => sum + (m.expense || 0), 0);
                
            // Otros ingresos del turno actual
            const otherIncomeTotal = movements
                .filter(m => (m.income || 0) > 0 && (m.type === 'other' || m.type === 'adjustment'))
                .reduce((sum, m) => sum + (m.income || 0), 0);

            const initial = (cashRegister && typeof cashRegister.initialCash === 'number') ? cashRegister.initialCash : 0;
            
            // Calculamos el esperado en caja basado en ventas locales del turno (para cuadre de caja)
            // OJO: Para el cuadre de caja (Esperado) seguimos usando las ventas locales del turno para que coincida con el dinero físico.
            const salesTotalLocal = movements
                .filter(m => m.type === 'income')
                .reduce((sum, m) => sum + (m.income || 0), 0);
            
            const expected = initial + salesTotalLocal + otherIncomeTotal - expensesTotal;

            if (summaryEl) {
                // MODIFICADO: Mostrar Métricas de Negocio (Servidor) + Métricas de Caja (Turno)
                // "quiero que esas metricas solo sean del dia, osea como ventas hoy abajo ganancias abajos gastos"
                summaryEl.innerHTML = `
                    <div style="margin-bottom: 15px; padding: 10px; background: #f0f9ff; border-radius: 8px; border: 1px solid #bae6fd;">
                        <h4 style="margin: 0 0 10px 0; color: #0369a1; font-size: 0.95rem; text-align: center;">📊 Resumen Financiero del Día (Global)</h4>
                        <div class="metrics-grid" style="grid-template-columns: repeat(3, 1fr); gap: 10px;">
                            <div class="metric" style="background: white;">
                                <div class="metric-title" style="font-weight: bold; color: #0ea5e9;">Ventas Hoy</div>
                                <div class="metric-value" style="color: #0284c7;">${formatCurrency(metricsToday.total)}</div>
                            </div>
                            <div class="metric" style="background: white;">
                                <div class="metric-title" style="font-weight: bold; color: #10b981;">Ganancia Hoy</div>
                                <div class="metric-value" style="color: #059669;">${formatCurrency(metricsToday.profit)}</div>
                            </div>
                            <div class="metric" style="background: white;">
                                <div class="metric-title" style="font-weight: bold; color: #ef4444;">Gastos (Caja)</div>
                                <div class="metric-value" style="color: #dc2626;">${formatCurrency(expensesTotal)}</div>
                            </div>
                        </div>
                    </div>

                    <div style="border-top: 1px solid #eee; padding-top: 10px;">
                        <h4 style="margin: 0 0 10px 0; color: #666; font-size: 0.85rem;">💵 Control de Efectivo (Turno Actual)</h4>
                        <div class="metrics-grid">
                            <div class="metric"><div class="metric-title">Base Inicial</div><div class="metric-value">${formatCurrency(initial)}</div></div>
                            <div class="metric"><div class="metric-title">Entradas (Efec)</div><div class="metric-value">${formatCurrency(salesTotalLocal + otherIncomeTotal)}</div></div>
                            <div class="metric"><div class="metric-title">Salidas</div><div class="metric-value">${formatCurrency(expensesTotal)}</div></div>
                            <div class="metric"><div class="metric-title">Esperado en Caja</div><div class="metric-value" style="font-weight:bold;">${formatCurrency(expected)}</div></div>
                        </div>
                    </div>
                `;
            }

            // Render de movimientos (opcional si existe la tabla)
            if (tbody) {
                tbody.innerHTML = '';
                movements.forEach(movement => {
                    const tr = document.createElement('tr');
                    tr.innerHTML = `
                        <td>${formatTimeHM(movement.date)}</td>
                        <td>${movement.description || ''}</td>
                        <td>${(movement.income || 0) > 0 ? formatCurrency(movement.income) : '-'}</td>
                        <td>${(movement.expense || 0) > 0 ? formatCurrency(movement.expense) : '-'}</td>
                        <td>${movement.type || 'other'}</td>
                        <td>${movement.user || ''}</td>
                    `;
                    tbody.appendChild(tr);
                });
            }

            const refreshBtn = document.getElementById('refresh-cash-history-btn');
            if (refreshBtn) {
                refreshBtn.onclick = () => updateCashUtilityPanel();
            }

            // Render historial (últimos 15 registros)
            if (histBody) {
                histBody.innerHTML = '';
                let rows = [];
                const accId = (typeof getEffectiveAccountId === 'function' ? getEffectiveAccountId() : window.POS_ACCOUNT_ID);
                const storeParam = (window.currentUser && window.currentUser.store) || 'principal';
                if (window.USE_API && window.apiGet) {
                    try {
                        const query = `store=${encodeURIComponent(storeParam)}&account_id=${encodeURIComponent(accId)}&limit=50`;
                        const data = await window.apiGet(`/cash/sessions?${query}`);
                        if (Array.isArray(data) && data.length) {
                            rows = data.slice().sort((a,b) => new Date(b.opened_at) - new Date(a.opened_at));
                        }
                    } catch (e) {}
                }
                if (!rows.length && Array.isArray(cashHistory)) {
                    rows = cashHistory.slice().sort((a,b) => new Date(b.date) - new Date(a.date)).slice(0, 15).map(entry => ({
                        opened_at: entry.date,
                        opened_by: entry.user,
                        opening_amount: entry.initialCash || 0,
                        cash_sales: entry.cashSales || 0,
                        other_income: entry.otherIncome || 0,
                        expenses: entry.expenses || 0,
                        expected_cash: entry.expectedCash || 0,
                        counted_cash: entry.countedCash || 0,
                        difference: entry.difference || 0,
                        closed_at: null,
                        closed_by: null
                    }));
                }
                rows.forEach(s => {
                    const tr = document.createElement('tr');
                    const dateCell = new Date(s.closed_at || s.opened_at).toLocaleDateString();
                    const userCell = s.closed_by || s.opened_by || '';
                    tr.innerHTML = `
                        <td>${dateCell}</td>
                        <td>${formatCurrency(Number(s.opening_amount) || 0)}</td>
                        <td>${formatCurrency(Number(s.cash_sales) || 0)}</td>
                        <td>${formatCurrency(Number(s.other_income) || 0)}</td>
                        <td>${formatCurrency(Number(s.expenses) || 0)}</td>
                        <td>${formatCurrency(Number(s.expected_cash) || 0)}</td>
                        <td>${formatCurrency(Number(s.counted_cash || s.closing_amount) || 0)}</td>
                        <td>${formatCurrency(Number(s.transfers_total) || 0)}</td>
                        <td>${formatCurrency(Number(s.difference) || 0)}</td>
                        <td>${userCell}</td>
                    `;
                    histBody.appendChild(tr);
                });
            }
        }

        // (Eliminado) Ajustes manuales de caja: UI y funciones retiradas según solicitud
        // Histórico de asistencia con filtros
        function updateEmployeesAttendanceHistory() {
            const tbody = document.getElementById('utility-employees-attendance-history-body');
            if (!tbody) return;
            tbody.innerHTML = '';

            const startEl = document.getElementById('att-history-start-date');
            const endEl = document.getElementById('att-history-end-date');
            const nameEl = document.getElementById('att-history-name');
            const startDate = startEl && startEl.value ? new Date(startEl.value + 'T00:00:00') : null;
            const endDate = endEl && endEl.value ? new Date(endEl.value + 'T23:59:59') : null;
            const nameFilter = nameEl && nameEl.value ? nameEl.value.trim().toLowerCase() : '';

            // Filtrar por tienda si no es admin
            let entries = timeAttendance.slice();
            if (currentUser && currentUser.role !== 'admin' && currentUser.role !== 'super_admin') {
                entries = entries.filter(e => e.store === currentUser.store);
            }
            if (startDate) entries = entries.filter(e => new Date(e.clockIn) >= startDate);
            if (endDate) entries = entries.filter(e => new Date(e.clockIn) <= endDate);
            if (nameFilter) entries = entries.filter(e => (e.user || '').toLowerCase().includes(nameFilter));

            if (entries.length === 0) {
                const tr = document.createElement('tr');
                const td = document.createElement('td');
                td.colSpan = 6;
                td.textContent = 'Sin registros para el criterio seleccionado';
                td.style.textAlign = 'center';
                td.style.color = '#666';
                tr.appendChild(td);
                tbody.appendChild(tr);
                return;
            }

            // Orden descendente por fecha de entrada
            entries.sort((a,b) => new Date(b.clockIn) - new Date(a.clockIn));

            entries.forEach(entry => {
                const emp = employees.find(e => (e.name || e.username) === entry.user);
                const clockIn = new Date(entry.clockIn);
                const clockOut = entry.clockOut ? new Date(entry.clockOut) : null;
                const status = clockOut ? 'Completado' : 'En curso';

                // Calcular retardo según horario del empleado
                let delayLabel = '--';
                if (emp && emp.scheduleStart && clockIn) {
                    try {
                        const [hh, mm] = emp.scheduleStart.split(':').map(Number);
                        const sched = new Date(clockIn.toLocaleDateString());
                        sched.setHours(hh, mm, 0, 0);
                        const diffMin = Math.round((clockIn - sched) / 60000);
                        if (diffMin > 0) {
                            delayLabel = `+${diffMin} min`;
                        } else {
                            delayLabel = '0 min';
                        }
                    } catch (e) {
                        delayLabel = '--';
                    }
                }

                const tr = document.createElement('tr');
                tr.innerHTML = `
                    <td>${clockIn.toLocaleDateString()}</td>
                    <td>${entry.user || '—'}</td>
                    <td>${formatTimeHM(clockIn)}</td>
                    <td>${clockOut ? formatTimeHM(clockOut) : '--'}</td>
                    <td>${status}</td>
                    <td>${delayLabel}</td>
                `;
                tbody.appendChild(tr);
            });
        }

        // Exponer para botón de búsqueda
        window.updateEmployeesAttendanceHistory = updateEmployeesAttendanceHistory;
        // Aplicar nombre de marca en la UI
        function applyBrandName() {
            try {
                const name = (settings && settings.storeName) ? String(settings.storeName).trim() : 'TecnologyMaps';
                
                // Selectores robustos para encontrar el nombre de la marca
                const selectors = [
                    '.brand-name', 
                    '.logo h1 span:first-child',
                    '.logo > span:first-child'
                ];
                
                const processed = new Set();
                
                selectors.forEach(sel => {
                    document.querySelectorAll(sel).forEach(el => {
                        if (processed.has(el)) return;
                        // Evitar cambiar elementos incorrectos si el selector es muy amplio
                        if (el.tagName === 'SPAN' || el.tagName === 'H1' || el.tagName === 'DIV') {
                            el.textContent = name;
                            processed.add(el);
                        }
                    });
                });

                // Actualizar título del documento
                try { document.title = `${name} POS - Sistema de Ventas`; } catch(_) {}
            } catch (e) {
                // silencioso
            }
        }

        // --- Admin Management Functions ---
        window.showAdminTab = function(tab) {
            if (tab && tab === 'users') {
                const isSuper = currentUser && (currentUser.role === 'super_admin' || (currentUser.username && currentUser.username.toLowerCase() === 'andres'));
                if (!isSuper) { showToast('error','Acceso denegado','Solo super admin puede gestionar usuarios'); return; }
            }
            document.querySelectorAll('.admin-tab-content').forEach(el => el.classList.add('hidden'));
            document.querySelectorAll('#admin-screen .tab-btn').forEach(el => el.classList.remove('active'));
            
            document.getElementById(`admin-${tab}-tab`).classList.remove('hidden');
            const btn = document.getElementById(`tab-btn-${tab}`);
            if(btn) btn.classList.add('active');

            if (tab === 'users') {
                loadAdminUsers();
            }
        };

        window.handleCreateAccount = async function() {
            const idInput = document.getElementById('new-account-id');
            const accountId = idInput.value.trim();
            if (!accountId) return showToast('error', 'Error', 'ID de cuenta requerido');

            try {
                const res = await apiPost('/accounts', { accountId });
                if (res.ok) {
                    showToast('success', 'Cuenta Creada', `La cuenta ${accountId} ha sido creada.`);
                    idInput.value = '';
                } else {
                    showToast('error', 'Error', 'No se pudo crear la cuenta.');
                }
            } catch (e) {
                showToast('error', 'Error', e.message);
            }
        };

        let isEditingUser = false;

        window.handleCreateUser = async function() {
            const accountId = document.getElementById('new-user-account-id').value.trim();
            const username = document.getElementById('new-user-username').value.trim();
            const password = document.getElementById('new-user-password').value.trim();
            const role = document.getElementById('new-user-role').value;
            const name = document.getElementById('new-user-name').value.trim();

            if (!username) return showToast('error', 'Error', 'Usuario requerido');
            if (!isEditingUser && !password) return showToast('error', 'Error', 'Contraseña requerida');

            try {
                const data = {
                    username,
                    role,
                    name,
                    account_id: accountId || window.POS_ACCOUNT_ID
                };
                if (password) data.password = password;

                let res;
                if (isEditingUser) {
                    const baseHeaders = (window.getAuthHeaders ? window.getAuthHeaders() : {});
                    const targetAccount = data.account_id || window.POS_ACCOUNT_ID;
                    const resp = await fetch(`${window.API_BASE}/users/by-username/${username}`, {
                        method: 'PUT',
                        headers: { 
                            'Content-Type': 'application/json',
                            'Accept': 'application/json',
                            ...baseHeaders,
                            'X-Account-ID': targetAccount
                        },
                        body: JSON.stringify(data)
                    });
                    if(!resp.ok) {
                        let errorMsg = 'Error actualizando usuario';
                        try {
                            const errBody = await resp.json();
                            if (errBody.message) errorMsg = errBody.message;
                            else if (errBody.error) errorMsg += ` (${errBody.error})`;
                        } catch(_) {}
                        throw new Error(errorMsg);
                    }
                    res = await resp.json();
                } else {
                    res = await apiPost('/users', data);
                }

                if (res.success || res.id || res.message) {
                    showToast('success', isEditingUser ? 'Actualizado' : 'Creado', `Usuario ${username} ${isEditingUser ? 'actualizado' : 'creado'} exitosamente.`);
                    window.resetUserForm();
                    loadAdminUsers();
                } else {
                    showToast('error', 'Error', 'No se pudo guardar el usuario.');
                }
            } catch (e) {
                showToast('error', 'Error', e.message);
            }
        };

        window.resetUserForm = function() {
            document.getElementById('create-user-form').reset();
            const userInput = document.getElementById('new-user-username');
            if(userInput) {
                userInput.disabled = false;
                userInput.readOnly = false;
            }
            isEditingUser = false;
            
            // Try to find the submit button more robustly
            const form = document.getElementById('create-user-form');
            const btn = form ? form.querySelector('button[type="submit"]') : null;
            const submitBtn = btn || (form ? form.querySelector('button') : null);
            
            if(submitBtn) submitBtn.innerHTML = '<i class="fas fa-user-plus"></i> Crear Usuario';
            
            const cancelBtn = document.getElementById('cancel-edit-user-btn');
            if(cancelBtn) cancelBtn.style.display = 'none';
        }

        window.editUser = function(username, role, name, accountId) {
            document.getElementById('new-user-username').value = username;
            document.getElementById('new-user-username').disabled = true;
            document.getElementById('new-user-role').value = role;
            document.getElementById('new-user-name').value = (name && name !== 'null' && name !== 'undefined') ? name : '';
            document.getElementById('new-user-account-id').value = (accountId && accountId !== 'null' && accountId !== 'undefined') ? accountId : '';
            document.getElementById('new-user-password').value = ''; 
            
            isEditingUser = true;
            const form = document.getElementById('create-user-form');
            const btn = form ? form.querySelector('button[type="submit"]') : null;
            const submitBtn = btn || (form ? form.querySelector('button') : null);
            
            if(submitBtn) submitBtn.innerHTML = '<i class="fas fa-save"></i> Actualizar Usuario';
            
            let cancelBtn = document.getElementById('cancel-edit-user-btn');
            if(!cancelBtn && submitBtn) {
                cancelBtn = document.createElement('button');
                cancelBtn.id = 'cancel-edit-user-btn';
                cancelBtn.type = 'button';
                cancelBtn.className = 'secondary';
                cancelBtn.style.width = '100%';
                cancelBtn.style.marginTop = '10px';
                cancelBtn.innerHTML = '<i class="fas fa-times"></i> Cancelar Edición';
                cancelBtn.onclick = window.resetUserForm;
                submitBtn.parentNode.insertBefore(cancelBtn, submitBtn.nextSibling);
            }
            if(cancelBtn) cancelBtn.style.display = 'block';
            
            if(form) form.scrollIntoView({ behavior: 'smooth' });
        };

        window.deleteUser = async function(username) {
            if(!confirm(`¿Estás seguro de que quieres eliminar al usuario ${username}?`)) return;
            try {
                const res = await apiDelete(`/users/by-username/${username}`);
                if (res.success || res.message) {
                    showToast('success', 'Eliminado', `Usuario ${username} eliminado.`);
                    loadAdminUsers();
                } else {
                    showToast('error', 'Error', 'No se pudo eliminar el usuario.');
                }
            } catch (e) {
                showToast('error', 'Error', e.message);
            }
        };

        window.loadAdminUsers = async function() {
            const tbody = document.getElementById('admin-users-list');
            if (!tbody) return;
            tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;">Cargando...</td></tr>';

            const filterAccount = document.getElementById('filter-users-account').value.trim();
            
            try {
                let targetContext = window.POS_ACCOUNT_ID;
                // Si somos super admin (andres) y no filtramos, pedimos todo el directorio
                const isSuper = currentUser && (currentUser.role === 'super_admin' || currentUser.username === 'andres');
                
                if (!filterAccount && isSuper) {
                     const baseHeaders = (window.getAuthHeaders ? window.getAuthHeaders() : {});
                     const res = await fetch(`${window.API_BASE}/users`, {
                        headers: { 
                            'Accept': 'application/json',
                            ...baseHeaders,
                            'X-Account-ID': 'all_accounts_super_admin'
                        }
                     });
                     if(res.status === 403) { throw new Error('Acceso denegado'); }
                     if(!res.ok) throw new Error('Error cargando directorio global');
                     const users = await res.json();
                     renderAdminUsers(users);
                     return;
                }
                
                if (filterAccount) {
                     const baseHeaders = (window.getAuthHeaders ? window.getAuthHeaders() : {});
                     const res = await fetch(`${window.API_BASE}/users`, {
                        headers: { 
                            'Accept': 'application/json',
                            ...baseHeaders,
                            'X-Account-ID': filterAccount
                        }
                     });
                     if(!res.ok) throw new Error('Error cargando usuarios de cuenta ' + filterAccount);
                     const users = await res.json();
                     renderAdminUsers(users);
                     return;
                }

                if (currentUser && currentUser.role !== 'admin' && currentUser.role !== 'super_admin') {
                    throw new Error('Acceso denegado');
                }
                const users = await apiGet('/users');
                renderAdminUsers(users);

            } catch (e) {
                console.error(e);
                tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; color:red;">Error: ${e.message}</td></tr>`;
            }
        };

        function renderAdminUsers(users) {
            const tbody = document.getElementById('admin-users-list');
            if (!tbody) return;
            tbody.innerHTML = '';
            
            if (!users || users.length === 0) {
                tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;">No hay usuarios encontrados.</td></tr>';
                return;
            }

            const roleMap = {
                'super_admin': 'Super Admin',
                'admin': 'Administrador',
                'cashier': 'Cajero',
                'local': 'Local'
            };

            const statusMap = {
                'active': 'Activo',
                'inactive': 'Inactivo',
                'disabled': 'Deshabilitado',
                'suspended': 'Suspendido'
            };

            users.forEach(u => {
                const roleText = roleMap[u.role] || u.role || 'Cajero';
                const statusText = statusMap[u.status] || u.status || 'Activo';
                
                const tr = document.createElement('tr');
                tr.innerHTML = `
                    <td>${u.username}</td>
                    <td><span class="role-badge role-${u.role}">${roleText}</span></td>
                    <td>${u.account_id || u.store || '-'}</td>
                    <td>${u.name || '-'}</td>
                    <td><span class="status-badge status-${u.status}">${statusText}</span></td>
                    <td>
                        <button class="icon-btn edit-btn" onclick="editUser('${u.username}', '${u.role}', '${u.name || ''}', '${u.account_id || ''}')" title="Editar">
                            <i class="fas fa-edit"></i>
                        </button>
                        <button class="icon-btn delete-btn" onclick="deleteUser('${u.username}')" title="Borrar" style="color: red; margin-left: 5px;">
                            <i class="fas fa-trash"></i>
                        </button>
                    </td>
                `;
                tbody.appendChild(tr);
            });
        }

        // ===== DEVOLUCIONES =====

        async function updateDevolucionesPanel() {
            const details = document.getElementById('devolucion-sale-details');
            if (details) details.style.display = 'none';
            await syncFetchDevoluciones();
            renderDevolucionesHistory();
        }

        function renderDevolucionesHistory() {
            const container = document.getElementById('devoluciones-history-list');
            if (!container) return;
            if (!devoluciones || devoluciones.length === 0) {
                container.innerHTML = '<p style="color:var(--text-muted,#888); text-align:center; padding:1rem;">No hay devoluciones registradas aún.</p>';
                return;
            }
            const sorted = [...devoluciones].sort((a,b) => new Date(b.date) - new Date(a.date));
            const refundLabels = { efectivo: 'Efectivo', transferencia: 'Transferencia', credito_cliente: 'Crédito al cliente' };
            container.innerHTML = sorted.map(dev => `
                <div class="devolucion-history-item">
                    <div class="devolucion-history-header">
                        <span class="devolucion-badge"><i class="fas fa-undo-alt"></i> Devolución</span>
                        <strong>Factura original: #${dev.originalInvoiceNumber || dev.originalSaleId}</strong>
                        <span>${new Date(dev.date).toLocaleString()}</span>
                        <span>Cajero: ${dev.cashier || '-'}</span>
                    </div>
                    <div class="devolucion-history-items">
                        ${(dev.items || []).map(it => `
                            <div class="devolucion-history-product">
                                <span>${it.name} × ${it.quantity}</span>
                                <span>${formatCurrency(it.subtotal)}</span>
                            </div>`).join('')}
                    </div>
                    <div class="devolucion-history-footer">
                        <span>Reembolso: <strong>${refundLabels[dev.refundMethod] || dev.refundMethod}</strong></span>
                        <span class="devolucion-history-total">Total devuelto: <strong>${formatCurrency(dev.total)}</strong></span>
                    </div>
                    ${dev.reason ? `<div class="devolucion-history-reason"><i class="fas fa-comment"></i> ${dev.reason}</div>` : ''}
                </div>
            `).join('');
        }

        async function searchSaleForReturn() {
            const input = document.getElementById('devolucion-invoice-search');
            const query = (input?.value || '').trim().toUpperCase();
            if (!query) { showToast('error', 'Campo vacío', 'Ingresa un número de factura'); return; }

            const details = document.getElementById('devolucion-sale-details');
            if (details) { details.innerHTML = '<p style="text-align:center;"><i class="fas fa-spinner fa-spin"></i> Buscando...</p>'; details.style.display = 'block'; }

            let found = null;

            if (window.USE_API) {
                try {
                    const accId = window.POS_ACCOUNT_ID || localStorage.getItem('account_id') || 'default';
                    const startISO = new Date(Date.now() - 2*365*24*3600*1000).toISOString().slice(0,10) + 'T00:00:00';
                    const endISO = new Date().toISOString().slice(0,10) + 'T23:59:59';
                    const r = await fetch(`${window.API_BASE || '/api'}/sales?start=${encodeURIComponent(startISO)}&end=${encodeURIComponent(endISO)}&store=all`, {
                        headers: { 'X-Account-ID': accId }
                    });
                    if (r.ok) {
                        const serverList = await r.json();
                        found = serverList.find(s => {
                            const inv = String(s.invoice_number || s.invoiceNumber || s.id || '').toUpperCase();
                            return inv.includes(query) || inv === query;
                        }) || null;
                    }
                } catch (e) { console.warn('searchSaleForReturn server error:', e); }
            }

            if (!found) {
                found = (sales || []).find(s => {
                    const inv = String(s.invoiceNumber || s.id || '').toUpperCase();
                    return inv.includes(query) || inv === query;
                }) || null;
            }

            if (!found) {
                if (details) details.innerHTML = '<p style="color:red; text-align:center; padding:0.5rem;">No se encontró ninguna factura con ese número.</p>';
                return;
            }

            renderSaleForReturn(found);
        }

        function renderSaleForReturn(sale) {
            const details = document.getElementById('devolucion-sale-details');
            if (!details) return;
            const invoiceNum = sale.invoice_number || sale.invoiceNumber || String(sale.id).substring(0,6);
            // Normalizar items: el servidor usa product_name/qty, el local usa name/quantity
            const rawItems = (sale.items || sale.sale_items || []);
            const items = rawItems.map(it => ({
                code: it.code || it.sku || '',
                name: it.name || it.product_name || it.productName || '(sin nombre)',
                quantity: Number(it.quantity || it.qty || 1),
                price: Number(it.price || 0),
                weightKg: it.weightKg || 0
            }));
            const prevDevs = (devoluciones || []).filter(d => String(d.originalSaleId) === String(sale.id));
            const alreadyReturnedQty = {};
            prevDevs.forEach(d => (d.items || []).forEach(it => {
                alreadyReturnedQty[it.code || it.name] = (alreadyReturnedQty[it.code || it.name] || 0) + (it.quantity || 0);
            }));

            const itemsHtml = items.map((it, idx) => {
                const key = it.code || it.name;
                const maxQty = (it.quantity || it.weightKg || 1) - (alreadyReturnedQty[key] || 0);
                if (maxQty <= 0) return '';
                return `
                <div class="devolucion-item-row">
                    <input type="checkbox" id="dev-check-${idx}" checked onchange="toggleDevolucionItem(${idx})">
                    <label for="dev-check-${idx}" style="flex:1; cursor:pointer;">
                        <strong>${it.name}</strong>
                        <span style="color:var(--text-muted,#888); font-size:0.85em;"> &mdash; ${formatCurrency(it.price)} c/u</span>
                    </label>
                    <div style="display:flex; align-items:center; gap:0.4rem;">
                        <label style="font-size:0.85em;">Cant.:</label>
                        <input type="number" id="dev-qty-${idx}" min="1" max="${maxQty}" value="${maxQty}" style="width:70px; text-align:center;" onchange="recalcDevolucionTotal()">
                        <span style="font-size:0.85em; color:var(--text-muted,#888);">/ ${maxQty}</span>
                    </div>
                    <span id="dev-subtotal-${idx}" style="min-width:80px; text-align:right; font-weight:600;">${formatCurrency(it.price * maxQty)}</span>
                </div>`;
            }).join('');

            const itemsAvailable = items.some((it) => {
                const key = it.code || it.name;
                return ((it.quantity || it.weightKg || 1) - (alreadyReturnedQty[key] || 0)) > 0;
            });

            details.innerHTML = `
            <div class="devolucion-sale-card">
                <div class="devolucion-sale-card-header">
                    <div>
                        <strong style="font-size:1.05em;">Factura #${invoiceNum}</strong>
                        <span style="margin-left:1rem; color:var(--text-muted,#888); font-size:0.9em;">${new Date(sale.date).toLocaleString()}</span>
                    </div>
                    <div style="font-size:1.1em; font-weight:700;">Total original: ${formatCurrency(sale.total)}</div>
                </div>
                ${!itemsAvailable ? '<p style="color:orange; text-align:center; padding:0.75rem;">Todos los artículos de esta factura ya fueron devueltos.</p>' : `
                <div style="margin-bottom:1rem;">${itemsHtml}</div>
                <div class="devolucion-controls">
                    <div style="flex:1; min-width:160px;">
                        <label class="form-label">Motivo (opcional)</label>
                        <input type="text" id="devolucion-reason" placeholder="Ej: Producto defectuoso">
                    </div>
                    <div style="min-width:180px;">
                        <label class="form-label">Método de reembolso</label>
                        <select id="devolucion-refund-method">
                            <option value="efectivo">Efectivo</option>
                            <option value="transferencia">Transferencia</option>
                            <option value="credito_cliente">Crédito al cliente</option>
                        </select>
                    </div>
                    <div style="min-width:140px; text-align:right;">
                        <label class="form-label">Total a devolver</label>
                        <div id="devolucion-total-display" class="devolucion-total-display">${formatCurrency(sale.total)}</div>
                    </div>
                    <button class="primary devolucion-process-btn" onclick="processDevolucion('${sale.id}', '${invoiceNum}')">
                        <i class="fas fa-undo-alt"></i> Procesar Devolución
                    </button>
                </div>`}
            </div>`;
            details.style.display = 'block';
            // Guardar la venta con items ya normalizados para que processDevolucion los use correctamente
            window._devolucionCurrentSale = Object.assign({}, sale, { items: items });
            window._devolucionAlreadyReturned = alreadyReturnedQty;
        }

        function toggleDevolucionItem(idx) {
            const check = document.getElementById(`dev-check-${idx}`);
            const qtyInput = document.getElementById(`dev-qty-${idx}`);
            const subtotalEl = document.getElementById(`dev-subtotal-${idx}`);
            if (!check || !qtyInput) return;
            qtyInput.disabled = !check.checked;
            if (!check.checked && subtotalEl) subtotalEl.textContent = formatCurrency(0);
            recalcDevolucionTotal();
        }

        function recalcDevolucionTotal() {
            const sale = window._devolucionCurrentSale;
            if (!sale) return;
            const items = sale.items || sale.sale_items || [];
            const alreadyReturned = window._devolucionAlreadyReturned || {};
            let total = 0;
            items.forEach((it, idx) => {
                const key = it.code || it.name;
                const maxQty = (it.quantity || it.weightKg || 1) - (alreadyReturned[key] || 0);
                if (maxQty <= 0) return;
                const check = document.getElementById(`dev-check-${idx}`);
                const qtyInput = document.getElementById(`dev-qty-${idx}`);
                const subtotalEl = document.getElementById(`dev-subtotal-${idx}`);
                if (!check || !check.checked) { if (subtotalEl) subtotalEl.textContent = formatCurrency(0); return; }
                const qty = Math.min(Math.max(1, Number(qtyInput?.value) || 1), maxQty);
                if (qtyInput) qtyInput.value = qty;
                const sub = (it.price || 0) * qty;
                total += sub;
                if (subtotalEl) subtotalEl.textContent = formatCurrency(sub);
            });
            const totalEl = document.getElementById('devolucion-total-display');
            if (totalEl) totalEl.textContent = formatCurrency(total);
        }

        function processDevolucion(originalSaleId, originalInvoiceNumber) {
            const sale = window._devolucionCurrentSale;
            if (!sale) { showToast('error', 'Error', 'No hay venta seleccionada'); return; }
            const items = sale.items || sale.sale_items || [];
            const alreadyReturned = window._devolucionAlreadyReturned || {};
            const returnItems = [];
            let total = 0;

            items.forEach((it, idx) => {
                const key = it.code || it.name;
                const maxQty = (it.quantity || it.weightKg || 1) - (alreadyReturned[key] || 0);
                if (maxQty <= 0) return;
                const check = document.getElementById(`dev-check-${idx}`);
                if (!check || !check.checked) return;
                const qty = Math.min(Math.max(1, Number(document.getElementById(`dev-qty-${idx}`)?.value) || 1), maxQty);
                const sub = (it.price || 0) * qty;
                total += sub;
                returnItems.push({ code: it.code || '', name: it.name, quantity: qty, price: it.price || 0, subtotal: sub });
            });

            if (returnItems.length === 0) { showToast('error', 'Sin artículos', 'Selecciona al menos un artículo a devolver'); return; }

            const reason = document.getElementById('devolucion-reason')?.value?.trim() || '';
            const refundMethod = document.getElementById('devolucion-refund-method')?.value || 'efectivo';
            const cashier = currentUser?.name || currentUser?.username || 'Sistema';
            const refundLabels = { efectivo: 'efectivo', transferencia: 'transferencia', credito_cliente: 'crédito al cliente' };

            if (!confirm(`¿Confirmar devolución de ${returnItems.length} artículo(s) por ${formatCurrency(total)} (${refundLabels[refundMethod] || refundMethod})?`)) return;

            // Restaurar stock
            returnItems.forEach(ri => {
                const prod = (products || []).find(p => p.code === ri.code || p.name === ri.name);
                if (prod) {
                    prod.stock = (Number(prod.stock) || 0) + ri.quantity;
                    try {
                        stockMovements.push({
                            id: Date.now().toString() + Math.random().toString(36).slice(2),
                            date: new Date().toISOString(),
                            productCode: prod.code,
                            productName: prod.name,
                            type: 'devolucion',
                            quantity: ri.quantity,
                            reason: `Devolución factura #${originalInvoiceNumber}`,
                            user: cashier
                        });
                    } catch (_) {}
                }
            });

            const devolucion = {
                id: Date.now().toString() + Math.random().toString(36).slice(2),
                date: new Date().toISOString(),
                originalSaleId: String(originalSaleId),
                originalInvoiceNumber: originalInvoiceNumber,
                items: returnItems,
                total: total,
                reason: reason,
                refundMethod: refundMethod,
                cashier: cashier
            };
            devoluciones.push(devolucion);
            saveToLocalStorage();

            if (window.USE_API) {
                try {
                    if (window.apiPost) {
                        window.apiPost('/devoluciones', devolucion).catch(() => {});
                    } else {
                        const accId = window.POS_ACCOUNT_ID || localStorage.getItem('account_id') || 'default';
                        fetch(`${window.API_BASE || '/api'}/devoluciones`, {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json', 'X-Account-ID': accId, 'Authorization': window.POS_SESSION_TOKEN ? `Bearer ${window.POS_SESSION_TOKEN}` : '' },
                            body: JSON.stringify(devolucion)
                        }).catch(() => {});
                    }
                } catch (_) {}
            }

            showToast('success', '✅ Devolución procesada', `${formatCurrency(total)} a devolver por ${refundLabels[refundMethod] || refundMethod}`);
            const details = document.getElementById('devolucion-sale-details');
            if (details) details.style.display = 'none';
            const input = document.getElementById('devolucion-invoice-search');
            if (input) input.value = '';
            window._devolucionCurrentSale = null;
            renderDevolucionesHistory();
        }

        window.updateDevolucionesPanel = updateDevolucionesPanel;
        window.searchSaleForReturn = searchSaleForReturn;
        window.renderSaleForReturn = renderSaleForReturn;
        window.toggleDevolucionItem = toggleDevolucionItem;
        window.recalcDevolucionTotal = recalcDevolucionTotal;
        window.processDevolucion = processDevolucion;
