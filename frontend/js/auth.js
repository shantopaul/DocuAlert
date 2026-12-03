/**
 * DocuAlert Login & Sign Up Controller
 * Handles tab switching, password strength meter, visibility toggles,
 * session redirect, and live /api/auth/login + /api/auth/signup integration.
 */
(function initAuthPage(global) {
  'use strict';

  const API = global.DocuAlertAPI;
  const THEME_STORAGE_KEY = 'docualert_theme';

  let currentMode = 'login';

  function getRedirectTarget() {
    const params = new URLSearchParams(global.location.search);
    const next = params.get('next') || 'index.html';
    // Only allow safe local relative HTML pages
    if (/^[a-z0-9_-]+\.html(\?.*)?$/i.test(next) && !next.startsWith('login.html')) {
      return next;
    }
    return 'index.html';
  }

  const SUN_ICON_SVG =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4" /><path d="M12 2v2" /><path d="M12 20v2" /><path d="M4.93 4.93l1.41 1.41" /><path d="M17.66 17.66l1.41 1.41" /><path d="M2 12h2" /><path d="M20 12h2" /><path d="M6.34 17.66l-1.41 1.41" /><path d="M19.07 4.93l-1.41 1.41" /></svg>';

  const MOON_ICON_SVG =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" /></svg>';

  function syncThemeButton(theme) {
    const toggleBtn = document.getElementById('theme-toggle-btn');
    if (!toggleBtn) return;
    const isDark = theme === 'dark';
    toggleBtn.innerHTML = isDark ? SUN_ICON_SVG : MOON_ICON_SVG;
    toggleBtn.setAttribute(
      'aria-label',
      isDark ? 'Switch to light theme' : 'Switch to dark theme'
    );
    toggleBtn.setAttribute(
      'title',
      isDark ? 'Switch to Light mode' : 'Switch to Dark mode'
    );
  }

  function applyTheme(theme, persist = true) {
    const resolved = theme === 'dark' ? 'dark' : 'light';
    const root = document.documentElement;
    const isChanging = root.getAttribute('data-theme') !== resolved;

    if (isChanging) {
      root.classList.add('theme-switching');
      root.setAttribute('data-theme', resolved);
      root.style.colorScheme = resolved;
      void root.offsetHeight;
      global.requestAnimationFrame(() => {
        root.classList.remove('theme-switching');
      });
    } else {
      root.style.colorScheme = resolved;
    }

    if (persist) {
      try {
        global.localStorage.setItem(THEME_STORAGE_KEY, resolved);
      } catch (_) {
        // Ignore storage errors
      }
    }
    syncThemeButton(resolved);
  }

  function initTheme() {
    const current =
      document.documentElement.getAttribute('data-theme') === 'dark'
        ? 'dark'
        : 'light';
    syncThemeButton(current);

    const toggleBtn = document.getElementById('theme-toggle-btn');
    if (toggleBtn) {
      toggleBtn.addEventListener('click', () => {
        const cur = document.documentElement.getAttribute('data-theme');
        applyTheme(cur === 'dark' ? 'light' : 'dark', true);
      });
    }

    global.addEventListener('storage', (e) => {
      if (e.key === THEME_STORAGE_KEY && (e.newValue === 'dark' || e.newValue === 'light')) {
        applyTheme(e.newValue, false);
      }
    });
  }

  function showAlert(message, type = 'error') {
    const el = document.getElementById('auth-alert');
    if (!el) return;
    el.className = `auth-alert auth-alert--${type}`;
    el.textContent = message;
    el.hidden = false;
  }

  function hideAlert() {
    const el = document.getElementById('auth-alert');
    if (el) el.hidden = true;
  }

  function setMode(mode) {
    currentMode = mode === 'signup' ? 'signup' : 'login';
    hideAlert();

    const isSignup = currentMode === 'signup';
    document.getElementById('login-form').hidden = isSignup;
    document.getElementById('signup-form').hidden = !isSignup;

    const tabLogin = document.getElementById('tab-login');
    const tabSignup = document.getElementById('tab-signup');
    tabLogin.classList.toggle('is-active', !isSignup);
    tabLogin.setAttribute('aria-selected', String(!isSignup));
    tabSignup.classList.toggle('is-active', isSignup);
    tabSignup.setAttribute('aria-selected', String(isSignup));

    document.getElementById('auth-heading').textContent = isSignup
      ? 'Create your vault account'
      : 'Welcome back';
    document.getElementById('auth-subheading').textContent = isSignup
      ? 'Set up your personal AES-256 encrypted document vault and expiry reminders.'
      : 'Sign in to access your encrypted document vault and expiry alerts.';

    const firstInput = isSignup
      ? document.getElementById('signup-name')
      : document.getElementById('login-email');
    if (firstInput) firstInput.focus();
  }

  function evaluatePasswordStrength(pw) {
    if (!pw) {
      return { score: 0, label: 'Use 8+ chars with letters & numbers', cls: '' };
    }
    let score = 0;
    if (pw.length >= 8) score += 1;
    if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) score += 1;
    if (/\d/.test(pw)) score += 1;
    if (/[^A-Za-z0-9]/.test(pw) || pw.length >= 12) score += 1;

    if (score <= 1) return { score: 1, label: 'Weak — add uppercase, numbers or symbols', cls: 'is-weak' };
    if (score === 2) return { score: 2, label: 'Fair — add numbers or symbols to strengthen', cls: 'is-fair' };
    if (score === 3) return { score: 3, label: 'Good password strength', cls: 'is-good' };
    return { score: 4, label: 'Strong vault password', cls: 'is-strong' };
  }

  function updatePasswordMeters() {
    const pw = document.getElementById('signup-password').value;
    const confirm = document.getElementById('signup-confirm').value;
    const { score, label, cls } = evaluatePasswordStrength(pw);

    document.querySelectorAll('#password-strength-meter .strength-bar').forEach((bar) => {
      const idx = Number(bar.getAttribute('data-bar'));
      bar.className = 'strength-bar' + (idx <= score && cls ? ` ${cls}` : '');
    });

    document.getElementById('strength-label').textContent = label;
    document.getElementById('strength-score').textContent =
      score > 0 ? ['Weak', 'Fair', 'Good', 'Strong'][score - 1] : '';

    const matchEl = document.getElementById('confirm-match-hint');
    if (!confirm) {
      matchEl.textContent = '';
      matchEl.className = 'match-hint';
    } else if (pw === confirm) {
      matchEl.textContent = 'Passwords match ✓';
      matchEl.className = 'match-hint is-match';
    } else {
      matchEl.textContent = 'Passwords do not match';
      matchEl.className = 'match-hint is-mismatch';
    }
  }

  function bindEvents() {
    document.querySelectorAll('[data-auth-tab]').forEach((btn) => {
      btn.addEventListener('click', () => setMode(btn.getAttribute('data-auth-tab')));
    });

    document.querySelectorAll('[data-switch-mode]').forEach((btn) => {
      btn.addEventListener('click', () => setMode(btn.getAttribute('data-switch-mode')));
    });

    document.querySelectorAll('[data-toggle-password]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const input = document.getElementById(btn.getAttribute('data-toggle-password'));
        if (!input) return;
        const showing = input.type === 'text';
        input.type = showing ? 'password' : 'text';
        btn.setAttribute('aria-label', showing ? 'Show password' : 'Hide password');
      });
    });

    document.getElementById('signup-password').addEventListener('input', updatePasswordMeters);
    document.getElementById('signup-confirm').addEventListener('input', updatePasswordMeters);

    // Sign In Submit
    document.getElementById('login-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      hideAlert();

      const email = document.getElementById('login-email').value.trim();
      const password = document.getElementById('login-password').value;
      const rememberMe = document.getElementById('login-remember').checked;
      const btn = document.getElementById('login-submit-btn');

      if (!email || !password) {
        showAlert('Please enter both your email address and password.', 'error');
        return;
      }

      btn.disabled = true;
      btn.textContent = 'Signing in...';

      try {
        await API.login({ email, password, rememberMe });
        showAlert('Signed in cleanly! Redirecting to your vault...', 'success');
        global.setTimeout(() => {
          global.location.replace(getRedirectTarget());
        }, 350);
      } catch (err) {
        showAlert(err.message || 'Sign in failed. Please check your credentials.', 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Sign In to Vault';
      }
    });

    // Sign Up Submit
    document.getElementById('signup-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      hideAlert();

      const name = document.getElementById('signup-name').value.trim();
      const email = document.getElementById('signup-email').value.trim();
      const mobile = document.getElementById('signup-mobile').value.trim();
      const password = document.getElementById('signup-password').value;
      const confirmPassword = document.getElementById('signup-confirm').value;
      const btn = document.getElementById('signup-submit-btn');

      if (!name || name.length < 2) {
        showAlert('Please enter your full name (at least 2 characters).', 'error');
        return;
      }
      if (!email) {
        showAlert('Please enter a valid email address.', 'error');
        return;
      }
      if (password.length < 8) {
        showAlert('Password must be at least 8 characters long.', 'error');
        return;
      }
      if (password !== confirmPassword) {
        showAlert('Passwords do not match. Please verify both fields.', 'error');
        return;
      }

      btn.disabled = true;
      btn.textContent = 'Creating account...';

      try {
        await API.signup({ name, email, mobile, password, confirmPassword });
        showAlert('Account created! Opening your DocuAlert dashboard...', 'success');
        global.setTimeout(() => {
          global.location.replace(getRedirectTarget());
        }, 400);
      } catch (err) {
        showAlert(err.message || 'Could not create account.', 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Create Encrypted Vault Account';
      }
    });
  }

  async function initSessionAndInitialTab() {
    // If already signed in with a valid token, go directly to Dashboard
    if (API.getAuthToken()) {
      try {
        await API.getCurrentUser();
        global.location.replace(getRedirectTarget());
        return;
      } catch (_) {
        API.clearAuthToken();
      }
    }

    const params = new URLSearchParams(global.location.search);
    const requestedMode = params.get('mode');
    if (requestedMode === 'signup' || requestedMode === 'login') {
      setMode(requestedMode);
      return;
    }

    // Default first-time visitors straight to Create Account when no accounts exist yet
    try {
      const status = await API.getAuthStatus();
      if (status && status.hasUsers === false) {
        setMode('signup');
        return;
      }
    } catch (_) {
      // Fall back to login tab
    }
    setMode('login');
  }

  document.addEventListener('DOMContentLoaded', () => {
    initTheme();
    bindEvents();
    initSessionAndInitialTab();
  });
})(window);
