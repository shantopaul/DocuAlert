/**
 * Centralized DocuAlert REST API Client
 * Handles JSON, FormData, encrypted binary Blob streams,
 * Login Bearer sessions (Authorization), and Vault PIN tokens (X-Vault-Token).
 */
(function initDocuAlertApi(global) {
  'use strict';

  const AUTH_TOKEN_KEY = 'docualert_auth_token';
  const VAULT_TOKEN_KEY = 'docualert_vault_token';

  class ApiError extends Error {
    constructor(status, code, message) {
      super(message || 'Request failed');
      this.name = 'ApiError';
      this.status = status;
      this.code = code || 'REQUEST_FAILED';
    }
  }

  function buildUrl(path, query) {
    const base = global.DocuAlertConfig ? global.DocuAlertConfig.API_BASE_URL : '';
    const url = `${base}${path}`;
    if (!query || typeof query !== 'object') return url;

    const params = new URLSearchParams();
    Object.entries(query).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== '' && value !== 'All') {
        params.set(key, String(value));
      }
    });
    const qs = params.toString();
    return qs ? `${url}?${qs}` : url;
  }

  function getAuthToken() {
    try {
      return (
        global.localStorage.getItem(AUTH_TOKEN_KEY) ||
        global.sessionStorage.getItem(AUTH_TOKEN_KEY) ||
        ''
      );
    } catch (_) {
      return '';
    }
  }

  function setAuthToken(token, rememberMe = true) {
    try {
      global.localStorage.removeItem(AUTH_TOKEN_KEY);
      global.sessionStorage.removeItem(AUTH_TOKEN_KEY);
      if (token) {
        if (rememberMe) {
          global.localStorage.setItem(AUTH_TOKEN_KEY, token);
        } else {
          global.sessionStorage.setItem(AUTH_TOKEN_KEY, token);
        }
      }
    } catch (_) {
      // Ignore storage restrictions
    }
  }

  function clearAuthToken() {
    setAuthToken('');
    clearVaultToken();
  }

  function getVaultToken() {
    try {
      return global.sessionStorage.getItem(VAULT_TOKEN_KEY) || '';
    } catch (_) {
      return '';
    }
  }

  function setVaultToken(token) {
    try {
      if (token) {
        global.sessionStorage.setItem(VAULT_TOKEN_KEY, token);
      } else {
        global.sessionStorage.removeItem(VAULT_TOKEN_KEY);
      }
    } catch (_) {
      // Ignore storage restrictions
    }
  }

  function clearVaultToken() {
    setVaultToken('');
  }

  function redirectToLoginIfNeeded(errCode) {
    if (errCode !== 'AUTH_REQUIRED') return;
    clearAuthToken();
    const currentFile =
      (global.location.pathname.split('/').pop() || 'index.html') +
      (global.location.search || '');
    if (!currentFile.startsWith('login.html')) {
      global.location.replace(
        `login.html?next=${encodeURIComponent(currentFile)}`
      );
    }
  }

  function buildAuthHeaders(extraHeaders = {}) {
    const headers = { ...extraHeaders };
    const authToken = getAuthToken();
    if (authToken && !headers.Authorization) {
      headers.Authorization = `Bearer ${authToken}`;
    }
    const vaultToken = getVaultToken();
    if (vaultToken && !headers['X-Vault-Token']) {
      headers['X-Vault-Token'] = vaultToken;
    }
    return headers;
  }

  async function requestJson(path, options = {}) {
    const {
      method = 'GET',
      body,
      query,
      headers = {},
      skipAuthRedirect = false,
    } = options;
    const finalHeaders = buildAuthHeaders(headers);

    const fetchOptions = {
      method,
      headers: finalHeaders,
    };

    if (body instanceof FormData) {
      fetchOptions.body = body;
    } else if (body !== undefined) {
      finalHeaders['Content-Type'] = 'application/json';
      fetchOptions.body = JSON.stringify(body);
    }

    let response;
    try {
      response = await global.fetch(buildUrl(path, query), fetchOptions);
    } catch (_) {
      throw new ApiError(
        0,
        'NETWORK_ERROR',
        'Unable to reach the DocuAlert server. Check that the backend is running.'
      );
    }

    let payload = null;
    try {
      payload = await response.json();
    } catch (_) {
      payload = null;
    }

    if (!response.ok || (payload && payload.success === false)) {
      const errCode = payload?.error?.code || `HTTP_${response.status}`;
      const errMsg =
        payload?.error?.message ||
        `Server responded with status ${response.status}.`;
      if (response.status === 401 && !skipAuthRedirect) {
        redirectToLoginIfNeeded(errCode);
      }
      throw new ApiError(response.status, errCode, errMsg);
    }

    return payload ? payload.data : null;
  }

  async function requestBlob(path, options = {}) {
    const { query, headers = {} } = options;
    let response;
    try {
      response = await global.fetch(buildUrl(path, query), {
        method: 'GET',
        headers: buildAuthHeaders(headers),
      });
    } catch (_) {
      throw new ApiError(
        0,
        'NETWORK_ERROR',
        'Unable to reach the DocuAlert server.'
      );
    }

    if (!response.ok) {
      let payload = null;
      try {
        payload = await response.json();
      } catch (_) {
        payload = null;
      }
      const errCode = payload?.error?.code || `HTTP_${response.status}`;
      if (response.status === 401) {
        redirectToLoginIfNeeded(errCode);
      }
      throw new ApiError(
        response.status,
        errCode,
        payload?.error?.message || 'Failed to decrypt document file.'
      );
    }

    return {
      blob: await response.blob(),
      contentType:
        response.headers.get('content-type') || 'application/octet-stream',
    };
  }

  global.DocuAlertAPI = {
    ApiError,
    getAuthToken,
    setAuthToken,
    clearAuthToken,
    getVaultToken,
    setVaultToken,
    clearVaultToken,

    // Health
    getHealth: () => requestJson('/api/health', { skipAuthRedirect: true }),

    // Account Authentication (Login / Sign Up / Session)
    getAuthStatus: () =>
      requestJson('/api/auth/status', { skipAuthRedirect: true }),
    signup: async (payload) => {
      const data = await requestJson('/api/auth/signup', {
        method: 'POST',
        body: payload,
        skipAuthRedirect: true,
      });
      if (data && data.token) {
        setAuthToken(data.token, true);
      }
      return data;
    },
    login: async (payload) => {
      const data = await requestJson('/api/auth/login', {
        method: 'POST',
        body: payload,
        skipAuthRedirect: true,
      });
      if (data && data.token) {
        setAuthToken(data.token, payload.rememberMe !== false);
      }
      return data;
    },
    getCurrentUser: () =>
      requestJson('/api/auth/me', { skipAuthRedirect: true }),
    logout: async () => {
      try {
        if (getAuthToken()) {
          await requestJson('/api/auth/logout', {
            method: 'POST',
            skipAuthRedirect: true,
          });
        }
      } catch (_) {
        // Always clear client session even if server already expired token
      } finally {
        clearAuthToken();
      }
    },

    // User Profile & Vault PIN
    getUser: () => requestJson('/api/user'),
    updateUser: (data) => requestJson('/api/user', { method: 'PUT', body: data }),
    unlockVault: async (pin) => {
      const data = await requestJson('/api/user/auth', {
        method: 'POST',
        body: { pin },
      });
      const vToken = data && (data.vaultToken || data.token);
      if (vToken) {
        setVaultToken(vToken);
      }
      return data;
    },
    lockVault: async () => {
      try {
        await requestJson('/api/user/lock', { method: 'POST' });
      } finally {
        clearVaultToken();
      }
    },

    // Documents
    getDashboard: () => requestJson('/api/documents/dashboard'),
    getStorageSummary: () => requestJson('/api/documents/storage'),
    listDocuments: (filters) =>
      requestJson('/api/documents', { query: filters }),
    getDocument: (id) =>
      requestJson(`/api/documents/${encodeURIComponent(id)}`),
    createDocument: (formData) =>
      requestJson('/api/documents', { method: 'POST', body: formData }),
    updateDocument: (id, payload) =>
      requestJson(`/api/documents/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: payload,
      }),
    renewDocument: (id, payload) =>
      requestJson(`/api/documents/${encodeURIComponent(id)}/renew`, {
        method: 'POST',
        body: payload,
      }),
    deleteDocument: (id) =>
      requestJson(`/api/documents/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      }),
    fetchDocumentFileBlob: (id, options = {}) =>
      requestBlob(`/api/documents/${encodeURIComponent(id)}/file`, options),

    // Smart Reminders
    suggestReminder: (payload) =>
      requestJson('/api/reminders/suggest', { method: 'POST', body: payload }),
    listReminders: () => requestJson('/api/reminders'),
    createReminder: (payload) =>
      requestJson('/api/reminders', { method: 'POST', body: payload }),
    updateReminder: (id, payload) =>
      requestJson(`/api/reminders/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: payload,
      }),
    deleteReminder: (id) =>
      requestJson(`/api/reminders/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      }),
    runReminderCheck: () =>
      requestJson('/api/reminders/run-check', { method: 'POST' }),

    // Notifications
    listNotifications: (filters) =>
      requestJson('/api/notifications', { query: filters }),
    markNotificationRead: (id) =>
      requestJson(`/api/notifications/${encodeURIComponent(id)}/read`, {
        method: 'PATCH',
      }),
    markAllNotificationsRead: () =>
      requestJson('/api/notifications/read-all', { method: 'PATCH' }),
    sendTestNotification: () =>
      requestJson('/api/notifications/test', { method: 'POST' }),
  };
})(window);
