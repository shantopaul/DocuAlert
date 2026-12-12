/**
 * Login & Sign Up Page Script
 * Handles Sign In / Create Account tabs, password show/hide buttons, and auth submit.
 */
(function initAuthPage(global) {
  'use strict';

  const API = global.DocuAlertAPI;

  function getRedirectTarget() {
    const next = new URLSearchParams(global.location.search).get('next') || 'index.html';
    return /^[a-z0-9_-]+\.html(\?.*)?$/i.test(next) && !next.startsWith('login.html') ? next : 'index.html';
  }

  function showAlert(msg, type = 'error') {
    const el = document.getElementById('auth-alert');
    if (!el) return;
    el.className = `auth-alert auth-alert--${type}`;
    el.textContent = msg;
    el.hidden = false;
  }

  function setMode(mode) {
    const isSignup = mode === 'signup';
    const alertEl = document.getElementById('auth-alert');
    if (alertEl) alertEl.hidden = true;

    document.getElementById('login-form').hidden = isSignup;
    document.getElementById('signup-form').hidden = !isSignup;
    document.getElementById('tab-login').classList.toggle('is-active', !isSignup);
    document.getElementById('tab-login').setAttribute('aria-selected', String(!isSignup));
    document.getElementById('tab-signup').classList.toggle('is-active', isSignup);
    document.getElementById('tab-signup').setAttribute('aria-selected', String(isSignup));
    document.getElementById('auth-heading').textContent = isSignup ? 'Create your vault account' : 'Welcome back';
    document.getElementById('auth-subheading').textContent = isSignup
      ? 'Set up your personal AES-256 encrypted document vault and expiry reminders.'
      : 'Sign in to access your encrypted document vault and expiry alerts.';
    document.getElementById(isSignup ? 'signup-name' : 'login-email')?.focus();
  }

  async function submitAuth(btnId, busyText, idleText, okMsg, action) {
    const btn = document.getElementById(btnId);
    btn.disabled = true;
    btn.textContent = busyText;
    try {
      await action();
      showAlert(okMsg, 'success');
      global.setTimeout(() => global.location.replace(getRedirectTarget()), 350);
    } catch (err) {
      showAlert(err.message || 'Authentication failed.');
    } finally {
      btn.disabled = false;
      btn.textContent = idleText;
    }
  }

  function bindEvents() {
    document.querySelectorAll('[data-auth-tab], [data-switch-mode]').forEach((btn) => {
      btn.addEventListener('click', () => setMode(btn.getAttribute('data-auth-tab') || btn.getAttribute('data-switch-mode')));
    });

    document.querySelectorAll('[data-toggle-password]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const input = document.getElementById(btn.getAttribute('data-toggle-password'));
        if (!input) return;
        const show = input.type !== 'text';
        input.type = show ? 'text' : 'password';
        btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
      });
    });

    document.getElementById('login-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const email = document.getElementById('login-email').value.trim();
      const password = document.getElementById('login-password').value;
      const rememberMe = document.getElementById('login-remember').checked;
      if (!email || !password) return showAlert('Please enter both your email address and password.');
      submitAuth('login-submit-btn', 'Signing in...', 'Sign In to Vault', 'Signed in cleanly! Redirecting to your vault...', () => API.login({ email, password, rememberMe }));
    });

    document.getElementById('signup-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const name = document.getElementById('signup-name').value.trim();
      const email = document.getElementById('signup-email').value.trim();
      const mobile = document.getElementById('signup-mobile').value.trim();
      const password = document.getElementById('signup-password').value;
      const confirmPassword = document.getElementById('signup-confirm').value;

      if (name.length < 2) return showAlert('Please enter your full name (at least 2 characters).');
      if (!email) return showAlert('Please enter a valid email address.');
      if (password.length < 8) return showAlert('Password must be at least 8 characters long.');
      if (password !== confirmPassword) return showAlert('Passwords do not match. Please verify both fields.');

      submitAuth('signup-submit-btn', 'Creating account...', 'Create Encrypted Vault Account', 'Account created! Opening your DocuAlert dashboard...', () => API.signup({ name, email, mobile, password, confirmPassword }));
    });
  }

  document.addEventListener('DOMContentLoaded', async () => {
    global.DocuAlertTheme?.initButton();
    bindEvents();

    if (API.getAuthToken()) {
      try { await API.getCurrentUser(); return global.location.replace(getRedirectTarget()); }
      catch (_) { API.clearAuthToken(); }
    }
    const mode = new URLSearchParams(global.location.search).get('mode');
    if (mode === 'signup' || mode === 'login') return setMode(mode);
    try {
      const status = await API.getAuthStatus();
      if (status?.hasUsers === false) return setMode('signup');
    } catch (_) {}
    setMode('login');
  });
})(window);
