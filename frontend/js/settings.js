/**
 * DocuAlert Settings & Security Profile Controller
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

  function updateHeroSecuritySnapshot(user, health, services) {
    const aesHero = document.getElementById('hero-status-aes');
    const r2Hero = document.getElementById('hero-status-r2');
    const pinHero = document.getElementById('hero-status-pin');
    const dbHero = document.getElementById('hero-status-db');

    if (aesHero) aesHero.textContent = services.encryptionKeyConfigured ? 'AES-256' : 'Missing';
    if (r2Hero) r2Hero.textContent = services.r2Configured ? 'Connected' : 'Pending';
    if (pinHero) pinHero.textContent = user.vaultLockEnabled ? 'Enabled' : 'Optional';
    if (dbHero) dbHero.textContent = services.d1Configured ? 'D1 SQL' : 'Local';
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
      document.getElementById('vault-lock-enabled').checked = Boolean(user.vaultLockEnabled);
      document.getElementById('vault-new-pin').value = '';

      document.getElementById('pin-status-hint').textContent = user.hasPinConfigured
        ? user.vaultLockEnabled
          ? 'Vault PIN is active — decryption requires PIN verification.'
          : 'Vault PIN is configured (currently disabled).'
        : 'No Vault PIN configured yet.';

      const services = (health && health.services) || {};
      updateHeroSecuritySnapshot(user, health, services);
      setStatusBadge(
        'status-aes-badge',
        services.encryptionKeyConfigured,
        'Active',
        'Set Key in .env'
      );
      setStatusBadge(
        'status-r2-badge',
        services.r2Configured,
        'Configured',
        'Set R2 in .env'
      );
      setStatusBadge(
        'status-email-badge',
        services.emailConfigured,
        'Ready',
        'Optional (.env)'
      );
      setStatusBadge(
        'status-sms-badge',
        services.smsConfigured,
        'Live Gateway',
        'Demo Audit Mode'
      );

      document.getElementById('status-sms-provider-text').textContent =
        services.smsConfigured
          ? `Provider: ${services.smsProvider || 'twilio'} (live delivery active)`
          : `Provider: ${services.smsProvider || 'demo'} (logs SMS payload in Reminders Audit)`;
    } catch (err) {
      UI.showToast(err.message || 'Failed to load settings.', 'error');
    }
  }

  function bindEvents() {
    const form = document.getElementById('settings-form');
    const saveBtn = document.getElementById('settings-save-btn');
    const lockBtn = document.getElementById('lock-vault-session-btn');
    const testBtn = document.getElementById('send-test-alert-btn');

    form.addEventListener('submit', async (e) => {
      e.preventDefault();

      const payload = {
        name: document.getElementById('user-name').value.trim(),
        email: document.getElementById('user-email').value.trim(),
        mobile: document.getElementById('user-mobile').value.trim(),
        vaultLockEnabled: document.getElementById('vault-lock-enabled').checked,
        notifications: {
          inApp: document.getElementById('pref-inapp').checked,
          desktop: document.getElementById('pref-desktop').checked,
          email: document.getElementById('pref-email').checked,
          sms: document.getElementById('pref-sms').checked,
        },
      };

      const newPin = document.getElementById('vault-new-pin').value.trim();
      if (newPin) {
        payload.vaultPin = newPin;
      }

      saveBtn.disabled = true;
      saveBtn.textContent = 'Saving...';

      try {
        await API.updateUser(payload);
        UI.showToast('Settings saved cleanly.', 'success');
        await loadProfileAndHealth();
      } catch (err) {
        UI.showToast(err.message || 'Could not save settings.', 'error');
      } finally {
        saveBtn.disabled = false;
        saveBtn.textContent = 'Save Settings';
      }
    });

    lockBtn.addEventListener('click', async () => {
      try {
        await API.lockVault();
        UI.showToast('Active vault session locked.', 'info');
      } catch (err) {
        UI.showToast(err.message, 'error');
      }
    });

    testBtn.addEventListener('click', async () => {
      testBtn.disabled = true;
      testBtn.textContent = 'Sending Test Alert...';
      const resultEl = document.getElementById('test-alert-result');

      try {
        const record = await API.sendTestNotification();
        await UI.refreshNotificationsBell();

        const sms = record.channels && record.channels.sms;
        resultEl.hidden = false;
        resultEl.innerHTML = `
          <div class="smart-box">
            <div class="smart-box-header">
              <strong>Test Alert Dispatched</strong>
              ${UI.renderPriorityBadge(record.priority)}
            </div>
            <div class="badge-row">${UI.renderChannelChips(record.channels)}</div>
            ${
              sms && sms.payload
                ? `<div class="sms-payload-bubble"><strong>SMS → ${UI.escapeHtml(sms.to)}</strong><br />${UI.escapeHtml(sms.payload)}</div>`
                : ''
            }
          </div>
        `;
        UI.showToast('Test High-Priority alert dispatched! Check bell & audit log.', 'success');
      } catch (err) {
        UI.showToast(err.message || 'Test alert failed.', 'error');
      } finally {
        testBtn.disabled = false;
        testBtn.textContent = 'Send Test High-Priority Alert';
      }
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    UI.initShell('settings');
    bindEvents();
    loadProfileAndHealth();
  });
})(window);
