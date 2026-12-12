/**
 * Frontend REST API Client
 * Sends all fetch() requests with Bearer login token, handles FormData uploads
 * and Blob downloads, and redirects to login.html on 401 session expiry.
 */
(function initDocuAlertApi(global) {
  'use strict';

  const AUTH_TOKEN_KEY = 'docualert_auth_token';

  function getApiBaseUrl() {
    if (typeof global.__DOCUALERT_API_BASE__ === 'string' && global.__DOCUALERT_API_BASE__.trim()) {
      return global.__DOCUALERT_API_BASE__.trim().replace(/\/+$/, '');
    }
    try {
      const saved = global.localStorage.getItem('docualert_api_base');
      if (saved && saved.trim()) return saved.trim().replace(/\/+$/, '');
    } catch (_) {}
    return '';
  }

  global.DocuAlertConfig = Object.freeze({ get API_BASE_URL() { return getApiBaseUrl(); }, APP_NAME: 'DocuAlert' });

  class ApiError extends Error {
    constructor(status, code, message) {
      super(message || 'Request failed');
      this.name = 'ApiError';
      this.status = status;
      this.code = code || 'REQUEST_FAILED';
    }
  }

  function buildUrl(path, query) {
    const url = `${getApiBaseUrl()}${path}`;
    if (!query || typeof query !== 'object') return url;
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== null && v !== '' && v !== 'All') params.set(k, String(v));
    }
    const qs = params.toString();
    return qs ? `${url}?${qs}` : url;
  }

  function getAuthToken() {
    try {
      return global.localStorage.getItem(AUTH_TOKEN_KEY) || global.sessionStorage.getItem(AUTH_TOKEN_KEY) || '';
    } catch (_) {
      return '';
    }
  }

  function setAuthToken(token, rememberMe = true) {
    try {
      global.localStorage.removeItem(AUTH_TOKEN_KEY);
      global.sessionStorage.removeItem(AUTH_TOKEN_KEY);
      if (token) (rememberMe ? global.localStorage : global.sessionStorage).setItem(AUTH_TOKEN_KEY, token);
    } catch (_) {}
  }

  function clearAuthToken() {
    setAuthToken('');
  }

  function handleErrorResponse(status, payload, skipAuthRedirect, fallbackMsg) {
    const code = payload?.error?.code || `HTTP_${status}`;
    const msg = payload?.error?.message || fallbackMsg || `Server responded with status ${status}.`;
    if (status === 401 && !skipAuthRedirect) {
      clearAuthToken();
      const curr = (global.location.pathname.split('/').pop() || 'index.html') + (global.location.search || '');
      if (!curr.startsWith('login.html')) global.location.replace(`login.html?next=${encodeURIComponent(curr)}`);
    }
    throw new ApiError(status, code, msg);
  }

  async function requestJson(path, options = {}) {
    const { method = 'GET', body, query, headers = {}, skipAuthRedirect = false } = options;
    const finalHeaders = { ...headers };
    const token = getAuthToken();
    if (token && !finalHeaders.Authorization) finalHeaders.Authorization = `Bearer ${token}`;

    const fetchOpts = { method, headers: finalHeaders };
    if (body instanceof FormData) {
      fetchOpts.body = body;
    } else if (body !== undefined) {
      finalHeaders['Content-Type'] = 'application/json';
      fetchOpts.body = JSON.stringify(body);
    }

    let response;
    try {
      response = await global.fetch(buildUrl(path, query), fetchOpts);
    } catch (_) {
      throw new ApiError(0, 'NETWORK_ERROR', 'Unable to reach the DocuAlert server. Check that the backend is running.');
    }

    const payload = await response.json().catch(() => null);
    if (!response.ok || (payload && payload.success === false)) {
      handleErrorResponse(response.status, payload, skipAuthRedirect);
    }
    return payload ? payload.data : null;
  }

  async function requestBlob(path) {
    const headers = {};
    const token = getAuthToken();
    if (token) headers.Authorization = `Bearer ${token}`;

    let response;
    try {
      response = await global.fetch(buildUrl(path), { method: 'GET', headers });
    } catch (_) {
      throw new ApiError(0, 'NETWORK_ERROR', 'Unable to reach the DocuAlert server.');
    }
    if (!response.ok) {
      const payload = await response.json().catch(() => null);
      handleErrorResponse(response.status, payload, false, 'Failed to decrypt document file.');
    }
    return { blob: await response.blob(), contentType: response.headers.get('content-type') || 'application/octet-stream' };
  }

  global.DocuAlertAPI = {
    ApiError, getAuthToken, setAuthToken, clearAuthToken,
    getHealth: () => requestJson('/api/health', { skipAuthRedirect: true }),
    getAuthStatus: () => requestJson('/api/auth/status', { skipAuthRedirect: true }),
    signup: async (p) => {
      const d = await requestJson('/api/auth/signup', { method: 'POST', body: p, skipAuthRedirect: true });
      if (d?.token) setAuthToken(d.token, true);
      return d;
    },
    login: async (p) => {
      const d = await requestJson('/api/auth/login', { method: 'POST', body: p, skipAuthRedirect: true });
      if (d?.token) setAuthToken(d.token, p.rememberMe !== false);
      return d;
    },
    getCurrentUser: () => requestJson('/api/auth/me', { skipAuthRedirect: true }),
    logout: async () => {
      try { if (getAuthToken()) await requestJson('/api/auth/logout', { method: 'POST', skipAuthRedirect: true }); } catch (_) {}
      finally { clearAuthToken(); }
    },
    getUser: () => requestJson('/api/user'),
    updateUser: (data) => requestJson('/api/user', { method: 'PUT', body: data }),
    getDashboard: () => requestJson('/api/documents/dashboard'),
    getStorageSummary: () => requestJson('/api/documents/storage'),
    listDocuments: (filters) => requestJson('/api/documents', { query: filters }),
    getDocument: (id) => requestJson(`/api/documents/${encodeURIComponent(id)}`),
    createDocument: (formData) => requestJson('/api/documents', { method: 'POST', body: formData }),
    updateDocument: (id, payload) => requestJson(`/api/documents/${encodeURIComponent(id)}`, { method: 'PUT', body: payload }),
    renewDocument: (id, payload) => requestJson(`/api/documents/${encodeURIComponent(id)}/renew`, { method: 'POST', body: payload }),
    deleteDocument: (id) => requestJson(`/api/documents/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    fetchDocumentFileBlob: (id) => requestBlob(`/api/documents/${encodeURIComponent(id)}/file`),
    suggestReminder: (payload) => requestJson('/api/reminders/suggest', { method: 'POST', body: payload }),
    listReminders: () => requestJson('/api/reminders'),
    createReminder: (payload) => requestJson('/api/reminders', { method: 'POST', body: payload }),
    updateReminder: (id, payload) => requestJson(`/api/reminders/${encodeURIComponent(id)}`, { method: 'PUT', body: payload }),
    deleteReminder: (id) => requestJson(`/api/reminders/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    runReminderCheck: () => requestJson('/api/reminders/run-check', { method: 'POST' }),
    listNotifications: (filters) => requestJson('/api/notifications', { query: filters }),
    markNotificationRead: (id) => requestJson(`/api/notifications/${encodeURIComponent(id)}/read`, { method: 'PATCH' }),
    markAllNotificationsRead: () => requestJson('/api/notifications/read-all', { method: 'PATCH' }),
    sendTestNotification: () => requestJson('/api/notifications/test', { method: 'POST' }),
  };
})(window);
