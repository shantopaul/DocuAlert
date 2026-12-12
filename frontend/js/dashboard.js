/**
 * Expiry Dashboard Page Script
 * Displays KPI counters, Vault Health bar, Expired banner, Expiry Radar table/mobile cards,
 * High-Priority Watchlist, Category Breakdown, Quick Renew modal, and manual Reminder Check.
 */
(function initDashboardPage(global) {
  'use strict';

  const API = global.DocuAlertAPI;
  const UI = global.DocuAlertUI;
  const state = { allDocuments: [], activeStatusFilter: 'All', searchQuery: '' };

  function renderKpis(counts) {
    const total = counts.total || 0;
    const expired = counts.expired || 0;
    const soon = counts.expiringSoon || 0;
    const valid = counts.valid || 0;

    document.getElementById('kpi-total').textContent = String(total);
    document.getElementById('kpi-expired').textContent = String(expired);
    document.getElementById('kpi-soon').textContent = String(soon);
    document.getElementById('kpi-valid').textContent = String(valid);
    document.getElementById('kpi-sensitive-meta').textContent = `${counts.sensitive || 0} sensitive • AES-256 encrypted`;

    const summaryEl = document.getElementById('vault-health-summary');
    const validSeg = document.getElementById('health-seg-valid');
    const soonSeg = document.getElementById('health-seg-soon');
    const expSeg = document.getElementById('health-seg-expired');

    const validPct = total ? Math.round((valid / total) * 100) : 100;
    const soonPct = total ? Math.round((soon / total) * 100) : 0;
    const expPct = total ? Math.max(0, 100 - validPct - soonPct) : 0;

    if (summaryEl) summaryEl.textContent = total ? `${validPct}% Valid • ${soon} Expiring Soon • ${expired} Expired` : 'Ready — Upload your first document';
    if (validSeg) validSeg.style.width = `${validPct}%`;
    if (soonSeg) soonSeg.style.width = `${soonPct}%`;
    if (expSeg) expSeg.style.width = `${expPct}%`;
  }

  function renderDocumentsTable() {
    const tbody = document.getElementById('dashboard-docs-tbody');
    const mobileList = document.getElementById('dashboard-mobile-cards');
    const q = state.searchQuery.toLowerCase();
    const docs = state.allDocuments.filter((d) => {
      if (state.activeStatusFilter !== 'All' && d.status !== state.activeStatusFilter) return false;
      if (q && ![d.name, d.documentType, d.category, d.connectionNote || ''].some((v) => v.toLowerCase().includes(q))) return false;
      return true;
    });

    if (docs.length === 0) {
      const filtered = state.activeStatusFilter !== 'All' || Boolean(state.searchQuery);
      const emptyHtml = `<div class="empty-state"><h3>${filtered ? 'No matching documents' : 'Your Encrypted Vault is Empty'}</h3>
        <p>${filtered ? 'Try clearing the status filter or search query.' : 'Upload your Passport, NID, Driving License, or Certificates with AES-256 encryption to start tracking expiry alerts.'}</p>
        ${filtered ? '' : '<a href="upload.html" class="btn btn-primary btn-sm">Upload First Document</a>'}</div>`;
      tbody.innerHTML = `<tr><td colspan="6">${emptyHtml}</td></tr>`;
      if (mobileList) mobileList.innerHTML = emptyHtml;
      return;
    }

    const rows = [];
    const cards = [];
    for (const doc of docs) {
      const countdown = UI.formatCountdown(doc.daysRemaining, doc.status);
      const showRenew = doc.status === 'Expired' || doc.status === 'Expiring Soon';
      const sens = doc.isSensitive ? '<span class="badge badge-sensitive" title="Sensitive AES-256 Protected">Sensitive</span>' : '';
      const note = doc.connectionNote ? ` • ${UI.escapeHtml(doc.connectionNote)}` : '';
      const renewBtn = showRenew ? `<button type="button" class="btn btn-primary btn-sm" data-open-renew="${UI.escapeHtml(doc.id)}">Renew</button>` : '';

      rows.push(`<tr>
        <td><div class="doc-cell-title"><span>${UI.escapeHtml(doc.name)}</span>${sens}</div><div class="doc-cell-sub">${UI.escapeHtml(doc.documentType)}${note}</div></td>
        <td><span class="badge badge-neutral">${UI.escapeHtml(doc.category)}</span></td>
        <td>${UI.renderPriorityBadge(doc.priority)}</td>
        <td><div class="mono">${UI.escapeHtml(doc.expiryDate || '—')}</div><div class="doc-cell-sub mono">${UI.escapeHtml(countdown)}</div></td>
        <td>${UI.renderStatusBadge(doc.status)}</td>
        <td><div class="table-actions">${renewBtn}<a href="gallery.html?doc=${encodeURIComponent(doc.id)}" class="btn btn-secondary btn-sm">View</a></div></td>
      </tr>`);

      cards.push(`<article class="radar-mobile-card">
        <div class="radar-mobile-card-top"><div style="min-width:0"><div class="radar-mobile-card-title">${UI.escapeHtml(doc.name)}</div><div class="radar-mobile-card-sub">${UI.escapeHtml(doc.documentType)} • ${UI.escapeHtml(doc.category)}</div></div>${UI.renderStatusBadge(doc.status)}</div>
        <div class="badge-row">${UI.renderPriorityBadge(doc.priority)}${sens}<span class="badge badge-neutral mono">${UI.escapeHtml(doc.expiryDate || 'No Expiry')}</span><span class="badge badge-neutral mono">${UI.escapeHtml(countdown)}</span></div>
        <div class="radar-mobile-card-actions">${showRenew ? `<button type="button" class="btn btn-primary btn-sm" data-open-renew="${UI.escapeHtml(doc.id)}">Renew Now</button>` : ''}<a href="gallery.html?doc=${encodeURIComponent(doc.id)}" class="btn btn-secondary btn-sm">Decrypt &amp; View</a></div>
      </article>`);
    }
    tbody.innerHTML = rows.join('');
    if (mobileList) mobileList.innerHTML = cards.join('');
  }

  function renderSideSections(dashboard) {
    const expiredDocs = dashboard.expiredDocs || [];
    const banner = document.getElementById('expired-banner');
    banner.hidden = expiredDocs.length === 0;
    if (expiredDocs.length > 0) {
      document.getElementById('expired-banner-heading').textContent = `Action Required: ${expiredDocs.length} Expired Document${expiredDocs.length === 1 ? '' : 's'}`;
      document.getElementById('expired-action-list').innerHTML = expiredDocs.map((doc) => `
        <div class="expired-action-item">
          <div class="expired-action-info"><span class="expired-action-name">${UI.escapeHtml(doc.name)}</span>
            <span class="expired-action-meta">${UI.escapeHtml(doc.documentType)} • ${UI.escapeHtml(doc.category)} • Expired on <span class="mono">${UI.escapeHtml(doc.expiryDate)}</span> (${UI.escapeHtml(UI.formatCountdown(doc.daysRemaining, doc.status))})</span>
          </div>
          <div class="badge-row">${UI.renderPriorityBadge(doc.priority)}<button type="button" class="btn btn-danger btn-sm" data-open-renew="${UI.escapeHtml(doc.id)}">Renew Now</button></div>
        </div>`).join('');
    } else {
      document.getElementById('expired-action-list').innerHTML = '';
    }

    const highDocs = dashboard.highPriorityDocs || [];
    document.getElementById('high-priority-count').textContent = `${highDocs.length} High`;
    document.getElementById('high-priority-list').innerHTML = highDocs.length === 0
      ? '<div class="empty-state" style="padding:20px"><p>No High-priority documents tracked yet.</p></div>'
      : highDocs.slice(0, 6).map((doc) => `
        <div class="watchlist-item">
          <div class="watchlist-top"><div><div class="watchlist-name">${UI.escapeHtml(doc.name)}</div><div class="doc-cell-sub">${UI.escapeHtml(doc.documentType)} • ${UI.escapeHtml(doc.category)}</div></div>${UI.renderStatusBadge(doc.status)}</div>
          <div class="watchlist-meta"><span class="mono">${UI.escapeHtml(doc.expiryDate || 'No Expiry')} (${UI.escapeHtml(UI.formatCountdown(doc.daysRemaining, doc.status))})</span></div>
          <div class="badge-row"><span class="channel-chip channel-chip--sent">Email</span><span class="channel-chip channel-chip--sms">SMS Alert Active</span><span class="channel-chip">Desktop &amp; In-App</span></div>
        </div>`).join('');

    document.getElementById('category-breakdown-list').innerHTML = Object.entries(dashboard.categoryBreakdown || {}).map(([cat, count]) =>
      `<a href="gallery.html?category=${encodeURIComponent(cat)}" class="category-pill"><span>${UI.escapeHtml(cat)}</span><strong>${count}</strong></a>`
    ).join('');
  }

  function setStatusTab(status) {
    state.activeStatusFilter = status;
    document.querySelectorAll('[data-status-tab]').forEach((b) => {
      const match = b.getAttribute('data-status-tab') === status;
      b.classList.toggle('btn-primary', match);
      b.classList.toggle('btn-secondary', !match);
    });
    renderDocumentsTable();
  }

  async function loadDashboard() {
    try {
      const [dashboard, allDocuments, user] = await Promise.all([
        API.getDashboard(), API.listDocuments(), API.getCurrentUser().catch(() => null),
      ]);
      state.allDocuments = allDocuments || [];

      const heading = document.getElementById('hero-greeting');
      if (heading) {
        const h = new Date().getHours();
        const greet = h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
        const firstName = user?.name ? String(user.name).trim().split(/\s+/)[0] : '';
        heading.textContent = firstName ? `${greet}, ${firstName}` : 'Your Encrypted Document Vault';
      }

      renderKpis(dashboard.counts || {});
      renderSideSections(dashboard);
      renderDocumentsTable();
    } catch (err) {
      UI.showToast(err.message || 'Failed to load dashboard data.', 'error');
    }
  }

  function bindEvents() {
    UI.bindModalClose('renew-modal');
    document.querySelectorAll('[data-status-tab]').forEach((b) => b.addEventListener('click', () => setStatusTab(b.getAttribute('data-status-tab'))));
    document.querySelectorAll('[data-kpi-filter]').forEach((c) => c.addEventListener('click', () => setStatusTab(c.getAttribute('data-kpi-filter'))));

    const desktopSearch = document.getElementById('dashboard-search-input');
    const mobileSearch = document.getElementById('mobile-search-input');
    const onSearch = (val, src) => {
      state.searchQuery = val.trim();
      if (desktopSearch && src !== desktopSearch) desktopSearch.value = val;
      if (mobileSearch && src !== mobileSearch) mobileSearch.value = val;
      renderDocumentsTable();
    };
    desktopSearch?.addEventListener('input', (e) => onSearch(e.target.value, desktopSearch));
    mobileSearch?.addEventListener('input', (e) => onSearch(e.target.value, mobileSearch));

    document.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-open-renew]');
      if (!btn) return;
      const doc = state.allDocuments.find((d) => d.id === btn.getAttribute('data-open-renew'));
      if (!doc) return;
      const today = UI.getTodayIso();
      document.getElementById('renew-doc-id').value = doc.id;
      document.getElementById('renew-modal-title').textContent = `Renew: ${doc.name}`;
      document.getElementById('renew-modal-subtitle').textContent = `${doc.documentType} • Previous expiry: ${doc.expiryDate || 'None'}`;
      document.getElementById('renew-issue-date').value = today;
      document.getElementById('renew-expiry-date').value = '';
      document.getElementById('renew-expiry-date').min = today;
      document.getElementById('renew-file').value = '';
      document.getElementById('renew-note').value = doc.connectionNote || '';
      UI.openModal('renew-modal');
    });

    document.getElementById('renew-doc-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const expiryDate = document.getElementById('renew-expiry-date').value;
      if (!expiryDate) return UI.showToast('Please select a new expiry date.', 'warning');

      const btn = document.getElementById('renew-submit-btn');
      btn.disabled = true;
      btn.textContent = 'Saving...';
      try {
        const payload = UI.buildRenewPayload({
          expiryDate,
          issueDate: document.getElementById('renew-issue-date').value,
          file: document.getElementById('renew-file').files?.[0],
          connectionNote: document.getElementById('renew-note').value.trim(),
        });
        await API.renewDocument(document.getElementById('renew-doc-id').value, payload);
        UI.closeModal('renew-modal');
        UI.showToast('Document renewed! Status updated to Valid.', 'success');
        await Promise.all([loadDashboard(), UI.refreshNotificationsBell()]);
      } catch (err) {
        UI.showToast(err.message || 'Renewal failed.', 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Save Renewal';
      }
    });

    const checkBtns = [document.getElementById('run-check-btn'), document.getElementById('hero-run-check-btn')].filter(Boolean);
    checkBtns.forEach((btn) => btn.addEventListener('click', async () => {
      checkBtns.forEach((b) => (b.disabled = true));
      try {
        const res = await API.runReminderCheck();
        await UI.refreshNotificationsBell();
        const triggered = res.alertsTriggered || 0;
        UI.showToast(triggered ? `Reminder check complete: ${triggered} new alert${triggered === 1 ? '' : 's'} dispatched.` : `Reminder check complete (${res.totalActiveReminders || 0} active). No new milestones due.`, triggered ? 'success' : 'info');
      } catch (err) {
        UI.showToast(err.message || 'Reminder check failed.', 'error');
      } finally {
        checkBtns.forEach((b) => (b.disabled = false));
      }
    }));
  }

  document.addEventListener('DOMContentLoaded', () => {
    UI.initShell('dashboard');
    bindEvents();
    loadDashboard();
  });
})(window);
