/**
 * Smart Reminders & Audit Log Page Script
 * Displays scheduled alerts with Pause/Resume/Remove, Smart Add Reminder suggestions,
 * High-Priority SMS Delivery Log, and pagination for both lists.
 */
(function initRemindersPage(global) {
  'use strict';

  const API = global.DocuAlertAPI;
  const UI = global.DocuAlertUI;

  const state = {
    documents: [],
    reminders: [],
    notifications: [],
    auditFilter: 'All',
    remindersPage: 1,
    remindersPageSize: 6,
    auditPage: 1,
    auditPageSize: 5,
  };

  function renderDocumentOptions() {
    const select = document.getElementById('rem-doc-select');
    const currentVal = select.value;
    const eligible = state.documents.filter((d) => Boolean(d.expiryDate));

    const options = ['<option value="">Choose a document with an expiry date...</option>'];
    for (const d of eligible) {
      options.push(
        `<option value="${UI.escapeHtml(d.id)}">${UI.escapeHtml(d.name)} (${UI.escapeHtml(d.documentType)} • Exp: ${UI.escapeHtml(d.expiryDate)})</option>`
      );
    }

    select.innerHTML = options.join('');
    if (currentVal && eligible.some((d) => d.id === currentVal)) select.value = currentVal;
  }

  function updateRemindersHeroStats() {
    let activeCount = 0;
    let pausedCount = 0;
    let highCount = 0;

    for (const r of state.reminders) {
      if (r.enabled === false) pausedCount += 1;
      else {
        activeCount += 1;
        if (r.priority === 'High') highCount += 1;
      }
    }

    const set = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = String(val);
    };
    set('rem-stat-active', activeCount);
    set('rem-stat-high', highCount);
    set('rem-stat-paused', pausedCount);
    set('rem-stat-logs', state.notifications.length);
  }

  function buildPriorityChannelChips(priority) {
    const chips = [
      '<span class="channel-chip">In-App</span>',
      '<span class="channel-chip">Desktop</span>',
    ];
    if (priority !== 'Low') chips.push('<span class="channel-chip channel-chip--sent">Email</span>');
    if (priority === 'High') chips.push('<span class="channel-chip channel-chip--sms">SMS</span>');
    return chips.join('');
  }

  function renderRemindersTable() {
    const tbody = document.getElementById('reminders-tbody');
    const mobileList = document.getElementById('reminders-mobile-list');
    const paginationEl = document.getElementById('reminders-pagination-bar');
    const activeCount = state.reminders.filter((r) => r.enabled !== false).length;
    document.getElementById('reminders-count-badge').textContent = `${activeCount} Active`;

    if (state.reminders.length === 0) {
      if (paginationEl) {
        paginationEl.hidden = true;
        paginationEl.innerHTML = '';
      }
      tbody.innerHTML = `
        <tr><td colspan="5"><div class="empty-state"><h3>No active reminders yet</h3>
        <p>Select a document on the right or upload a new document with Reminder Needed = Yes to schedule smart expiry alerts.</p></div></td></tr>
      `;
      if (mobileList) {
        mobileList.innerHTML = `<div class="empty-state"><h3>No active reminders yet</h3><p>Select a document below or upload a document with alerts enabled.</p></div>`;
      }
      return;
    }

    const meta = UI.paginate(state.reminders, state.remindersPage, state.remindersPageSize);
    state.remindersPage = meta.page;

    const rowsHtml = [];
    const mobileHtml = [];

    for (const rem of meta.slice) {
      const countdown = UI.formatCountdown(rem.daysRemaining, rem.status);
      const isPaused = rem.enabled === false;
      const pausedBadge = isPaused ? '<span class="badge badge-neutral">Paused</span>' : '';
      const channelsHtml = buildPriorityChannelChips(rem.priority);

      rowsHtml.push(`
        <tr>
          <td>
            <div class="doc-cell-title"><span>${UI.escapeHtml(rem.documentName)}</span>${pausedBadge}</div>
            <div class="doc-cell-sub">${UI.escapeHtml(rem.documentType)} • ${UI.escapeHtml(rem.category)}</div>
          </td>
          <td><div class="badge-row">${UI.renderPriorityBadge(rem.priority)}${channelsHtml}</div></td>
          <td><div class="mono">${UI.escapeHtml(rem.expiryDate)}</div><div class="doc-cell-sub mono">${UI.escapeHtml(countdown)}</div></td>
          <td>${UI.renderStatusBadge(rem.status)}</td>
          <td>
            <div class="table-actions">
              <button type="button" class="btn btn-secondary btn-sm" data-toggle-rem="${UI.escapeHtml(rem.id)}" data-enabled="${isPaused ? 'true' : 'false'}">${isPaused ? 'Resume' : 'Pause'}</button>
              <button type="button" class="btn btn-ghost btn-sm" data-delete-rem="${UI.escapeHtml(rem.id)}">Remove</button>
            </div>
          </td>
        </tr>
      `);

      mobileHtml.push(`
        <article class="radar-mobile-card">
          <div class="radar-mobile-card-top">
            <div style="min-width: 0;">
              <div class="radar-mobile-card-title">${UI.escapeHtml(rem.documentName)}</div>
              <div class="radar-mobile-card-sub">${UI.escapeHtml(rem.documentType)} • ${UI.escapeHtml(rem.category)}</div>
            </div>
            <div class="badge-row">${pausedBadge}${UI.renderStatusBadge(rem.status)}</div>
          </div>
          <div class="badge-row">
            ${UI.renderPriorityBadge(rem.priority)}
            <span class="badge badge-neutral mono">${UI.escapeHtml(rem.expiryDate)}</span>
            <span class="badge badge-neutral mono">${UI.escapeHtml(countdown)}</span>
          </div>
          <div class="badge-row">${channelsHtml}</div>
          <div class="radar-mobile-card-actions">
            <button type="button" class="btn btn-secondary btn-sm" data-toggle-rem="${UI.escapeHtml(rem.id)}" data-enabled="${isPaused ? 'true' : 'false'}">${isPaused ? 'Resume Alerts' : 'Pause Alerts'}</button>
            <button type="button" class="btn btn-ghost btn-sm" data-delete-rem="${UI.escapeHtml(rem.id)}">Remove</button>
          </div>
        </article>
      `);
    }

    tbody.innerHTML = rowsHtml.join('');
    if (mobileList) mobileList.innerHTML = mobileHtml.join('');

    UI.renderPagination(paginationEl, meta, {
      alwaysShow: true,
      itemLabel: 'reminders',
      pageSizeOptions: [6, 12, 24],
      onPageChange: (nextPage) => {
        state.remindersPage = nextPage;
        renderRemindersTable();
      },
      onPageSizeChange: (nextSize) => {
        state.remindersPageSize = nextSize;
        state.remindersPage = 1;
        renderRemindersTable();
      },
    });
  }

  function renderAuditLog() {
    const listEl = document.getElementById('audit-log-list');
    const paginationEl = document.getElementById('audit-pagination-bar');
    const items =
      state.auditFilter === 'High'
        ? state.notifications.filter((n) => n.priority === 'High')
        : state.notifications;

    if (items.length === 0) {
      if (paginationEl) {
        paginationEl.hidden = true;
        paginationEl.innerHTML = '';
      }
      listEl.innerHTML = `
        <div class="empty-state" style="padding: 24px;">
          <p>No notifications recorded yet. Click "Run Reminder Check Now" or send a Test Alert from Settings to verify Email &amp; High-Priority SMS logging.</p>
        </div>
      `;
      return;
    }

    const meta = UI.paginate(items, state.auditPage, state.auditPageSize);
    state.auditPage = meta.page;

    listEl.innerHTML = meta.slice
      .map((n) => {
        const sms = n.channels && n.channels.sms;
        const showSmsPayload = sms && (sms.status === 'sent' || sms.status === 'demo_logged') && sms.payload;
        const smsHtml = showSmsPayload
          ? `<div class="sms-payload-bubble"><strong>SMS → ${UI.escapeHtml(sms.to || '(mobile not set)')}</strong><br />${UI.escapeHtml(sms.payload)}</div>`
          : '';

        return `
          <div class="watchlist-item ${n.priority === 'High' ? 'watchlist-item--high' : ''}">
            <div class="watchlist-top">
              <div>
                <div class="watchlist-name">${UI.escapeHtml(n.title)}</div>
                <div class="doc-cell-sub">${UI.escapeHtml(n.message)}</div>
              </div>
              <div class="badge-row">
                ${UI.renderPriorityBadge(n.priority)}
                <span class="form-hint">${UI.escapeHtml(UI.formatRelativeTime(n.createdAt))}</span>
              </div>
            </div>
            <div class="badge-row">${UI.renderChannelChips(n.channels)}</div>
            ${smsHtml}
          </div>
        `;
      })
      .join('');

    UI.renderPagination(paginationEl, meta, {
      alwaysShow: true,
      itemLabel: 'alerts',
      pageSizeOptions: [5, 10, 20],
      onPageChange: (nextPage) => {
        state.auditPage = nextPage;
        renderAuditLog();
        listEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      },
      onPageSizeChange: (nextSize) => {
        state.auditPageSize = nextSize;
        state.auditPage = 1;
        renderAuditLog();
      },
    });
  }

  async function updateSmartSuggestionForSelectedDoc() {
    const docId = document.getElementById('rem-doc-select').value;
    const smartBox = document.getElementById('rem-smart-box');
    const prioritySelect = document.getElementById('rem-priority-select');

    if (!docId) {
      smartBox.hidden = true;
      return;
    }
    const doc = state.documents.find((d) => d.id === docId);
    if (!doc) return;

    try {
      const suggestion = await API.suggestReminder({ documentType: doc.documentType, category: doc.category });
      smartBox.hidden = false;
      prioritySelect.value = suggestion.priority;
      document.getElementById('rem-smart-badge').innerHTML = UI.renderPriorityBadge(suggestion.priority);
      document.getElementById('rem-smart-reason').textContent = suggestion.reason;

      const milestonesEl = document.getElementById('rem-smart-milestones');
      if (milestonesEl) {
        milestonesEl.innerHTML = (suggestion.scheduleDays || [])
          .map((d) => `<span class="milestone-pill">${d === 0 ? 'Expiry Day' : `${Number(d)}d before`}</span>`)
          .join('');
      }

      const chips = [
        '<span class="channel-chip channel-chip--sent">In-App</span>',
        '<span class="channel-chip channel-chip--sent">Desktop</span>',
      ];
      if (suggestion.channels.email) chips.push('<span class="channel-chip channel-chip--sent">Email</span>');
      if (suggestion.channels.sms) chips.push('<span class="channel-chip channel-chip--sms">Mobile SMS</span>');
      document.getElementById('rem-smart-channels').innerHTML = chips.join('');
    } catch (err) {
      UI.showToast(err.message, 'error');
    }
  }

  async function loadAll() {
    try {
      const [docs, reminders, notifData] = await Promise.all([
        API.listDocuments(),
        API.listReminders(),
        API.listNotifications(),
      ]);
      state.documents = docs || [];
      state.reminders = reminders || [];
      state.notifications = (notifData && notifData.notifications) || [];

      updateRemindersHeroStats();
      renderDocumentOptions();
      renderRemindersTable();
      renderAuditLog();
    } catch (err) {
      UI.showToast(err.message || 'Failed to load reminders.', 'error');
    }
  }

  function bindEvents() {
    document.getElementById('rem-doc-select').addEventListener('change', updateSmartSuggestionForSelectedDoc);

    document.getElementById('add-reminder-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const documentId = document.getElementById('rem-doc-select').value;
      const priority = document.getElementById('rem-priority-select').value;
      const btn = document.getElementById('rem-submit-btn');

      if (!documentId) {
        UI.showToast('Please select a document first.', 'warning');
        return;
      }

      btn.disabled = true;
      try {
        await API.createReminder({ documentId, priority, enabled: true });
        UI.showToast('Smart reminder saved!', 'success');
        await loadAll();
      } catch (err) {
        UI.showToast(err.message || 'Failed to save reminder.', 'error');
      } finally {
        btn.disabled = false;
      }
    });

    async function handleReminderActionClick(e) {
      const toggleBtn = e.target.closest('[data-toggle-rem]');
      if (toggleBtn) {
        const id = toggleBtn.getAttribute('data-toggle-rem');
        const enabled = toggleBtn.getAttribute('data-enabled') === 'true';
        try {
          await API.updateReminder(id, { enabled });
          UI.showToast(enabled ? 'Reminder resumed.' : 'Reminder paused.', 'info');
          await loadAll();
        } catch (err) {
          UI.showToast(err.message, 'error');
        }
        return;
      }

      const delBtn = e.target.closest('[data-delete-rem]');
      if (delBtn) {
        try {
          await API.deleteReminder(delBtn.getAttribute('data-delete-rem'));
          UI.showToast('Reminder removed.', 'success');
          await loadAll();
        } catch (err) {
          UI.showToast(err.message, 'error');
        }
      }
    }

    document.getElementById('reminders-tbody').addEventListener('click', handleReminderActionClick);
    const mobileList = document.getElementById('reminders-mobile-list');
    if (mobileList) mobileList.addEventListener('click', handleReminderActionClick);

    document.getElementById('reminders-run-check-btn').addEventListener('click', async () => {
      const btn = document.getElementById('reminders-run-check-btn');
      btn.disabled = true;
      try {
        const res = await API.runReminderCheck();
        await Promise.all([loadAll(), UI.refreshNotificationsBell()]);
        const msg =
          res.alertsTriggered > 0
            ? `Triggered ${res.alertsTriggered} new expiry alert${res.alertsTriggered === 1 ? '' : 's'}!`
            : `Checked ${res.totalActiveReminders} active reminder(s). No new milestones due.`;
        UI.showToast(msg, res.alertsTriggered > 0 ? 'success' : 'info');
      } catch (err) {
        UI.showToast(err.message, 'error');
      } finally {
        btn.disabled = false;
      }
    });

    document.querySelectorAll('[data-audit-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.auditFilter = btn.getAttribute('data-audit-filter');
        state.auditPage = 1;
        document.querySelectorAll('[data-audit-filter]').forEach((b) => {
          const active = b.getAttribute('data-audit-filter') === state.auditFilter;
          b.classList.toggle('btn-primary', active);
          b.classList.toggle('btn-secondary', !active);
        });
        renderAuditLog();
      });
    });

    document.getElementById('audit-mark-all-btn').addEventListener('click', async () => {
      try {
        await API.markAllNotificationsRead();
        await Promise.all([loadAll(), UI.refreshNotificationsBell()]);
        UI.showToast('All notifications marked read.', 'success');
      } catch (err) {
        UI.showToast(err.message, 'error');
      }
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    UI.initShell('reminders');
    bindEvents();
    loadAll();
  });
})(window);
