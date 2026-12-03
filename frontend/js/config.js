/**
 * DocuAlert Frontend Configuration
 *
 * Defaults to same-origin ("") so a single Render deployment or embedded Electron
 * Node.js server works automatically without hardcoded URLs.
 * If Frontend and Backend are deployed on separate domains, set:
 *   window.__DOCUALERT_API_BASE__ = 'https://docualert-api.onrender.com';
 * or store 'docualert_api_base' in localStorage.
 */
(function initDocuAlertConfig(global) {
  'use strict';

  function resolveApiBaseUrl() {
    if (
      typeof global.__DOCUALERT_API_BASE__ === 'string' &&
      global.__DOCUALERT_API_BASE__.trim()
    ) {
      return global.__DOCUALERT_API_BASE__.trim().replace(/\/+$/, '');
    }

    try {
      const saved = global.localStorage.getItem('docualert_api_base');
      if (saved && saved.trim()) {
        return saved.trim().replace(/\/+$/, '');
      }
    } catch (_) {
      // Ignore storage access restrictions
    }

    return '';
  }

  global.DocuAlertConfig = Object.freeze({
    get API_BASE_URL() {
      return resolveApiBaseUrl();
    },
    APP_NAME: 'DocuAlert',
  });
})(window);
