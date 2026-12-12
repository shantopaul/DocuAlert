/**
 * Frontend API Base Config
 * Uses same-origin ("") by default so Render and Desktop local mode both work without setup.
 */
(function initDocuAlertConfig(global) {
  'use strict';

  function resolveApiBaseUrl() {
    if (typeof global.__DOCUALERT_API_BASE__ === 'string' && global.__DOCUALERT_API_BASE__.trim()) {
      return global.__DOCUALERT_API_BASE__.trim().replace(/\/+$/, '');
    }
    try {
      const saved = global.localStorage.getItem('docualert_api_base');
      if (saved && saved.trim()) return saved.trim().replace(/\/+$/, '');
    } catch (_) {
      // Ignore storage errors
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
