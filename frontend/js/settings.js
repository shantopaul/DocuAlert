/**
 * Settings & Notification Profile Page Script
 * Loads/saves owner profile and alert channel toggles, shows /api/health status,
 * and triggers Test High-Priority Alerts.
 */
(function initSettingsPage(global) {
  'use strict';

  const API = global.DocuAlertAPI;
  const UI = global.DocuAlertUI;

  function setStatusBadge(elId, isReady, okLabel, warnLabel) {
    const el = document.getElementById(elId);
    if (!el) return;
    el.className = `badge ${isReady ? 'badge-valid' : 'badge-soon'}`;
    el.textContent = isReady ? okLabel : warnLabel;
    const tile = el.closest('.status-tile');
    if (tile) {
      tile.classList.toggle('status-tile--ok', Boolean(isReady));
      tile.classList.toggle('status-tile--warn', !isReady);
    }
  }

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

      setStatusBadge('status-aes-badge', s.encryptionKeyConfigured, 'Active', 'Set Key in .env');
      setStatusBadge('status-r2-badge', s.r2Configured, 'Configured', 'Set R2 in .env');
      setStatusBadge('status-email-badge', s.emailConfigured, 'Ready', 'Optional (.env)');
      setStatusBadge('status-sms-badge', s.smsConfigured, 'Live Gateway', 'Demo Audit Mode');
      document.getElementById('status-sms-provider-text').textContent = s.smsConfigured
        ? `Provider: ${s.smsProvider || 'twilio'} (live delivery active)`
        : `Provider: ${s.smsProvider || 'demo'} (logs SMS payload in Reminders Audit)`;
    } catch (err) {
      UI.showToast(err.message || 'Failed to load settings.', 'error');
    }
  }

  function bindEvents() {
    const saveBtn = document.getElementById('settings-save-btn');
    const testBtn = document.getElementById('send-test-alert-btn');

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

    testBtn.addEventListener('click', async () => {
      testBtn.disabled = true;
      testBtn.textContent = 'Sending Test Alert...';
      const resultEl = document.getElementById('test-alert-result');
      try {
        const record = await API.sendTestNotification();
        await UI.refreshNotificationsBell();
        const sms = record.channels?.sms;
        const smsHtml = sms?.payload ? `<div class="sms-payload-bubble"><strong>SMS → ${UI.escapeHtml(sms.to)}</strong><br/>${UI.escapeHtml(sms.payload)}</div>` : '';
        resultEl.hidden = false;
        resultEl.innerHTML = `<div class="smart-box"><div class="smart-box-header"><strong>Test Alert Dispatched</strong>${UI.renderPriorityBadge(record.priority)}</div><div class="badge-row">${UI.renderChannelChips(record.channels)}</div>${smsHtml}</div>`;
        UI.showToast('Test High-Priority alert dispatched! Check bell & audit log.', 'success');
      } catch (err) {
        UI.showToast(err.message || 'Test alert failed.', 'error');
      } finally {
        testBtn.disabled = false;
        testBtn.textContent = 'Send Test High-Priority Alert';
      }
    });
  }

  document.addEventListener('DOMContentLoaded', () => { UI.initShell('settings'); bindEvents(); loadProfileAndHealth(); });
})(window);
