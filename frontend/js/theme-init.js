/**
 * Early Theme Initializer & Shared Light/Dark Switcher
 * Runs in <head> before paint so dark/light pages never flash,
 * and exposes window.DocuAlertTheme.initButton() so login.html and app pages share one toggle.
 */
(function initThemeModule(global) {
  'use strict';

  const STORAGE_KEY = 'docualert_theme';
  const SUN_SVG =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4" /><path d="M12 2v2" /><path d="M12 20v2" /><path d="M4.93 4.93l1.41 1.41" /><path d="M17.66 17.66l1.41 1.41" /><path d="M2 12h2" /><path d="M20 12h2" /><path d="M6.34 17.66l-1.41 1.41" /><path d="M19.07 4.93l-1.41 1.41" /></svg>';
  const MOON_SVG =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" /></svg>';

  function readSavedTheme() {
    let saved = '';
    try {
      saved = global.localStorage.getItem(STORAGE_KEY) || '';
    } catch (_) {
      saved = '';
    }
    if (saved === 'dark' || saved === 'light') return saved;
    const prefersDark = global.matchMedia && global.matchMedia('(prefers-color-scheme: dark)').matches;
    return prefersDark ? 'dark' : 'light';
  }

  function syncButton(theme) {
    const btn = document.getElementById('theme-toggle-btn');
    if (!btn) return;
    const isDark = theme === 'dark';
    btn.innerHTML = isDark ? SUN_SVG : MOON_SVG;
    btn.setAttribute('aria-label', isDark ? 'Switch to light theme' : 'Switch to dark theme');
    btn.setAttribute('title', isDark ? 'Switch to Light mode' : 'Switch to Dark mode');
  }

  function applyTheme(theme, persist) {
    const resolved = theme === 'dark' ? 'dark' : 'light';
    const root = document.documentElement;
    if (root.getAttribute('data-theme') !== resolved) {
      root.classList.add('theme-switching');
      root.setAttribute('data-theme', resolved);
      root.style.colorScheme = resolved;
      void root.offsetHeight;
      global.requestAnimationFrame(() => root.classList.remove('theme-switching'));
    } else {
      root.style.colorScheme = resolved;
    }

    if (persist) {
      try {
        global.localStorage.setItem(STORAGE_KEY, resolved);
      } catch (_) {
        // Ignore storage errors
      }
    }
    syncButton(resolved);
  }

  function initButton() {
    const current = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    syncButton(current);

    const btn = document.getElementById('theme-toggle-btn');
    if (btn) {
      btn.addEventListener('click', () => {
        const active = document.documentElement.getAttribute('data-theme');
        applyTheme(active === 'dark' ? 'light' : 'dark', true);
      });
    }

    global.addEventListener('storage', (e) => {
      if (e.key === STORAGE_KEY && (e.newValue === 'dark' || e.newValue === 'light')) {
        applyTheme(e.newValue, false);
      }
    });
  }

  // Apply theme immediately before the page paints
  const initialTheme = readSavedTheme();
  document.documentElement.setAttribute('data-theme', initialTheme);
  document.documentElement.style.colorScheme = initialTheme;

  global.DocuAlertTheme = { applyTheme, initButton };
})(window);
