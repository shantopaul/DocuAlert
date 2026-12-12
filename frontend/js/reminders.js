/**
 * Smart Reminders & Audit Log Page Script
 * Displays scheduled alerts with Pause/Resume/Remove, Smart Add Reminder suggestions,
 * High-Priority SMS Delivery Log, and pagination.
 */
(function initRemindersPage(global) {
  'use strict';

  const API = global.DocuAlertAPI;
  const UI = global.DocuAlertUI;
  const state = { documents: [], reminders: [], notifications: [], auditFilter: 'All', remindersPage: 1, remindersPageSize: 6, auditPage: 1, auditPageSize: 5 };

  function buildChannelChips(priority) {
    const chips = ['<span class="channel-chip">In-App</span>', '<span class="channel-chip">Desktop</span>'];
    if (priority !== 'Low') chips.push('<span class="channel-chip channel-chip--sent">Email</span>');
    if (priority === 'High') chips.push('<span class="channel-chip channel-chip--sms">SMS</span>');
    return chips.join('');
  }

  function renderHeroAndSelect() {
    const active = state.reminders.filter((r) => r.enabled !== false);
    const set = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = String(val); };
    set('rem-stat-active', active.length);
    set('rem-stat-high', active.filter((r) => r.priority === 'High').length);
    set('rem-stat-paused', state.reminders.length - active.length);
    set('rem-stat-logs', state.notifications.length);
    set('reminders-count-badge', `${active.length} Active`);

    const sel = document.getElementById('rem-doc-select');
    const prev = sel.value;
    const eligible = state.documents.filter((d) => Boolean(d.expiryDate));
    sel.innerHTML = ['<option value="">Choose a document with an expiry date...</option>',
      ...eligible.map((d) => `<option value="${UI.escapeHtml(d.id)}">${UI.escapeHtml(d.name)} (${UI.escapeHtml(d.documentType)} • Exp: ${UI.escapeHtml(d.expiryDate)})</option>`),
    ].join('');
    if (prev && eligible.some((d) => d.id === prev)) sel.value = prev;
  }

  function renderRemindersTable() {
    const tbody = document.getElementById('reminders-tbody');
    const mobileList = document.getElementById('reminders-mobile-list');
    const paginationEl = document.getElementById('reminders-pagination-bar');

    if (state.reminders.length === 0) {
      if (paginationEl) { paginationEl.hidden = true; paginationEl.innerHTML = ''; }
      tbody.innerHTML = '<tr><td colspan="5"><div class="empty-state"><h3>No active reminders yet</h3><p>Select a document on the right or upload a document with Reminder Needed = Yes.</p></div></td></tr>';
      if (mobileList) mobileList.innerHTML = '<div class="empty-state"><h3>No active reminders yet</h3><p>Select a document below or upload a document with alerts enabled.</p></div>';
      return;
    }

    const meta = UI.paginate(state.reminders, state.remindersPage, state.remindersPageSize);
    state.remindersPage = meta.page;

    const rows = [];
    const cards = [];
    for (const rem of meta.slice) {
      const paused = rem.enabled === false;
      const pausedBadge = paused ? '<span class="badge badge-neutral">Paused</span>' : '';
      const countdown = UI.formatCountdown(rem.daysRemaining, rem.status);
      const chips = buildChannelChips(rem.priority);

      rows.push(`<tr>
        <td><div class="doc-cell-title"><span>${UI.escapeHtml(rem.documentName)}</span>${pausedBadge}</div><div class="doc-cell-sub">${UI.escapeHtml(rem.documentType)} • ${UI.escapeHtml(rem.category)}</div></td>
        <td><div class="badge-row">${UI.renderPriorityBadge(rem.priority)}${chips}</div></td>
        <td><div class="mono">${UI.escapeHtml(rem.expiryDate)}</div><div class="doc-cell-sub mono">${UI.escapeHtml(countdown)}</div></td>
        <td>${UI.renderStatusBadge(rem.status)}</td>
        <td><div class="table-actions"><button type="button" class="btn btn-secondary btn-sm" data-toggle-rem="${UI.escapeHtml(rem.id)}" data-enabled="${paused ? 'true' : 'false'}">${paused ? 'Resume' : 'Pause'}</button><button type="button" class="btn btn-ghost btn-sm" data-delete-rem="${UI.escapeHtml(rem.id)}">Remove</button></div></td>
      </tr>`);

      cards.push(`<article class="radar-mobile-card">
        <div class="radar-mobile-card-top"><div style="min-width:0"><div class="radar-mobile-card-title">${UI.escapeHtml(rem.documentName)}</div><div class="radar-mobile-card-sub">${UI.escapeHtml(rem.documentType)} • ${UI.escapeHtml(rem.category)}</div></div><div class="badge-row">${pausedBadge}${UI.renderStatusBadge(rem.status)}</div></div>
        <div class="badge-row">${UI.renderPriorityBadge(rem.priority)}<span class="badge badge-neutral mono">${UI.escapeHtml(rem.expiryDate)}</span><span class="badge badge-neutral mono">${UI.escapeHtml(countdown)}</span></div>
        <div class="badge-row">${chips}</div>
        <div class="radar-mobile-card-actions"><button type="button" class="btn btn-secondary btn-sm" data-toggle-rem="${UI.escapeHtml(rem.id)}" data-enabled="${paused ? 'true' : 'false'}">${paused ? 'Resume Alerts' : 'Pause Alerts'}</button><button type="button" class="btn btn-ghost btn-sm" data-delete-rem="${UI.escapeHtml(rem.id)}">Remove</button></div>
      </article>`);
    }
    tbody.innerHTML = rows.join('');
    if (mobileList) mobileList.innerHTML = cards.join('');

    UI.renderPagination(paginationEl, meta, {
      alwaysShow: true, itemLabel: 'reminders', pageSizeOptions: [6, 12, 24],
      onPageChange: (p) => { state.remindersPage = p; renderRemindersTable(); },
      onPageSizeChange: (sz) => { state.remindersPageSize = sz; state.remindersPage = 1; renderRemindersTable(); },
    });
  }

  function renderAuditLog() {
    const listEl = document.getElementById('audit-log-list');
    const paginationEl = document.getElementById('audit-pagination-bar');
    const items = state.auditFilter === 'High' ? state.notifications.filter((n) => n.priority === 'High') : state.notifications;

    if (items.length === 0) {
      if (paginationEl) { paginationEl.hidden = true; paginationEl.innerHTML = ''; }
      listEl.innerHTML = '<div class="empty-state" style="padding:24px"><p>No notifications recorded yet. Click "Run Reminder Check Now" or send a Test Alert from Settings.</p></div>';
      return;
    }

    const meta = UI.paginate(items, state.auditPage, state.auditPageSize);
    state.auditPage = meta.page;
    listEl.innerHTML = meta.slice.map((n) => {
      const sms = n.channels?.sms;
      const smsHtml = sms && ['sent', 'demo_logged'].includes(sms.status) && sms.payload
        ? `<div class="sms-payload-bubble"><strong>SMS → ${UI.escapeHtml(sms.to || '(mobile not set)')}</strong><br/>${UI.escapeHtml(sms.payload)}</div>`
        : '';
      return `<div class="watchlist-item ${n.priority === 'High' ? 'watchlist-item--high' : ''}">
        <div class="watchlist-top"><div><div class="watchlist-name">${UI.escapeHtml(n.title)}</div><div class="doc-cell-sub">${UI.escapeHtml(n.message)}</div></div>
        <div class="badge-row">${UI.renderPriorityBadge(n.priority)}<span class="form-hint">${UI.escapeHtml(UI.formatRelativeTime(n.createdAt))}</span></div></div>
        <div class="badge-row">${UI.renderChannelChips(n.channels)}</div>${smsHtml}</div>`;
    }).join('');

    UI.renderPagination(paginationEl, meta, {
      alwaysShow: true, itemLabel: 'alerts', pageSizeOptions: [5, 10, 20],
      onPageChange: (p) => { state.auditPage = p; renderAuditLog(); },
      onPageSizeChange: (sz) => { state.auditPageSize = sz; state.auditPage = 1; renderAuditLog(); },
    });
  }

  async function loadAll() {
    try {
      const [docs, reminders, notifData] = await Promise.all([API.listDocuments(), API.listReminders(), API.listNotifications()]);
      state.documents = docs || [];
      state.reminders = reminders || [];
      state.notifications = notifData?.notifications || [];
      renderHeroAndSelect();
      renderRemindersTable();
      renderAuditLog();
    } catch (err) {
      UI.showToast(err.message || 'Failed to load reminders.', 'error');
    }
  }

  function bindEvents() {
    document.getElementById('rem-doc-select').addEventListener('change', async () => {
      const docId = document.getElementById('rem-doc-select').value;
      const smartBox = document.getElementById('rem-smart-box');
      if (!docId) return (smartBox.hidden = true);
      const doc = state.documents.find((d) => d.id === docId);
      if (!doc) return;
      try {
        const s = await API.suggestReminder({ documentType: doc.documentType, category: doc.category });
        smartBox.hidden = false;
        document.getElementById('rem-priority-select').value = s.priority;
        document.getElementById('rem-smart-badge').innerHTML = UI.renderPriorityBadge(s.priority);
        document.getElementById('rem-smart-reason').textContent = s.reason;
        document.getElementById('rem-smart-milestones').innerHTML = (s.scheduleDays || []).map((d) => `<span class="milestone-pill">${d === 0 ? 'Expiry Day' : `${Number(d)}d before`}</span>`).join('');
        document.getElementById('rem-smart-channels').innerHTML = buildChannelChips(s.priority);
      } catch (err) { UI.showToast(err.message, 'error'); }
    });

    document.getElementById('add-reminder-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const documentId = document.getElementById('rem-doc-select').value;
      if (!documentId) return UI.showToast('Please select a document first.', 'warning');
      const btn = document.getElementById('rem-submit-btn');
      btn.disabled = true;
      try {
        await API.createReminder({ documentId, priority: document.getElementById('rem-priority-select').value, enabled: true });
        UI.showToast('Smart reminder saved!', 'success');
        await loadAll();
      } catch (err) { UI.showToast(err.message || 'Failed to save reminder.', 'error'); }
      finally { btn.disabled = false; }
    });

    const onActionClick = async (e) => {
      const toggleBtn = e.target.closest('[data-toggle-rem]');
      if (toggleBtn) {
        const enabled = toggleBtn.getAttribute('data-enabled') === 'true';
        try { await API.updateReminder(toggleBtn.getAttribute('data-toggle-rem'), { enabled }); UI.showToast(enabled ? 'Reminder resumed.' : 'Reminder paused.', 'info'); await loadAll(); }
        catch (err) { UI.showToast(err.message, 'error'); }
        return;
      }
      const delBtn = e.target.closest('[data-delete-rem]');
      if (delBtn) {
        try { await API.deleteReminder(delBtn.getAttribute('data-delete-rem')); UI.showToast('Reminder removed.', 'success'); await loadAll(); }
        catch (err) { UI.showToast(err.message, 'error'); }
      }
    };
    document.getElementById('reminders-tbody').addEventListener('click', onActionClick);
    document.getElementById('reminders-mobile-list')?.addEventListener('click', onActionClick);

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
      state.auditPage = 1;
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
