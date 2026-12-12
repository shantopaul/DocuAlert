/**
 * Smart Reminders & Audit Log Page Script
 * Displays scheduled alerts with Pause/Resume/Remove and the High-Priority SMS Delivery Log.
 */
(function initRemindersPage(global) {
  'use strict';

  const API = global.DocuAlertAPI;
  const UI = global.DocuAlertUI;
  const state = { reminders: [], notifications: [], auditFilter: 'All' };

  function renderReminders() {
    const active = state.reminders.filter((r) => r.enabled !== false);
    const set = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = String(val); };
    set('rem-stat-active', active.length);
    set('rem-stat-high', active.filter((r) => r.priority === 'High').length);
    set('rem-stat-paused', state.reminders.length - active.length);
    set('rem-stat-logs', state.notifications.length);
    set('reminders-count-badge', `${active.length} Active`);

    const tbody = document.getElementById('reminders-tbody');
    const mobileList = document.getElementById('reminders-mobile-list');
    if (state.reminders.length === 0) {
      tbody.innerHTML = '<tr><td colspan="5"><div class="empty-state"><h3>No active reminders yet</h3><p>Upload a document with Reminder Needed = Yes (or edit a document in Secure Gallery) to schedule smart expiry alerts.</p></div></td></tr>';
      if (mobileList) mobileList.innerHTML = '<div class="empty-state"><h3>No active reminders yet</h3><p>Upload a document with Reminder Needed = Yes to schedule alerts.</p></div>';
      return;
    }

    const rows = [], cards = [];
    for (const rem of state.reminders) {
      const paused = rem.enabled === false;
      const pausedBadge = paused ? '<span class="badge badge-neutral">Paused</span>' : '';
      const countdown = UI.formatCountdown(rem.daysRemaining, rem.status);
      const chips = ['<span class="channel-chip">In-App</span>', '<span class="channel-chip">Desktop</span>'];
      if (rem.priority !== 'Low') chips.push('<span class="channel-chip channel-chip--sent">Email</span>');
      if (rem.priority === 'High') chips.push('<span class="channel-chip channel-chip--sms">SMS</span>');
      const chipsHtml = chips.join('');

      rows.push(`<tr>
        <td><div class="doc-cell-title"><span>${UI.escapeHtml(rem.documentName)}</span>${pausedBadge}</div><div class="doc-cell-sub">${UI.escapeHtml(rem.documentType)} • ${UI.escapeHtml(rem.category)}</div></td>
        <td><div class="badge-row">${UI.renderPriorityBadge(rem.priority)}${chipsHtml}</div></td>
        <td><div class="mono">${UI.escapeHtml(rem.expiryDate)}</div><div class="doc-cell-sub mono">${UI.escapeHtml(countdown)}</div></td>
        <td>${UI.renderStatusBadge(rem.status)}</td>
        <td><div class="table-actions"><button type="button" class="btn btn-secondary btn-sm" data-toggle-rem="${UI.escapeHtml(rem.id)}" data-enabled="${paused ? 'true' : 'false'}">${paused ? 'Resume' : 'Pause'}</button><button type="button" class="btn btn-ghost btn-sm" data-delete-rem="${UI.escapeHtml(rem.id)}">Remove</button></div></td>
      </tr>`);

      cards.push(`<article class="radar-mobile-card">
        <div class="radar-mobile-card-top"><div style="min-width:0"><div class="radar-mobile-card-title">${UI.escapeHtml(rem.documentName)}</div><div class="radar-mobile-card-sub">${UI.escapeHtml(rem.documentType)} • ${UI.escapeHtml(rem.category)}</div></div><div class="badge-row">${pausedBadge}${UI.renderStatusBadge(rem.status)}</div></div>
        <div class="badge-row">${UI.renderPriorityBadge(rem.priority)}<span class="badge badge-neutral mono">${UI.escapeHtml(rem.expiryDate)}</span><span class="badge badge-neutral mono">${UI.escapeHtml(countdown)}</span></div>
        <div class="badge-row">${chipsHtml}</div>
        <div class="radar-mobile-card-actions"><button type="button" class="btn btn-secondary btn-sm" data-toggle-rem="${UI.escapeHtml(rem.id)}" data-enabled="${paused ? 'true' : 'false'}">${paused ? 'Resume Alerts' : 'Pause Alerts'}</button><button type="button" class="btn btn-ghost btn-sm" data-delete-rem="${UI.escapeHtml(rem.id)}">Remove</button></div>
      </article>`);
    }
    tbody.innerHTML = rows.join('');
    if (mobileList) mobileList.innerHTML = cards.join('');
  }

  function renderAuditLog() {
    const listEl = document.getElementById('audit-log-list');
    const items = state.auditFilter === 'High' ? state.notifications.filter((n) => n.priority === 'High') : state.notifications;
    if (items.length === 0) {
      listEl.innerHTML = '<div class="empty-state" style="padding:24px"><p>No notifications recorded yet. Click "Run Reminder Check Now" or send a Test Alert from Settings.</p></div>';
      return;
    }
    listEl.innerHTML = items.map((n) => {
      const sms = n.channels?.sms;
      const smsHtml = sms && ['sent', 'demo_logged'].includes(sms.status) && sms.payload
        ? `<div class="sms-payload-bubble"><strong>SMS → ${UI.escapeHtml(sms.to || '(mobile not set)')}</strong><br/>${UI.escapeHtml(sms.payload)}</div>` : '';
      return `<div class="watchlist-item ${n.priority === 'High' ? 'watchlist-item--high' : ''}">
        <div class="watchlist-top"><div><div class="watchlist-name">${UI.escapeHtml(n.title)}</div><div class="doc-cell-sub">${UI.escapeHtml(n.message)}</div></div>
        <div class="badge-row">${UI.renderPriorityBadge(n.priority)}<span class="form-hint">${UI.escapeHtml(UI.formatRelativeTime(n.createdAt))}</span></div></div>
        <div class="badge-row">${UI.renderChannelChips(n.channels)}</div>${smsHtml}</div>`;
    }).join('');
  }

  async function loadAll() {
    try {
      const [reminders, notifData] = await Promise.all([API.listReminders(), API.listNotifications()]);
      state.reminders = reminders || [];
      state.notifications = notifData?.notifications || [];
      renderReminders();
      renderAuditLog();
    } catch (err) {
      UI.showToast(err.message || 'Failed to load reminders.', 'error');
    }
  }

  function bindEvents() {
    const onAction = async (e) => {
      const t = e.target.closest('[data-toggle-rem]');
      if (t) {
        const enabled = t.getAttribute('data-enabled') === 'true';
        try { await API.updateReminder(t.getAttribute('data-toggle-rem'), { enabled }); UI.showToast(enabled ? 'Reminder resumed.' : 'Reminder paused.', 'info'); await loadAll(); }
        catch (err) { UI.showToast(err.message, 'error'); }
        return;
      }
      const d = e.target.closest('[data-delete-rem]');
      if (d) {
        try { await API.deleteReminder(d.getAttribute('data-delete-rem')); UI.showToast('Reminder removed.', 'success'); await loadAll(); }
        catch (err) { UI.showToast(err.message, 'error'); }
      }
    };
    document.getElementById('reminders-tbody').addEventListener('click', onAction);
    document.getElementById('reminders-mobile-list')?.addEventListener('click', onAction);

    document.getElementById('reminders-run-check-btn').addEventListener('click', async () => {
      const btn = document.getElementById('reminders-run-check-btn');
      btn.disabled = true;
      try {
        const res = await API.runReminderCheck();
        await Promise.all([loadAll(), UI.refreshNotificationsBell()]);
        UI.showToast(res.alertsTriggered ? `Triggered ${res.alertsTriggered} new expiry alert(s)!` : `Checked ${res.totalActiveReminders} active reminder(s). No new milestones due.`, res.alertsTriggered ? 'success' : 'info');
      } catch (err) { UI.showToast(err.message, 'error'); }
      finally { btn.disabled = false; }
    });

    document.querySelectorAll('[data-audit-filter]').forEach((btn) => btn.addEventListener('click', () => {
      state.auditFilter = btn.getAttribute('data-audit-filter');
      document.querySelectorAll('[data-audit-filter]').forEach((b) => {
        const active = b.getAttribute('data-audit-filter') === state.auditFilter;
        b.classList.toggle('btn-primary', active);
        b.classList.toggle('btn-secondary', !active);
      });
      renderAuditLog();
    }));

    document.getElementById('audit-mark-all-btn').addEventListener('click', async () => {
      try { await API.markAllNotificationsRead(); await Promise.all([loadAll(), UI.refreshNotificationsBell()]); UI.showToast('All notifications marked read.', 'success'); }
      catch (err) { UI.showToast(err.message, 'error'); }
    });
  }

  document.addEventListener('DOMContentLoaded', () => { UI.initShell('reminders'); bindEvents(); loadAll(); });
})(window);
