/**
 * Login & Sign Up Page Script
 * Manages Sign In / Create Account tabs, password strength meter, and redirect after auth.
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

  function updatePasswordMeters() {
    const pw = document.getElementById('signup-password').value;
    const confirm = document.getElementById('signup-confirm').value;
    let score = 0;
    if (pw) {
      if (pw.length >= 8) score += 1;
      if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) score += 1;
      if (/\d/.test(pw)) score += 1;
      if (/[^A-Za-z0-9]/.test(pw) || pw.length >= 12) score += 1;
    }

    const levels = [
      ['', 'Use 8+ chars with letters & numbers', ''],
      ['is-weak', 'Weak — add uppercase, numbers or symbols', 'Weak'],
      ['is-fair', 'Fair — add numbers or symbols to strengthen', 'Fair'],
      ['is-good', 'Good password strength', 'Good'],
      ['is-strong', 'Strong vault password', 'Strong'],
    ];
    const [cls, label, shortLabel] = levels[score];
    document.querySelectorAll('#password-strength-meter .strength-bar').forEach((bar) => {
      bar.className = 'strength-bar' + (Number(bar.getAttribute('data-bar')) <= score && cls ? ` ${cls}` : '');
    });
    document.getElementById('strength-label').textContent = label;
    document.getElementById('strength-score').textContent = shortLabel;

    const matchEl = document.getElementById('confirm-match-hint');
    if (!confirm) { matchEl.textContent = ''; matchEl.className = 'match-hint'; }
    else if (pw === confirm) { matchEl.textContent = 'Passwords match ✓'; matchEl.className = 'match-hint is-match'; }
    else { matchEl.textContent = 'Passwords do not match'; matchEl.className = 'match-hint is-mismatch'; }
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

    document.getElementById('signup-password').addEventListener('input', updatePasswordMeters);
    document.getElementById('signup-confirm').addEventListener('input', updatePasswordMeters);

    document.getElementById('login-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = document.getElementById('login-email').value.trim();
      const password = document.getElementById('login-password').value;
      const rememberMe = document.getElementById('login-remember').checked;
      const btn = document.getElementById('login-submit-btn');
      if (!email || !password) return showAlert('Please enter both your email address and password.');

      btn.disabled = true;
      btn.textContent = 'Signing in...';
      try {
        await API.login({ email, password, rememberMe });
        showAlert('Signed in cleanly! Redirecting to your vault...', 'success');
        global.setTimeout(() => global.location.replace(getRedirectTarget()), 350);
      } catch (err) {
        showAlert(err.message || 'Sign in failed. Please check your credentials.');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Sign In to Vault';
      }
    });

    document.getElementById('signup-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = document.getElementById('signup-name').value.trim();
      const email = document.getElementById('signup-email').value.trim();
      const mobile = document.getElementById('signup-mobile').value.trim();
      const password = document.getElementById('signup-password').value;
      const confirmPassword = document.getElementById('signup-confirm').value;
      const btn = document.getElementById('signup-submit-btn');

      if (!name || name.length < 2) return showAlert('Please enter your full name (at least 2 characters).');
      if (!email) return showAlert('Please enter a valid email address.');
      if (password.length < 8) return showAlert('Password must be at least 8 characters long.');
      if (password !== confirmPassword) return showAlert('Passwords do not match. Please verify both fields.');

      btn.disabled = true;
      btn.textContent = 'Creating account...';
      try {
        await API.signup({ name, email, mobile, password, confirmPassword });
        showAlert('Account created! Opening your DocuAlert dashboard...', 'success');
        global.setTimeout(() => global.location.replace(getRedirectTarget()), 400);
      } catch (err) {
        showAlert(err.message || 'Could not create account.');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Create Encrypted Vault Account';
      }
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
