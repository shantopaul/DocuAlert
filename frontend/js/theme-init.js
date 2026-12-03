/**
 * Synchronous early theme initializer (loaded in <head> before paint).
 * Prevents Light <-> Dark flash (FOUC) when navigating between pages.
 */
(function initThemeBeforePaint() {
  'use strict';

  var STORAGE_KEY = 'docualert_theme';
  var theme = '';

  try {
    theme = window.localStorage.getItem(STORAGE_KEY) || '';
  } catch (_) {
    theme = '';
  }

  if (theme !== 'dark' && theme !== 'light') {
    var prefersDark =
      window.matchMedia &&
      window.matchMedia('(prefers-color-scheme: dark)').matches;
    theme = prefersDark ? 'dark' : 'light';
  }

  var root = document.documentElement;
  root.setAttribute('data-theme', theme);
  root.style.colorScheme = theme;
})();
