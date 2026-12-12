/**
 * Expiry Dashboard Page Script
 * Displays KPI counters, Vault Health bar, Expired banner, Expiry Radar table/mobile cards,
 * High-Priority Watchlist, Category Breakdown, Quick Renew modal, and manual Reminder Check.
 */
(function initDashboardPage(global) {
  'use strict';

  const API = global.DocuAlertAPI;
  const UI = global.DocuAlertUI;

  const state = {
    allDocuments: [],
    activeStatusFilter: 'All',
    searchQuery: '',
  };

  function renderKpis(counts) {
    const total = counts.total || 0;
    const expired = counts.expired || 0;
    const soon = counts.expiringSoon || 0;
    const valid = counts.valid || 0;

    document.getElementById('kpi-total').textContent = String(total);
    document.getElementById('kpi-expired').textContent = String(expired);
    document.getElementById('kpi-soon').textContent = String(soon);
    document.getElementById('kpi-valid').textContent = String(valid);
    document.getElementById('kpi-sensitive-meta').textContent =
      `${counts.sensitive || 0} sensitive • AES-256 encrypted`;

    const summaryEl = document.getElementById('vault-health-summary');
    const validSeg = document.getElementById('health-seg-valid');
    const soonSeg = document.getElementById('health-seg-soon');
    const expSeg = document.getElementById('health-seg-expired');

    if (total === 0) {
      if (summaryEl) summaryEl.textContent = 'Ready — Upload your first document';
      if (validSeg) validSeg.style.width = '100%';
      if (soonSeg) soonSeg.style.width = '0%';
      if (expSeg) expSeg.style.width = '0%';
      return;
    }

    const validPct = Math.round((valid / total) * 100);
    const soonPct = Math.round((soon / total) * 100);
    const expPct = Math.max(0, 100 - validPct - soonPct);

    if (summaryEl) summaryEl.textContent = `${validPct}% Valid • ${soon} Expiring Soon • ${expired} Expired`;
    if (validSeg) validSeg.style.width = `${validPct}%`;
    if (soonSeg) soonSeg.style.width = `${soonPct}%`;
    if (expSeg) expSeg.style.width = `${expPct}%`;
  }

  function updateHeroGreeting(user) {
    const heading = document.getElementById('hero-greeting');
    if (!heading) return;
    const hour = new Date().getHours();
    let part = 'Good evening';
    if (hour < 12) part = 'Good morning';
    else if (hour < 18) part = 'Good afternoon';

    const firstName = user && user.name ? String(user.name).trim().split(/\s+/)[0] : '';
    heading.textContent = firstName ? `${part}, ${firstName}` : 'Your Encrypted Document Vault';
  }

  function renderExpiredBanner(expiredDocs) {
    const banner = document.getElementById('expired-banner');
    const heading = document.getElementById('expired-banner-heading');
    const listEl = document.getElementById('expired-action-list');

    if (!expiredDocs || expiredDocs.length === 0) {
      banner.hidden = true;
      listEl.innerHTML = '';
      return;
    }

    banner.hidden = false;
    heading.textContent = `Action Required: ${expiredDocs.length} Expired Document${expiredDocs.length === 1 ? '' : 's'}`;

    listEl.innerHTML = expiredDocs
      .map(
        (doc) => `
        <div class="expired-action-item">
          <div class="expired-action-info">
            <span class="expired-action-name">${UI.escapeHtml(doc.name)}</span>
            <span class="expired-action-meta">
              ${UI.escapeHtml(doc.documentType)} • ${UI.escapeHtml(doc.category)} •
              Expired on <span class="mono">${UI.escapeHtml(doc.expiryDate)}</span>
              (${UI.escapeHtml(UI.formatCountdown(doc.daysRemaining, doc.status))})
            </span>
          </div>
          <div class="badge-row">
            ${UI.renderPriorityBadge(doc.priority)}
            <button type="button" class="btn btn-danger btn-sm" data-open-renew="${UI.escapeHtml(doc.id)}">Renew Now</button>
          </div>
        </div>
      `
      )
      .join('');
  }

  function getFilteredDocuments() {
    const q = state.searchQuery.toLowerCase();
    const matched = [];
    for (const d of state.allDocuments) {
      if (state.activeStatusFilter !== 'All' && d.status !== state.activeStatusFilter) continue;
      if (q) {
        const hit =
          d.name.toLowerCase().includes(q) ||
          d.documentType.toLowerCase().includes(q) ||
          d.category.toLowerCase().includes(q) ||
          (d.connectionNote || '').toLowerCase().includes(q);
        if (!hit) continue;
      }
      matched.push(d);
    }
    return matched;
  }

  function renderDocumentsTable() {
    const tbody = document.getElementById('dashboard-docs-tbody');
    const mobileList = document.getElementById('dashboard-mobile-cards');
    const docs = getFilteredDocuments();

    if (docs.length === 0) {
      const isFiltered = state.activeStatusFilter !== 'All' || Boolean(state.searchQuery);
      const emptyMarkup = `
        <div class="empty-state">
          <div class="empty-state-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
            </svg>
          </div>
          <h3>${isFiltered ? 'No matching documents' : 'Your Encrypted Vault is Empty'}</h3>
          <p>${
            isFiltered
              ? 'Try clearing the status filter or search query.'
              : 'Upload your Passport, NID, Driving License, or Certificates with mandatory AES-256 encryption to start tracking expiry alerts.'
          }</p>
          ${isFiltered ? '' : '<a href="upload.html" class="btn btn-primary btn-sm">Upload First Document</a>'}
        </div>
      `;
      tbody.innerHTML = `<tr><td colspan="6">${emptyMarkup}</td></tr>`;
      if (mobileList) mobileList.innerHTML = emptyMarkup;
      return;
    }

    const rowsHtml = [];
    const mobileHtml = [];

    for (const doc of docs) {
      const sensitiveBadge = doc.isSensitive ? '<span class="badge badge-sensitive" title="Sensitive AES-256 Protected">Sensitive</span>' : '';
      const countdown = UI.formatCountdown(doc.daysRemaining, doc.status);
      const showRenew = doc.status === 'Expired' || doc.status === 'Expiring Soon';
      const noteText = doc.connectionNote ? ` • ${UI.escapeHtml(doc.connectionNote)}` : '';
      const renewDesktopBtn = showRenew ? `<button type="button" class="btn btn-primary btn-sm" data-open-renew="${UI.escapeHtml(doc.id)}">Renew</button>` : '';
      const renewMobileBtn = showRenew ? `<button type="button" class="btn btn-primary btn-sm" data-open-renew="${UI.escapeHtml(doc.id)}">Renew Now</button>` : '';

      rowsHtml.push(`
        <tr>
          <td>
            <div class="doc-cell-title"><span>${UI.escapeHtml(doc.name)}</span>${sensitiveBadge}</div>
            <div class="doc-cell-sub">${UI.escapeHtml(doc.documentType)}${noteText}</div>
          </td>
          <td><span class="badge badge-neutral">${UI.escapeHtml(doc.category)}</span></td>
          <td>${UI.renderPriorityBadge(doc.priority)}</td>
          <td><div class="mono">${UI.escapeHtml(doc.expiryDate || '—')}</div><div class="doc-cell-sub mono">${UI.escapeHtml(countdown)}</div></td>
          <td>${UI.renderStatusBadge(doc.status)}</td>
          <td><div class="table-actions">${renewDesktopBtn}<a href="gallery.html?doc=${encodeURIComponent(doc.id)}" class="btn btn-secondary btn-sm">View</a></div></td>
        </tr>
      `);

      mobileHtml.push(`
        <article class="radar-mobile-card">
          <div class="radar-mobile-card-top">
            <div style="min-width: 0;">
              <div class="radar-mobile-card-title">${UI.escapeHtml(doc.name)}</div>
              <div class="radar-mobile-card-sub">${UI.escapeHtml(doc.documentType)} • ${UI.escapeHtml(doc.category)}</div>
            </div>
            ${UI.renderStatusBadge(doc.status)}
          </div>
          <div class="badge-row">
            ${UI.renderPriorityBadge(doc.priority)}
            ${doc.isSensitive ? '<span class="badge badge-sensitive">Sensitive</span>' : ''}
            <span class="badge badge-neutral mono">${UI.escapeHtml(doc.expiryDate || 'No Expiry')}</span>
            <span class="badge badge-neutral mono">${UI.escapeHtml(countdown)}</span>
          </div>
          <div class="radar-mobile-card-actions">
            ${renewMobileBtn}
            <a href="gallery.html?doc=${encodeURIComponent(doc.id)}" class="btn btn-secondary btn-sm">Decrypt &amp; View</a>
          </div>
        </article>
      `);
    }

    tbody.innerHTML = rowsHtml.join('');
    if (mobileList) mobileList.innerHTML = mobileHtml.join('');
  }

  function renderHighPriorityWatchlist(highDocs) {
    const countEl = document.getElementById('high-priority-count');
    const listEl = document.getElementById('high-priority-list');
    countEl.textContent = `${highDocs.length} High`;

    if (!highDocs || highDocs.length === 0) {
      listEl.innerHTML = `
        <div class="empty-state" style="padding: 20px;">
          <p>No High-priority documents tracked yet. Critical documents like Passports, NIDs, and Driving Licenses automatically receive Email + SMS alerts.</p>
        </div>
      `;
      return;
    }

    listEl.innerHTML = highDocs
      .slice(0, 6)
      .map(
        (doc) => `
        <div class="watchlist-item">
          <div class="watchlist-top">
            <div>
              <div class="watchlist-name">${UI.escapeHtml(doc.name)}</div>
              <div class="doc-cell-sub">${UI.escapeHtml(doc.documentType)} • ${UI.escapeHtml(doc.category)}</div>
            </div>
            ${UI.renderStatusBadge(doc.status)}
          </div>
          <div class="watchlist-meta">
            <span class="mono">${UI.escapeHtml(doc.expiryDate || 'No Expiry')} (${UI.escapeHtml(UI.formatCountdown(doc.daysRemaining, doc.status))})</span>
          </div>
          <div class="badge-row">
            <span class="channel-chip channel-chip--sent">Email</span>
            <span class="channel-chip channel-chip--sms">SMS Alert Active</span>
            <span class="channel-chip">Desktop &amp; In-App</span>
          </div>
        </div>
      `
      )
      .join('');
  }

  function renderCategoryBreakdown(breakdown) {
    const container = document.getElementById('category-breakdown-list');
    container.innerHTML = Object.entries(breakdown || {})
      .map(
        ([category, count]) => `
        <a href="gallery.html?category=${encodeURIComponent(category)}" class="category-pill">
          <span>${UI.escapeHtml(category)}</span><strong>${count}</strong>
        </a>
      `
      )
      .join('');
  }

  function setStatusTab(status) {
    state.activeStatusFilter = status;
    document.querySelectorAll('[data-status-tab]').forEach((btn) => {
      const isMatch = btn.getAttribute('data-status-tab') === status;
      btn.classList.toggle('btn-primary', isMatch);
      btn.classList.toggle('btn-secondary', !isMatch);
    });
    renderDocumentsTable();
  }

  function openRenewModal(docId) {
    const doc = state.allDocuments.find((d) => d.id === docId);
    if (!doc) return;
    const today = UI.getTodayIso();

    document.getElementById('renew-doc-id').value = doc.id;
    document.getElementById('renew-modal-title').textContent = `Renew: ${doc.name}`;
    document.getElementById('renew-modal-subtitle').textContent =
      `${doc.documentType} • Previous expiry: ${doc.expiryDate || 'None'}`;
    document.getElementById('renew-issue-date').value = today;
    document.getElementById('renew-expiry-date').value = '';
    document.getElementById('renew-expiry-date').min = today;
    document.getElementById('renew-file').value = '';
    document.getElementById('renew-note').value = doc.connectionNote || '';
    UI.openModal('renew-modal');
  }

  async function loadDashboard() {
    try {
      const [dashboard, allDocuments, currentUser] = await Promise.all([
        API.getDashboard(),
        API.listDocuments(),
        API.getCurrentUser().catch(() => null),
      ]);
      state.allDocuments = allDocuments || [];

      updateHeroGreeting(currentUser);
      renderKpis(dashboard.counts || {});
      renderExpiredBanner(dashboard.expiredDocs || []);
      renderDocumentsTable();
      renderHighPriorityWatchlist(dashboard.highPriorityDocs || []);
      renderCategoryBreakdown(dashboard.categoryBreakdown || {});
    } catch (err) {
      UI.showToast(err.message || 'Failed to load dashboard data.', 'error');
    }
  }

  function bindEvents() {
    UI.bindModalClose('renew-modal');

    document.querySelectorAll('[data-status-tab]').forEach((btn) => {
      btn.addEventListener('click', () => setStatusTab(btn.getAttribute('data-status-tab')));
    });

    document.querySelectorAll('[data-kpi-filter]').forEach((card) => {
      card.addEventListener('click', () => setStatusTab(card.getAttribute('data-kpi-filter')));
    });

    const searchInput = document.getElementById('dashboard-search-input');
    const mobileSearchInput = document.getElementById('mobile-search-input');
    function handleSearch(val, sourceEl) {
      state.searchQuery = val.trim();
      if (searchInput && sourceEl !== searchInput) searchInput.value = val;
      if (mobileSearchInput && sourceEl !== mobileSearchInput) mobileSearchInput.value = val;
      renderDocumentsTable();
    }
    if (searchInput) searchInput.addEventListener('input', (e) => handleSearch(e.target.value, searchInput));
    if (mobileSearchInput) mobileSearchInput.addEventListener('input', (e) => handleSearch(e.target.value, mobileSearchInput));

    document.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-open-renew]');
      if (btn) openRenewModal(btn.getAttribute('data-open-renew'));
    });

    const renewForm = document.getElementById('renew-doc-form');
    const renewSubmitBtn = document.getElementById('renew-submit-btn');
    if (renewForm) {
      renewForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const docId = document.getElementById('renew-doc-id').value;
        const issueDate = document.getElementById('renew-issue-date').value;
        const expiryDate = document.getElementById('renew-expiry-date').value;
        const note = document.getElementById('renew-note').value.trim();
        const fileInput = document.getElementById('renew-file');

        if (!expiryDate) {
          UI.showToast('Please select a new expiry date.', 'warning');
          return;
        }

        renewSubmitBtn.disabled = true;
        renewSubmitBtn.textContent = 'Saving...';
        try {
          let payload;
          if (fileInput.files && fileInput.files[0]) {
            payload = new FormData();
            payload.append('expiryDate', expiryDate);
            if (issueDate) payload.append('issueDate', issueDate);
            payload.append('connectionNote', note);
            payload.append('file', fileInput.files[0]);
          } else {
            payload = { expiryDate, issueDate: issueDate || undefined, connectionNote: note };
          }

          await API.renewDocument(docId, payload);
          UI.closeModal('renew-modal');
          UI.showToast('Document renewed! Status updated to Valid.', 'success');
          await Promise.all([loadDashboard(), UI.refreshNotificationsBell()]);
        } catch (err) {
          UI.showToast(err.message || 'Renewal failed.', 'error');
        } finally {
          renewSubmitBtn.disabled = false;
          renewSubmitBtn.textContent = 'Save Renewal';
        }
      });
    }

    const checkBtns = [
      document.getElementById('run-check-btn'),
      document.getElementById('hero-run-check-btn'),
    ].filter(Boolean);

    async function runCheckHandler() {
      for (const b of checkBtns) b.disabled = true;
      try {
        const result = await API.runReminderCheck();
        await UI.refreshNotificationsBell();
        const triggered = result.alertsTriggered || 0;
        const msg =
          triggered > 0
            ? `Reminder check complete: ${triggered} new alert${triggered === 1 ? '' : 's'} dispatched.`
            : `Reminder check complete (${result.totalActiveReminders || 0} active). No new milestones due.`;
        UI.showToast(msg, triggered > 0 ? 'success' : 'info');
      } catch (err) {
        UI.showToast(err.message || 'Reminder check failed.', 'error');
      } finally {
        for (const b of checkBtns) b.disabled = false;
      }
    }

    for (const btn of checkBtns) btn.addEventListener('click', runCheckHandler);
  }

  document.addEventListener('DOMContentLoaded', () => {
    UI.initShell('dashboard');
    bindEvents();
    loadDashboard();
  });
})(window);
