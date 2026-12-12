/**
 * Settings & Notification Profile Page Script
 * Loads/saves owner contact info & alert toggles and updates hero /api/health status.
 */
(function initSettingsPage(global) {
  'use strict';

  const API = global.DocuAlertAPI;
  const UI = global.DocuAlertUI;

  async function loadProfileAndHealth() {
    try {
      const [user, health] = await Promise.all([API.getUser(), API.getHealth()]);
      document.getElementById('user-name').value = user.name || '';
      document.getElementById('user-email').value = user.email || '';
      document.getElementById('user-mobile').value = user.mobile || '';
      document.getElementById('pref-inapp').checked = user.notifications?.inApp !== false;
      document.getElementById('pref-desktop').checked = user.notifications?.desktop !== false;
      document.getElementById('pref-email').checked = user.notifications?.email !== false;
      document.getElementById('pref-sms').checked = user.notifications?.sms !== false;

      const s = health?.services || {};
      const setHero = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
      setHero('hero-status-aes', s.encryptionKeyConfigured ? 'AES-256' : 'Missing');
      setHero('hero-status-r2', s.r2Configured ? 'Connected' : 'Pending');
      setHero('hero-status-email', s.emailConfigured ? 'Ready' : 'Optional');
      setHero('hero-status-db', s.d1Configured ? 'D1 SQL' : 'Local');
    } catch (err) {
      UI.showToast(err.message || 'Failed to load settings.', 'error');
    }
  }

  function bindEvents() {
    const saveBtn = document.getElementById('settings-save-btn');
    document.getElementById('settings-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      saveBtn.disabled = true;
      saveBtn.textContent = 'Saving...';
      try {
        await API.updateUser({
          name: document.getElementById('user-name').value.trim(),
          email: document.getElementById('user-email').value.trim(),
          mobile: document.getElementById('user-mobile').value.trim(),
          notifications: {
            inApp: document.getElementById('pref-inapp').checked,
            desktop: document.getElementById('pref-desktop').checked,
            email: document.getElementById('pref-email').checked,
            sms: document.getElementById('pref-sms').checked,
          },
        });
        UI.showToast('Settings saved cleanly.', 'success');
        await loadProfileAndHealth();
      } catch (err) {
        UI.showToast(err.message || 'Could not save settings.', 'error');
      } finally {
        saveBtn.disabled = false;
        saveBtn.textContent = 'Save Settings';
      }
    });
  }

  document.addEventListener('DOMContentLoaded', () => { UI.initShell('settings'); bindEvents(); loadProfileAndHealth(); });
})(window);
