/**
 * Centralized DocuAlert REST API Client
 * Handles JSON, FormData, encrypted binary Blob streams, and Vault PIN tokens.
 */
(function initDocuAlertApi(global) {
  'use strict';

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

  function buildAuthHeaders(extraHeaders = {}) {
    const headers = { ...extraHeaders };
    const token = getVaultToken();
    if (token && !headers.Authorization) {
      headers.Authorization = `Bearer ${token}`;
    }
    return headers;
  }

  async function requestJson(path, options = {}) {
    const { method = 'GET', body, query, headers = {} } = options;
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
      throw new ApiError(
        response.status,
        payload?.error?.code || `HTTP_${response.status}`,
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
    getVaultToken,
    setVaultToken,
    clearVaultToken,

    // Health
    getHealth: () => requestJson('/api/health'),

    // User & Vault PIN
    getUser: () => requestJson('/api/user'),
    updateUser: (data) => requestJson('/api/user', { method: 'PUT', body: data }),
    unlockVault: async (pin) => {
      const data = await requestJson('/api/user/auth', {
        method: 'POST',
        body: { pin },
      });
      if (data && data.token) {
        setVaultToken(data.token);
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
