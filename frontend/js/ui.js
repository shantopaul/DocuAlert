/**
 * Shared UI Helpers & App Shell
 * Manages toasts, badges, notification drawer, date quick-preset bar, storage bar,
 * pagination, modals, auth session guard, and mobile navigation.
 */
(function initDocuAlertUi(global) {
  'use strict';

  function formatBytes(bytes) {
    const val = Math.max(0, Number(bytes) || 0);
    if (val < 1024) return `${val} B`;
    if (val < 1024 * 1024) return `${(val / 1024).toFixed(1)} KB`;
    return `${(val / (1024 * 1024)).toFixed(2)} MB`;
  }

  function escapeHtml(val) {
    return String(val ?? '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function getTodayIso() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function addMonthsToIso(baseIso, deltaMonths) {
    const parts = String(baseIso || getTodayIso()).split('-').map(Number);
    const total = parts[0] * 12 + (parts[1] - 1) + deltaMonths;
    const y = Math.floor(total / 12);
    const m0 = ((total % 12) + 12) % 12;
    const maxDay = new Date(Date.UTC(y, m0 + 1, 0)).getUTCDate();
    return `${String(y).padStart(4, '0')}-${String(m0 + 1).padStart(2, '0')}-${String(Math.min(parts[2], maxDay)).padStart(2, '0')}`;
  }

  function syncDesktopToken(token) {
    global.docuAlertDesktop?.setSessionToken?.(token || '');
  }

  async function loadStorageSummary(fallbackDocs) {
    const API = global.DocuAlertAPI;
    try {
      if (API?.getStorageSummary) return await API.getStorageSummary();
    } catch (_) {}
    const docs = fallbackDocs || (API ? await API.listDocuments() : []) || [];
    const maxBytes = 200 * 1024 * 1024;
    const usedBytes = docs.reduce((sum, d) => sum + Math.max(0, Number(d.fileSize) || 0), 0);
    return {
      usedBytes, maxBytes, freeBytes: Math.max(0, maxBytes - usedBytes),
      usedPercent: Math.min(100, Number(((usedBytes / maxBytes) * 100).toFixed(1))),
      fileCount: docs.length, maxTotalStorageLabel: '200 MB',
    };
  }

  function applyStorageMeterUi(s, ids) {
    const pct = Math.max(0, Math.min(100, Number(s.usedPercent) || 0));
    const setText = (id, text) => { if (id && document.getElementById(id)) document.getElementById(id).textContent = text; };
    setText(ids.used, formatBytes(s.usedBytes));
    setText(ids.free, `${formatBytes(s.freeBytes)} available`);
    setText(ids.pct, `${pct}%`);
    setText(ids.files, String(s.fileCount || 0));
    setText(ids.badge, `${formatBytes(s.usedBytes)} / ${s.maxTotalStorageLabel || '200 MB'} (${pct}%)`);
    const bar = ids.bar && document.getElementById(ids.bar);
    if (bar) bar.setAttribute('aria-valuenow', String(Math.round((s.usedBytes || 0) / (1024 * 1024))));
    const fill = ids.fill && document.getElementById(ids.fill);
    if (fill) {
      fill.style.width = `${pct}%`;
      fill.classList.toggle('vault-storage-fill--warn', pct >= 75 && pct < 90);
      fill.classList.toggle('vault-storage-fill--danger', pct >= 90);
    }
  }

  function buildRenewPayload({ expiryDate, issueDate, file, connectionNote }) {
    if (file) {
      const fd = new FormData();
      fd.append('expiryDate', expiryDate);
      if (issueDate) fd.append('issueDate', issueDate);
      if (connectionNote !== undefined) fd.append('connectionNote', connectionNote);
      fd.append('file', file);
      return fd;
    }
    const payload = { expiryDate, issueDate: issueDate || undefined };
    if (connectionNote !== undefined) payload.connectionNote = connectionNote;
    return payload;
  }

  function showToast(message, type = 'info', durationMs = 4200) {
    let container = document.getElementById('toast-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'toast-container';
      container.className = 'toast-container';
      container.setAttribute('aria-live', 'polite');
      document.body.appendChild(container);
    }
    const toast = document.createElement('div');
    toast.className = `toast toast--${type}`;
    const span = document.createElement('span');
    span.textContent = String(message || '');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-ghost btn-sm';
    btn.style.cssText = 'height:24px;padding:0 6px';
    btn.textContent = '×';
    btn.setAttribute('aria-label', 'Dismiss notification');
    btn.addEventListener('click', () => toast.remove());
    toast.append(span, btn);
    container.appendChild(toast);
    if (durationMs > 0) global.setTimeout(() => toast.remove(), durationMs);
  }

  function formatCountdown(days, status) {
    if (typeof days !== 'number') return 'No Expiry';
    if (days < 0) return `Expired ${Math.abs(days)}d ago`;
    if (days === 0) return 'Expires Today';
    return status === 'Expiring Soon' ? `${days}d left` : `In ${days}d`;
  }

  function formatRelativeTime(iso) {
    if (!iso) return '';
    const sec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
    if (sec < 60) return 'Just now';
    const min = Math.floor(sec / 60);
    if (min < 60) return `${min}m ago`;
    const hr = Math.floor(min / 60);
    return hr < 24 ? `${hr}h ago` : `${Math.floor(hr / 24)}d ago`;
  }

  function renderStatusBadge(status) {
    const safe = escapeHtml(status || 'Valid');
    const cls = status === 'Expired' ? 'badge-expired' : status === 'Expiring Soon' ? 'badge-soon' : 'badge-valid';
    return `<span class="badge ${cls}">${safe}</span>`;
  }

  function renderPriorityBadge(priority) {
    const safe = escapeHtml(priority || 'Medium');
    const cls = priority === 'High' ? 'badge-high' : priority === 'Low' ? 'badge-low' : 'badge-medium';
    return `<span class="badge ${cls}">${safe}</span>`;
  }

  function renderChannelChips(channels) {
    if (!channels) return '';
    const chips = [];
    if (channels.inApp?.status === 'sent') chips.push('<span class="channel-chip channel-chip--sent">In-App ✓</span>');
    if (channels.desktop?.status === 'delivered') chips.push('<span class="channel-chip channel-chip--sent">Desktop ✓</span>');
    else if (channels.desktop?.status === 'queued') chips.push('<span class="channel-chip">Desktop Queued</span>');
    if (channels.email?.status === 'sent') chips.push('<span class="channel-chip channel-chip--sent">Email ✓</span>');
    else if (channels.email?.status === 'failed') chips.push('<span class="channel-chip channel-chip--failed">Email Failed</span>');
    else if (channels.email?.status === 'skipped') chips.push('<span class="channel-chip">Email Pending Setup</span>');
    if (channels.sms?.status === 'sent') chips.push('<span class="channel-chip channel-chip--sms">SMS Sent ✓</span>');
    else if (channels.sms?.status === 'demo_logged') chips.push('<span class="channel-chip channel-chip--demo">SMS Demo Logged</span>');
    else if (channels.sms?.status === 'failed') chips.push('<span class="channel-chip channel-chip--failed">SMS Failed</span>');
    return chips.join('');
  }

  // Native <input type="date"> enhancer: keeps quick "+1 Yr / +3 Yr / Today" pills & countdown hint
  function initDatePowerBars() {
    const pairs = [
      ['doc-issue-date', 'doc-expiry-date'],
      ['renew-issue-date', 'renew-expiry-date'],
      ['edit-issue-date', 'edit-expiry-date'],
      ['gallery-renew-issue', 'gallery-renew-expiry'],
    ];

    for (const [issueId, expiryId] of pairs) {
      const issueEl = document.getElementById(issueId);
      const expiryEl = document.getElementById(expiryId);
      if (issueEl && !issueEl.dataset.barReady) {
        issueEl.dataset.barReady = '1';
        const bar = document.createElement('div');
        bar.className = 'date-power-bar';
        bar.innerHTML = '<div class="date-chip-row"><button type="button" class="date-chip date-chip--accent" data-preset="today">Today</button><button type="button" class="date-chip" data-preset="clear">Clear</button></div>';
        bar.addEventListener('click', (e) => {
          const btn = e.target.closest('[data-preset]');
          if (!btn) return;
          issueEl.value = btn.getAttribute('data-preset') === 'today' ? getTodayIso() : '';
          issueEl.dispatchEvent(new Event('change', { bubbles: true }));
        });
        issueEl.insertAdjacentElement('afterend', bar);
      }
      if (expiryEl && !expiryEl.dataset.barReady) {
        expiryEl.dataset.barReady = '1';
        const hint = document.createElement('div');
        hint.className = 'date-live-hint';
        const bar = document.createElement('div');
        bar.className = 'date-power-bar';
        bar.innerHTML = `<div class="date-chip-row">${[12, 36, 60, 120].map((m) => `<button type="button" class="date-chip date-chip--accent" data-months="${m}">+${m / 12} Yr${m > 12 ? 's' : ''}</button>`).join('')}<button type="button" class="date-chip" data-months="clear">No Expiry</button></div>`;

        const updateHint = () => {
          const val = expiryEl.value;
          hint.className = 'date-live-hint';
          if (!val) { hint.textContent = expiryEl.required ? '' : 'Vault-only (no expiry date)'; return; }
          if (issueEl?.value && val < issueEl.value) {
            hint.textContent = 'Expiry date cannot be earlier than Issue date.';
            hint.classList.add('is-error');
            return;
          }
          const days = Math.round((Date.parse(`${val}T00:00:00Z`) - Date.parse(`${getTodayIso()}T00:00:00Z`)) / 86400000);
          if (days < 0) { hint.textContent = `Expired ${Math.abs(days)}d ago`; hint.classList.add('is-expired'); }
          else if (days <= 30) { hint.textContent = days === 0 ? 'Expires today' : `${days}d remaining — Expiring Soon`; hint.classList.add('is-soon'); }
          else { hint.textContent = `Valid for ${days} days (~${(days / 365).toFixed(1)} yrs)`; hint.classList.add('is-valid'); }
        };

        bar.addEventListener('click', (e) => {
          const btn = e.target.closest('[data-months]');
          if (!btn) return;
          const raw = btn.getAttribute('data-months');
          expiryEl.value = raw === 'clear' ? '' : addMonthsToIso(issueEl?.value || getTodayIso(), Number(raw));
          expiryEl.dispatchEvent(new Event('change', { bubbles: true }));
          updateHint();
        });
        expiryEl.addEventListener('change', updateHint);
        expiryEl.insertAdjacentElement('afterend', hint);
        hint.insertAdjacentElement('afterend', bar);
        updateHint();
      }
    }
  }

  function paginate(items, requestedPage = 1, pageSize = 5) {
    const list = Array.isArray(items) ? items : [];
    const size = Math.max(1, Number(pageSize) || 5);
    const totalPages = Math.max(1, Math.ceil(list.length / size));
    const page = Math.min(Math.max(1, Number(requestedPage) || 1), totalPages);
    const startIdx = (page - 1) * size;
    const endIdx = Math.min(list.length, startIdx + size);
    return { slice: list.slice(startIdx, endIdx), page, pageSize: size, totalItems: list.length, totalPages, start: list.length ? startIdx + 1 : 0, end: endIdx };
  }

  function renderPagination(containerEl, meta, options = {}) {
    if (!containerEl || !meta) return;
    const { onPageChange, onPageSizeChange, pageSizeOptions = [5, 10, 20], alwaysShow = false, itemLabel = 'items' } = options;
    if (meta.totalItems === 0 || (!alwaysShow && meta.totalPages <= 1)) {
      containerEl.hidden = true;
      containerEl.innerHTML = '';
      return;
    }
    containerEl.hidden = false;
    const pages = [];
    for (let i = 1; i <= meta.totalPages; i += 1) {
      if (meta.totalPages <= 7 || i === 1 || i === meta.totalPages || Math.abs(i - meta.page) <= 1) pages.push(i);
      else if (pages[pages.length - 1] !== '...') pages.push('...');
    }

    const sizeHtml = onPageSizeChange
      ? `<select class="pagination-size-select" aria-label="Items per page">${pageSizeOptions.map((sz) => `<option value="${sz}" ${sz === meta.pageSize ? 'selected' : ''}>${sz} / page</option>`).join('')}</select>`
      : '';
    const pagesHtml = pages.map((p) => p === '...'
      ? '<span class="pagination-ellipsis" aria-hidden="true">…</span>'
      : `<button type="button" class="pagination-btn ${p === meta.page ? 'is-active' : ''}" data-page="${p}">${p}</button>`
    ).join('');

    containerEl.innerHTML = `<div class="pagination-info">Showing <strong>${meta.start}–${meta.end}</strong> of <strong>${meta.totalItems}</strong> ${escapeHtml(itemLabel)}</div>
      <div class="pagination-controls">${sizeHtml}<button type="button" class="pagination-btn" data-page="${meta.page - 1}" ${meta.page <= 1 ? 'disabled' : ''}>‹ Prev</button><div class="pagination-pages">${pagesHtml}</div><button type="button" class="pagination-btn" data-page="${meta.page + 1}" ${meta.page >= meta.totalPages ? 'disabled' : ''}>Next ›</button></div>`;

    containerEl.querySelectorAll('[data-page]').forEach((b) => {
      b.addEventListener('click', () => { if (!b.disabled && onPageChange) onPageChange(Number(b.getAttribute('data-page'))); });
    });
    const sel = containerEl.querySelector('.pagination-size-select');
    if (sel && onPageSizeChange) sel.addEventListener('change', () => onPageSizeChange(Number(sel.value)));
  }

  function openModal(id) {
    const el = document.getElementById(id);
    if (!el) return;
    el.hidden = false;
    el.querySelectorAll('input[type="date"]').forEach((d) => d.dispatchEvent(new Event('change')));
    el.querySelector('input, select, button, textarea')?.focus();
  }

  function closeModal(id) {
    const el = document.getElementById(id);
    if (el) el.hidden = true;
  }

  function bindModalClose(id) {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('click', (e) => { if (e.target === el || e.target.closest('[data-close-modal]')) closeModal(id); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !el.hidden) closeModal(id); });
  }

  async function refreshNotificationsBell() {
    const badge = document.getElementById('notif-unread-badge');
    const listEl = document.getElementById('notif-drawer-list');
    if (!badge || !listEl || !global.DocuAlertAPI) return;
    try {
      const data = await global.DocuAlertAPI.listNotifications();
      const unread = data.unreadCount || 0;
      badge.textContent = unread > 99 ? '99+' : String(unread);
      badge.hidden = unread === 0;
      const items = data.notifications || [];
      listEl.innerHTML = items.length === 0
        ? '<div class="empty-state" style="padding:28px 16px"><p>No expiry notifications yet. Run a reminder check or upload an expiring document.</p></div>'
        : items.slice(0, 15).map((n) => `
          <div class="notif-item ${n.read ? '' : 'is-unread'}" data-notif-id="${escapeHtml(n.id)}">
            <div class="notif-item-head"><span class="notif-item-title">${escapeHtml(n.title)}</span>${renderPriorityBadge(n.priority)}</div>
            <p class="notif-item-msg">${escapeHtml(n.message)}</p>
            <div class="notif-item-foot"><div class="badge-row">${renderChannelChips(n.channels)}</div><span class="form-hint">${escapeHtml(formatRelativeTime(n.createdAt))}</span></div>
            ${!n.read ? `<div><button type="button" class="btn btn-ghost btn-sm" data-mark-read="${escapeHtml(n.id)}">Mark read</button></div>` : ''}
          </div>`).join('');
    } catch (_) {}
  }

  function initShell(activeNavKey) {
    global.DocuAlertTheme?.initButton();

    const sidebar = document.getElementById('app-sidebar');
    const backdrop = document.getElementById('sidebar-backdrop');
    const toggle = document.getElementById('menu-toggle-btn');
    if (sidebar && backdrop && toggle) {
      const setOpen = (open) => { sidebar.classList.toggle('is-open', open); backdrop.classList.toggle('is-open', open); toggle.setAttribute('aria-expanded', String(open)); };
      toggle.addEventListener('click', () => setOpen(!sidebar.classList.contains('is-open')));
      backdrop.addEventListener('click', () => setOpen(false));
    }

    if (!document.getElementById('mobile-bottom-nav')) {
      const nav = document.createElement('nav');
      nav.id = 'mobile-bottom-nav';
      nav.className = 'mobile-bottom-nav';
      nav.setAttribute('aria-label', 'Mobile navigation');
      const items = [
        ['dashboard', 'index.html', 'Home', '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/>'],
        ['upload', 'upload.html', 'Upload', '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>'],
        ['gallery', 'gallery.html', 'Vault', '<rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>'],
        ['reminders', 'reminders.html', 'Alerts', '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>'],
        ['settings', 'settings.html', 'Settings', '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>'],
      ];
      nav.innerHTML = items.map(([k, href, lbl, path]) => `<a href="${href}" class="mobile-nav-item ${k === activeNavKey ? 'is-active' : ''}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${path}</svg><span>${lbl}</span></a>`).join('');
      document.body.appendChild(nav);
    }

    initDatePowerBars();

    const API = global.DocuAlertAPI;
    const token = API?.getAuthToken();
    const curr = (global.location.pathname.split('/').pop() || 'index.html') + (global.location.search || '');
    if (!token) { syncDesktopToken(''); global.location.replace(`login.html?next=${encodeURIComponent(curr)}`); return; }
    syncDesktopToken(token);

    API.getCurrentUser().then((user) => {
      const footer = document.querySelector('.sidebar-footer');
      if (!footer || !user) return;
      let card = document.getElementById('sidebar-account-card');
      if (!card) { card = document.createElement('div'); card.id = 'sidebar-account-card'; card.className = 'sidebar-account-card'; footer.prepend(card); }
      const initials = (user.name || 'U').trim().split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase() || 'U';
      card.innerHTML = `<div class="sidebar-account-info"><div class="sidebar-avatar" aria-hidden="true">${escapeHtml(initials)}</div><div class="sidebar-account-meta"><span class="sidebar-account-name">${escapeHtml(user.name)}</span><span class="sidebar-account-email">${escapeHtml(user.email)}</span></div></div>
        <button type="button" class="sidebar-logout-btn" id="sidebar-logout-btn" title="Sign Out" aria-label="Sign Out"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg></button>`;
      document.getElementById('sidebar-logout-btn')?.addEventListener('click', async () => { syncDesktopToken(''); await API.logout(); global.location.replace('login.html'); });
    }).catch(() => { syncDesktopToken(''); API.clearAuthToken(); global.location.replace(`login.html?next=${encodeURIComponent(curr)}`); });

    const bellBtn = document.getElementById('notif-bell-btn');
    const drawer = document.getElementById('notif-drawer');
    if (bellBtn && drawer) {
      bellBtn.addEventListener('click', (e) => { e.stopPropagation(); drawer.hidden = !drawer.hidden; bellBtn.setAttribute('aria-expanded', String(!drawer.hidden)); if (!drawer.hidden) refreshNotificationsBell(); });
      document.addEventListener('click', (e) => { if (!drawer.hidden && !drawer.contains(e.target) && !bellBtn.contains(e.target)) { drawer.hidden = true; bellBtn.setAttribute('aria-expanded', 'false'); } });
      document.getElementById('notif-mark-all-btn')?.addEventListener('click', async () => { await API.markAllNotificationsRead(); await refreshNotificationsBell(); showToast('All notifications marked as read.', 'success'); });
      document.getElementById('notif-drawer-list')?.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-mark-read]');
        if (b) { await API.markNotificationRead(b.getAttribute('data-mark-read')); await refreshNotificationsBell(); }
      });
      refreshNotificationsBell();
    }

    const dot = document.getElementById('vault-status-dot');
    const txt = document.getElementById('vault-status-text');
    if (dot && txt) {
      API.getHealth().then((h) => {
        const s = h.services || {};
        dot.classList.toggle('is-ready', Boolean(s.encryptionKeyConfigured && s.r2Configured));
        txt.textContent = s.encryptionKeyConfigured && s.r2Configured ? 'AES-256 Active • R2 Connected' : 'Configure .env keys';
      }).catch(() => { txt.textContent = 'Server offline'; });
    }

    if (activeNavKey) document.querySelectorAll('.nav-link[data-nav]').forEach((l) => l.classList.toggle('is-active', l.getAttribute('data-nav') === activeNavKey));
  }

  global.DocuAlertUI = {
    escapeHtml, formatBytes, getTodayIso, loadStorageSummary, applyStorageMeterUi, buildRenewPayload,
    paginate, renderPagination, initShell, showToast, formatCountdown, formatRelativeTime,
    renderStatusBadge, renderPriorityBadge, renderChannelChips, refreshNotificationsBell,
    openModal, closeModal, bindModalClose,
  };
})(window);
