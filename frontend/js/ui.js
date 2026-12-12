/**
 * Shared UI Helpers & App Shell
 * Handles toasts, badges, notification bell drawer, custom 1950-2050 calendar popover,
 * pagination bars, modals, sidebar account + logout, mobile drawer/bottom nav, and storage meter math.
 */
(function initDocuAlertUi(global) {
  'use strict';

  function formatBytes(bytes) {
    const val = Math.max(0, Number(bytes) || 0);
    if (val < 1024) return `${val} B`;
    if (val < 1024 * 1024) return `${(val / 1024).toFixed(1)} KB`;
    if (val < 1024 * 1024 * 1024) return `${(val / (1024 * 1024)).toFixed(2)} MB`;
    return `${(val / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getTodayIso() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  // Sends active Bearer token to Electron desktop process so Tray reminders stay authenticated.
  function syncDesktopToken(token) {
    if (global.docuAlertDesktop && typeof global.docuAlertDesktop.setSessionToken === 'function') {
      global.docuAlertDesktop.setSessionToken(token || '');
    }
  }

  // Fetches 200 MB storage summary (falls back cleanly to summing documents if needed).
  async function loadStorageSummary(fallbackDocs) {
    const API = global.DocuAlertAPI;
    const maxBytes = 200 * 1024 * 1024;
    try {
      if (API && API.getStorageSummary) {
        return await API.getStorageSummary();
      }
    } catch (_) {
      // Fall back to counting document fileSize locally
    }

    const docs = fallbackDocs || (API ? await API.listDocuments() : []) || [];
    let usedBytes = 0;
    for (const d of docs) {
      usedBytes += Math.max(0, Number(d.fileSize) || 0);
    }
    const freeBytes = Math.max(0, maxBytes - usedBytes);
    const usedPercent = Math.min(100, Number(((usedBytes / maxBytes) * 100).toFixed(1)));
    return {
      usedBytes,
      maxBytes,
      freeBytes,
      usedPercent,
      fileCount: docs.length,
      maxTotalStorageLabel: '200 MB',
    };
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

    const text = document.createElement('span');
    text.textContent = String(message || '');

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'btn btn-ghost btn-sm';
    closeBtn.style.height = '24px';
    closeBtn.style.padding = '0 6px';
    closeBtn.textContent = '×';
    closeBtn.setAttribute('aria-label', 'Dismiss notification');
    closeBtn.addEventListener('click', () => toast.remove());

    toast.append(text, closeBtn);
    container.appendChild(toast);

    if (durationMs > 0) {
      global.setTimeout(() => toast.remove(), durationMs);
    }
  }

  function formatCountdown(daysRemaining, status) {
    if (typeof daysRemaining !== 'number') return 'No Expiry';
    if (daysRemaining < 0) return `Expired ${Math.abs(daysRemaining)}d ago`;
    if (daysRemaining === 0) return 'Expires Today';
    if (status === 'Expiring Soon') return `${daysRemaining}d left`;
    return `In ${daysRemaining}d`;
  }

  function formatRelativeTime(iso) {
    if (!iso) return '';
    const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
    if (diffSec < 60) return 'Just now';
    const mins = Math.floor(diffSec / 60);
    if (mins < 60) return `${mins}m ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h ago`;
    return `${Math.floor(hours / 24)}d ago`;
  }

  function renderStatusBadge(status) {
    const safe = escapeHtml(status || 'Valid');
    if (status === 'Expired') return `<span class="badge badge-expired">${safe}</span>`;
    if (status === 'Expiring Soon') return `<span class="badge badge-soon">${safe}</span>`;
    return `<span class="badge badge-valid">${safe}</span>`;
  }

  function renderPriorityBadge(priority) {
    const safe = escapeHtml(priority || 'Medium');
    let cls = 'badge-medium';
    if (priority === 'High') cls = 'badge-high';
    else if (priority === 'Low') cls = 'badge-low';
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

  function initMobileDrawer() {
    const sidebar = document.getElementById('app-sidebar');
    const backdrop = document.getElementById('sidebar-backdrop');
    const toggle = document.getElementById('menu-toggle-btn');
    if (!sidebar || !backdrop || !toggle) return;

    function setOpen(open) {
      sidebar.classList.toggle('is-open', open);
      backdrop.classList.toggle('is-open', open);
      toggle.setAttribute('aria-expanded', String(open));
    }

    toggle.addEventListener('click', () => setOpen(!sidebar.classList.contains('is-open')));
    backdrop.addEventListener('click', () => setOpen(false));
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && sidebar.classList.contains('is-open')) setOpen(false);
    });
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
      if (items.length === 0) {
        listEl.innerHTML = `<div class="empty-state" style="padding: 28px 16px;"><p>No expiry notifications yet. Run a reminder check or upload an expiring document.</p></div>`;
        return;
      }

      const htmlParts = [];
      for (const n of items.slice(0, 15)) {
        const readBtn = !n.read
          ? `<div><button type="button" class="btn btn-ghost btn-sm" data-mark-read="${escapeHtml(n.id)}">Mark read</button></div>`
          : '';
        htmlParts.push(`
          <div class="notif-item ${n.read ? '' : 'is-unread'}" data-notif-id="${escapeHtml(n.id)}">
            <div class="notif-item-head">
              <span class="notif-item-title">${escapeHtml(n.title)}</span>
              ${renderPriorityBadge(n.priority)}
            </div>
            <p class="notif-item-msg">${escapeHtml(n.message)}</p>
            <div class="notif-item-foot">
              <div class="badge-row">${renderChannelChips(n.channels)}</div>
              <span class="form-hint">${escapeHtml(formatRelativeTime(n.createdAt))}</span>
            </div>
            ${readBtn}
          </div>
        `);
      }
      listEl.innerHTML = htmlParts.join('');
    } catch (_) {
      // Keep UI quiet on background bell refresh errors
    }
  }

  function initNotificationDrawer() {
    const bellBtn = document.getElementById('notif-bell-btn');
    const drawer = document.getElementById('notif-drawer');
    const markAllBtn = document.getElementById('notif-mark-all-btn');
    const listEl = document.getElementById('notif-drawer-list');
    if (!bellBtn || !drawer) return;

    bellBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = drawer.hidden;
      drawer.hidden = !willOpen;
      bellBtn.setAttribute('aria-expanded', String(willOpen));
      if (willOpen) refreshNotificationsBell();
    });

    document.addEventListener('click', (e) => {
      if (!drawer.hidden && !drawer.contains(e.target) && !bellBtn.contains(e.target)) {
        drawer.hidden = true;
        bellBtn.setAttribute('aria-expanded', 'false');
      }
    });

    if (markAllBtn) {
      markAllBtn.addEventListener('click', async () => {
        try {
          await global.DocuAlertAPI.markAllNotificationsRead();
          await refreshNotificationsBell();
          showToast('All notifications marked as read.', 'success');
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    }

    if (listEl) {
      listEl.addEventListener('click', async (e) => {
        const btn = e.target.closest('[data-mark-read]');
        if (!btn) return;
        try {
          await global.DocuAlertAPI.markNotificationRead(btn.getAttribute('data-mark-read'));
          await refreshNotificationsBell();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    }

    refreshNotificationsBell();
  }

  async function refreshSidebarHealth() {
    const dot = document.getElementById('vault-status-dot');
    const text = document.getElementById('vault-status-text');
    if (!dot || !text || !global.DocuAlertAPI) return;

    try {
      const health = await global.DocuAlertAPI.getHealth();
      const s = health.services || {};
      if (s.encryptionKeyConfigured && s.r2Configured) {
        dot.classList.add('is-ready');
        text.textContent = 'AES-256 Active • R2 Connected';
      } else {
        dot.classList.remove('is-ready');
        const missing = [];
        if (!s.encryptionKeyConfigured) missing.push('AES Key');
        if (!s.r2Configured) missing.push('R2 Bucket');
        text.textContent = `Configure ${missing.join(' & ')} in .env`;
      }
    } catch (_) {
      text.textContent = 'Server offline';
    }
  }

  // --- Custom Branded Calendar & Date Power-Bar Helpers ---
  const MONTH_NAMES = {
    jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4,
    may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8,
    sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
  };
  const CALENDAR_MONTH_LABELS = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];
  const CAL_ICON_SVG =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2" ry="2" /><line x1="16" y1="2" x2="16" y2="6" /><line x1="8" y1="2" x2="8" y2="6" /><line x1="3" y1="10" x2="21" y2="10" /></svg>';

  function isValidIsoParts(year, month, day) {
    if (year < 1900 || year > 2199 || month < 1 || month > 12 || day < 1 || day > 31) return false;
    const dt = new Date(Date.UTC(year, month - 1, day));
    return dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day;
  }

  function toIsoDateString(year, month, day) {
    return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }

  // Parses YYYY-MM-DD, DD/MM/YYYY, DDMMYYYY, or "15 Aug 2030" into YYYY-MM-DD (or null).
  function parseFlexibleDate(raw) {
    const text = String(raw || '').trim();
    if (!text) return null;

    let m = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
    if (m) return isValidIsoParts(+m[1], +m[2], +m[3]) ? toIsoDateString(+m[1], +m[2], +m[3]) : null;

    m = text.match(/^(\d{1,2})[-/.\s](\d{1,2})[-/.\s](\d{4})$/);
    if (m) return isValidIsoParts(+m[3], +m[2], +m[1]) ? toIsoDateString(+m[3], +m[2], +m[1]) : null;

    m = text.match(/^(\d{8})$/);
    if (m) {
      const s = m[1];
      const yFirst = +s.slice(0, 4);
      if (yFirst >= 1900 && yFirst <= 2199 && isValidIsoParts(yFirst, +s.slice(4, 6), +s.slice(6, 8))) {
        return toIsoDateString(yFirst, +s.slice(4, 6), +s.slice(6, 8));
      }
      return isValidIsoParts(+s.slice(4, 8), +s.slice(2, 4), +s.slice(0, 2))
        ? toIsoDateString(+s.slice(4, 8), +s.slice(2, 4), +s.slice(0, 2))
        : null;
    }

    m = text.match(/^(\d{1,2})\s+([a-zA-Z]+)[,\s]+(\d{4})$/);
    if (m) {
      const mo = MONTH_NAMES[m[2].toLowerCase()];
      if (mo && isValidIsoParts(+m[3], mo, +m[1])) return toIsoDateString(+m[3], mo, +m[1]);
    }

    m = text.match(/^([a-zA-Z]+)\s+(\d{1,2})[,\s]+(\d{4})$/);
    if (m) {
      const mo = MONTH_NAMES[m[1].toLowerCase()];
      if (mo && isValidIsoParts(+m[3], mo, +m[2])) return toIsoDateString(+m[3], mo, +m[2]);
    }

    return null;
  }

  function addMonthsToIso(baseIso, deltaMonths) {
    const parsed = parseFlexibleDate(baseIso) || getTodayIso();
    const [y0, m0, d0] = parsed.split('-').map(Number);
    const totalMonths = y0 * 12 + (m0 - 1) + deltaMonths;
    const nextYear = Math.floor(totalMonths / 12);
    const nextMonthZero = ((totalMonths % 12) + 12) % 12;
    const daysInNextMonth = new Date(Date.UTC(nextYear, nextMonthZero + 1, 0)).getUTCDate();
    return toIsoDateString(nextYear, nextMonthZero + 1, Math.min(d0, daysInNextMonth));
  }

  function setDateInputValue(inputEl, isoValue) {
    if (!inputEl) return;
    inputEl.value = isoValue || '';
    inputEl.dispatchEvent(new Event('input', { bubbles: true }));
    inputEl.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function diffIsoDays(fromIso, toIso) {
    const a = Date.parse(`${fromIso}T00:00:00Z`);
    const b = Date.parse(`${toIso}T00:00:00Z`);
    if (Number.isNaN(a) || Number.isNaN(b)) return null;
    return Math.round((b - a) / 86400000);
  }

  const calState = {
    popover: null,
    backdrop: null,
    activeInput: null,
    activeTrigger: null,
    activeRole: 'issue',
    activePairRefs: null,
    viewYear: new Date().getFullYear(),
    viewMonth: new Date().getMonth(),
  };

  function closeCalendarPopover() {
    if (calState.popover) calState.popover.hidden = true;
    if (calState.backdrop) calState.backdrop.classList.remove('is-open');
    calState.activeInput = null;
    calState.activeTrigger = null;
  }

  function ensureCalendarPopover() {
    if (calState.popover) return calState.popover;

    const backdrop = document.createElement('div');
    backdrop.className = 'doc-cal-backdrop';
    backdrop.addEventListener('click', closeCalendarPopover);

    const monthOptions = CALENDAR_MONTH_LABELS.map((label, i) => `<option value="${i}">${label}</option>`).join('');
    let yearOptions = '';
    for (let y = 1950; y <= 2050; y += 1) yearOptions += `<option value="${y}">${y}</option>`;

    const pop = document.createElement('div');
    pop.className = 'doc-cal-popover';
    pop.hidden = true;
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', 'Select date');
    pop.innerHTML = `
      <div class="doc-cal-header">
        <button type="button" class="doc-cal-nav-btn" data-cal-prev aria-label="Previous month">‹</button>
        <div class="doc-cal-selects">
          <select class="doc-cal-select doc-cal-select--month" data-cal-month aria-label="Month">${monthOptions}</select>
          <select class="doc-cal-select doc-cal-select--year" data-cal-year aria-label="Year">${yearOptions}</select>
        </div>
        <button type="button" class="doc-cal-nav-btn" data-cal-next aria-label="Next month">›</button>
      </div>
      <div class="doc-cal-type-row">
        <input type="text" class="doc-cal-type-input" data-cal-type placeholder="DD/MM/YYYY or 15 Aug 2030" aria-label="Type flexible date" />
        <span class="date-quick-parsed" data-cal-parsed>DD/MM</span>
        <button type="button" class="date-chip date-chip--accent" data-cal-apply>Set</button>
      </div>
      <div class="doc-cal-weekdays"><span>Su</span><span>Mo</span><span>Tu</span><span>We</span><span>Th</span><span>Fr</span><span>Sa</span></div>
      <div class="doc-cal-days" data-cal-days></div>
      <div class="doc-cal-footer" data-cal-footer></div>
    `;

    document.body.append(backdrop, pop);
    calState.backdrop = backdrop;
    calState.popover = pop;

    const monthSel = pop.querySelector('[data-cal-month]');
    const yearSel = pop.querySelector('[data-cal-year]');
    const typeInput = pop.querySelector('[data-cal-type]');
    const parsedLabel = pop.querySelector('[data-cal-parsed]');

    pop.querySelector('[data-cal-prev]').addEventListener('click', () => {
      calState.viewMonth -= 1;
      if (calState.viewMonth < 0) {
        calState.viewMonth = 11;
        calState.viewYear -= 1;
      }
      renderCalendarDays();
    });

    pop.querySelector('[data-cal-next]').addEventListener('click', () => {
      calState.viewMonth += 1;
      if (calState.viewMonth > 11) {
        calState.viewMonth = 0;
        calState.viewYear += 1;
      }
      renderCalendarDays();
    });

    monthSel.addEventListener('change', () => {
      calState.viewMonth = Number(monthSel.value);
      renderCalendarDays();
    });
    yearSel.addEventListener('change', () => {
      calState.viewYear = Number(yearSel.value);
      renderCalendarDays();
    });

    typeInput.addEventListener('input', () => {
      const iso = parseFlexibleDate(typeInput.value);
      if (iso) {
        parsedLabel.textContent = `→ ${iso}`;
        parsedLabel.classList.add('is-ready');
      } else {
        parsedLabel.textContent = typeInput.value.trim() ? '...' : 'DD/MM';
        parsedLabel.classList.remove('is-ready');
      }
    });

    function commitTyped() {
      const iso = parseFlexibleDate(typeInput.value);
      if (!iso) {
        showToast('Enter a valid date like 25/12/2030 or 15 Aug 2030.', 'warning');
        return;
      }
      setDateInputValue(calState.activeInput, iso);
      closeCalendarPopover();
    }

    pop.querySelector('[data-cal-apply]').addEventListener('click', commitTyped);
    typeInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        commitTyped();
      }
    });

    document.addEventListener('click', (e) => {
      const insideTrigger = calState.activeTrigger && calState.activeTrigger.contains(e.target);
      if (!pop.hidden && !pop.contains(e.target) && e.target !== calState.activeTrigger && !insideTrigger) {
        closeCalendarPopover();
      }
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !pop.hidden) closeCalendarPopover();
    });

    return pop;
  }

  function renderCalendarDays() {
    const pop = ensureCalendarPopover();
    const y = Math.min(2050, Math.max(1950, calState.viewYear));
    calState.viewYear = y;
    const m = calState.viewMonth;
    pop.querySelector('[data-cal-month]').value = String(m);
    pop.querySelector('[data-cal-year]').value = String(y);

    const todayIso = getTodayIso();
    const selectedIso = (calState.activeInput && calState.activeInput.value) || '';
    const firstWeekday = new Date(Date.UTC(y, m, 1)).getUTCDay();
    const daysInMonth = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    const prevMonthLast = new Date(Date.UTC(y, m, 0)).getUTCDate();

    const cells = [];
    for (let i = firstWeekday - 1; i >= 0; i -= 1) {
      const prevM = m === 0 ? 11 : m - 1;
      const prevY = m === 0 ? y - 1 : y;
      cells.push({ iso: toIsoDateString(prevY, prevM + 1, prevMonthLast - i), day: prevMonthLast - i, outside: true });
    }
    for (let d = 1; d <= daysInMonth; d += 1) {
      cells.push({ iso: toIsoDateString(y, m + 1, d), day: d, outside: false });
    }
    while (cells.length < 42) {
      const d = cells.length - (firstWeekday + daysInMonth) + 1;
      const nextM = m === 11 ? 0 : m + 1;
      const nextY = m === 11 ? y + 1 : y;
      cells.push({ iso: toIsoDateString(nextY, nextM + 1, d), day: d, outside: true });
    }

    const daysHost = pop.querySelector('[data-cal-days]');
    daysHost.innerHTML = cells
      .map((cell) => {
        let cls = 'doc-cal-day';
        if (cell.outside) cls += ' is-outside';
        if (cell.iso === todayIso) cls += ' is-today';
        if (cell.iso === selectedIso) cls += ' is-selected';
        return `<button type="button" class="${cls}" data-pick-iso="${cell.iso}">${cell.day}</button>`;
      })
      .join('');

    daysHost.querySelectorAll('[data-pick-iso]').forEach((btn) => {
      btn.addEventListener('click', () => {
        setDateInputValue(calState.activeInput, btn.getAttribute('data-pick-iso'));
        closeCalendarPopover();
      });
    });

    const presets =
      calState.activeRole === 'issue'
        ? [{ label: 'Today', months: 0, accent: true }, { label: '-1 Yr', months: -12 }, { label: '-5 Yr', months: -60 }]
        : [{ label: '+1 Yr', months: 12 }, { label: '+5 Yr', months: 60, accent: true }, { label: '+10 Yr', months: 120 }];

    const footerHost = pop.querySelector('[data-cal-footer]');
    const presetHtml = presets
      .map((p) => `<button type="button" class="date-chip ${p.accent ? 'date-chip--accent' : ''}" data-cal-preset="${p.months}">${p.label}</button>`)
      .join('');
    footerHost.innerHTML = `<div class="date-chip-row">${presetHtml}</div><button type="button" class="date-chip" data-cal-clear>Clear</button>`;

    footerHost.querySelectorAll('[data-cal-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const months = Number(btn.getAttribute('data-cal-preset'));
        const issueEl = calState.activePairRefs && calState.activePairRefs.issueEl;
        const base = calState.activeRole === 'expiry' && issueEl && issueEl.value ? issueEl.value : getTodayIso();
        setDateInputValue(calState.activeInput, addMonthsToIso(base, months));
        closeCalendarPopover();
      });
    });

    footerHost.querySelector('[data-cal-clear]').addEventListener('click', () => {
      setDateInputValue(calState.activeInput, '');
      closeCalendarPopover();
    });
  }

  function openCalendarPopover(inputEl, triggerEl, role, pairRefs) {
    const pop = ensureCalendarPopover();
    if (!pop.hidden && calState.activeInput === inputEl) {
      closeCalendarPopover();
      return;
    }

    calState.activeInput = inputEl;
    calState.activeTrigger = triggerEl;
    calState.activeRole = role;
    calState.activePairRefs = pairRefs;

    const currentIso = parseFlexibleDate(inputEl.value) || getTodayIso();
    const [y, m] = currentIso.split('-').map(Number);
    calState.viewYear = y;
    calState.viewMonth = m - 1;

    const typeInput = pop.querySelector('[data-cal-type]');
    const parsedLabel = pop.querySelector('[data-cal-parsed]');
    typeInput.value = '';
    parsedLabel.textContent = 'DD/MM';
    parsedLabel.classList.remove('is-ready');

    renderCalendarDays();
    pop.hidden = false;
    calState.backdrop.classList.add('is-open');

    const rect = (inputEl.closest('.date-input-shell') || inputEl).getBoundingClientRect();
    const popW = pop.offsetWidth || 316;
    const popH = pop.offsetHeight || 360;
    const left = Math.min(Math.max(12, rect.left), global.innerWidth - popW - 12);
    const spaceBelow = global.innerHeight - rect.bottom;
    const top =
      spaceBelow >= popH + 12 || spaceBelow >= rect.top
        ? Math.min(rect.bottom + 6, global.innerHeight - popH - 12)
        : Math.max(12, rect.top - popH - 6);

    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;
  }

  function attachDateFieldEnhancer(inputEl, role, pairRefs) {
    if (!inputEl || inputEl.dataset.dateEnhanced === 'true') return;
    inputEl.dataset.dateEnhanced = 'true';

    const shell = document.createElement('div');
    shell.className = 'date-input-shell';
    inputEl.parentNode.insertBefore(shell, inputEl);
    shell.appendChild(inputEl);

    const calBtn = document.createElement('button');
    calBtn.type = 'button';
    calBtn.className = 'date-input-cal-btn';
    calBtn.setAttribute('aria-label', 'Open DocuAlert calendar');
    calBtn.innerHTML = CAL_ICON_SVG;
    calBtn.addEventListener('click', (e) => {
      e.preventDefault();
      openCalendarPopover(inputEl, calBtn, role, pairRefs);
    });
    shell.appendChild(calBtn);

    const bar = document.createElement('div');
    bar.className = 'date-power-bar';
    const chipRow = document.createElement('div');
    chipRow.className = 'date-chip-row';

    if (role === 'issue') {
      const presets = [
        { label: 'Today', months: 0, accent: true },
        { label: '-1 Yr', months: -12 },
        { label: '-5 Yr', months: -60 },
      ];
      for (const preset of presets) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `date-chip ${preset.accent ? 'date-chip--accent' : ''}`;
        btn.textContent = preset.label;
        btn.addEventListener('click', () => setDateInputValue(inputEl, addMonthsToIso(getTodayIso(), preset.months)));
        chipRow.appendChild(btn);
      }
      const clearBtn = document.createElement('button');
      clearBtn.type = 'button';
      clearBtn.className = 'date-chip';
      clearBtn.textContent = 'Clear';
      clearBtn.addEventListener('click', () => setDateInputValue(inputEl, ''));
      chipRow.appendChild(clearBtn);
      bar.appendChild(chipRow);
    } else {
      const presets = [
        { label: '+6 Mo', months: 6 },
        { label: '+1 Yr', months: 12 },
        { label: '+2 Yr', months: 24 },
        { label: '+5 Yr', months: 60, accent: true },
        { label: '+10 Yr', months: 120 },
      ];
      for (const preset of presets) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `date-chip ${preset.accent ? 'date-chip--accent' : ''}`;
        btn.textContent = preset.label;
        btn.addEventListener('click', () => {
          const base = (pairRefs.issueEl && pairRefs.issueEl.value) || getTodayIso();
          setDateInputValue(inputEl, addMonthsToIso(base, preset.months));
        });
        chipRow.appendChild(btn);
      }
      const liveHint = document.createElement('span');
      liveHint.className = 'date-live-hint';
      pairRefs.liveHintEl = liveHint;
      bar.append(chipRow, liveHint);
    }

    inputEl.addEventListener('paste', (e) => {
      const iso = parseFlexibleDate(e.clipboardData && e.clipboardData.getData('text'));
      if (iso) {
        e.preventDefault();
        setDateInputValue(inputEl, iso);
      }
    });

    shell.insertAdjacentElement('afterend', bar);
  }

  function updatePairLiveHint(pairRefs) {
    const hintEl = pairRefs.liveHintEl;
    if (!hintEl || !pairRefs.expiryEl) return;

    const issueVal = pairRefs.issueEl ? pairRefs.issueEl.value : '';
    const expiryVal = pairRefs.expiryEl.value;
    hintEl.className = 'date-live-hint';

    if (!expiryVal) {
      hintEl.textContent = issueVal
        ? 'Tap +1 Yr, +5 Yr, or +10 Yr above to calculate from Issue Date'
        : 'Tap a validity preset or type DD/MM/YYYY for instant entry';
      return;
    }

    if (issueVal && expiryVal < issueVal) {
      hintEl.classList.add('is-error');
      hintEl.textContent = 'Expiry Date cannot be earlier than Issue Date';
      return;
    }

    const daysLeft = diffIsoDays(getTodayIso(), expiryVal);
    if (daysLeft === null) return;

    let statusText = '';
    if (daysLeft < 0) {
      hintEl.classList.add('is-expired');
      statusText = `Expired ${Math.abs(daysLeft)}d ago`;
    } else if (daysLeft === 0) {
      hintEl.classList.add('is-soon');
      statusText = 'Expires today';
    } else if (daysLeft <= 30) {
      hintEl.classList.add('is-soon');
      statusText = `Expiring soon • ${daysLeft}d left`;
    } else {
      hintEl.classList.add('is-valid');
      const yrs = daysLeft >= 365 ? ` (~${(daysLeft / 365.25).toFixed(1)} yrs)` : '';
      statusText = `Valid • ${daysLeft}d left${yrs}`;
    }

    if (issueVal) {
      const spanDays = diffIsoDays(issueVal, expiryVal);
      if (spanDays !== null && spanDays >= 0) {
        const spanYrs = (spanDays / 365.25).toFixed(1).replace(/\.0$/, '');
        statusText += spanDays >= 365 ? ` • ${spanYrs} yr validity` : ` • ${spanDays}d validity`;
      }
    }
    hintEl.textContent = statusText;
  }

  const registeredDatePairs = [];

  function refreshDatePowerBars(scopeEl) {
    for (const pairRefs of registeredDatePairs) {
      if (!scopeEl || (pairRefs.expiryEl && scopeEl.contains(pairRefs.expiryEl))) {
        updatePairLiveHint(pairRefs);
      }
    }
  }

  function initDatePowerBars() {
    const specs = [
      { issueId: 'doc-issue-date', expiryId: 'doc-expiry-date' },
      { issueId: 'edit-issue-date', expiryId: 'edit-expiry-date' },
      { issueId: 'gallery-renew-issue', expiryId: 'gallery-renew-expiry' },
      { issueId: 'renew-issue-date', expiryId: 'renew-expiry-date' },
    ];

    for (const { issueId, expiryId } of specs) {
      const issueEl = document.getElementById(issueId);
      const expiryEl = document.getElementById(expiryId);
      if (!expiryEl && !issueEl) continue;

      const pairRefs = { issueEl, expiryEl, liveHintEl: null };
      if (issueEl) {
        attachDateFieldEnhancer(issueEl, 'issue', pairRefs);
        issueEl.addEventListener('input', () => updatePairLiveHint(pairRefs));
        issueEl.addEventListener('change', () => updatePairLiveHint(pairRefs));
      }
      if (expiryEl) {
        attachDateFieldEnhancer(expiryEl, 'expiry', pairRefs);
        expiryEl.addEventListener('input', () => updatePairLiveHint(pairRefs));
        expiryEl.addEventListener('change', () => updatePairLiveHint(pairRefs));
      }

      registeredDatePairs.push(pairRefs);
      updatePairLiveHint(pairRefs);
    }
  }

  // --- Pagination Helpers ---
  function paginate(items, requestedPage = 1, pageSize = 5) {
    const list = Array.isArray(items) ? items : [];
    const size = Math.max(1, Number(pageSize) || 5);
    const totalItems = list.length;
    const totalPages = Math.max(1, Math.ceil(totalItems / size));
    const page = Math.min(Math.max(1, Number(requestedPage) || 1), totalPages);
    const startIdx = (page - 1) * size;
    const endIdx = Math.min(totalItems, startIdx + size);

    return {
      slice: list.slice(startIdx, endIdx),
      page,
      pageSize: size,
      totalItems,
      totalPages,
      start: totalItems === 0 ? 0 : startIdx + 1,
      end: endIdx,
    };
  }

  function buildPageNumbers(current, total) {
    if (total <= 7) {
      const all = [];
      for (let i = 1; i <= total; i += 1) all.push(i);
      return all;
    }
    const pages = [1];
    const left = Math.max(2, current - 1);
    const right = Math.min(total - 1, current + 1);
    if (left > 2) pages.push('...');
    for (let p = left; p <= right; p += 1) pages.push(p);
    if (right < total - 1) pages.push('...');
    pages.push(total);
    return pages;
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
    const pages = buildPageNumbers(meta.page, meta.totalPages);

    let sizeSelectorHtml = '';
    if (onPageSizeChange) {
      const opts = pageSizeOptions
        .map((sz) => `<option value="${sz}" ${sz === meta.pageSize ? 'selected' : ''}>${sz} / page</option>`)
        .join('');
      sizeSelectorHtml = `<select class="pagination-size-select" aria-label="Items per page">${opts}</select>`;
    }

    const pagesHtml = pages
      .map((p) => {
        if (p === '...') return '<span class="pagination-ellipsis" aria-hidden="true">…</span>';
        const activeCls = p === meta.page ? 'is-active' : '';
        const ariaCurr = p === meta.page ? 'aria-current="page"' : '';
        return `<button type="button" class="pagination-btn ${activeCls}" data-page="${p}" ${ariaCurr}>${p}</button>`;
      })
      .join('');

    containerEl.innerHTML = `
      <div class="pagination-info">Showing <strong>${meta.start}–${meta.end}</strong> of <strong>${meta.totalItems}</strong> ${escapeHtml(itemLabel)}</div>
      <div class="pagination-controls">
        ${sizeSelectorHtml}
        <button type="button" class="pagination-btn" data-page="${meta.page - 1}" ${meta.page <= 1 ? 'disabled' : ''} aria-label="Previous page">‹ Prev</button>
        <div class="pagination-pages">${pagesHtml}</div>
        <button type="button" class="pagination-btn" data-page="${meta.page + 1}" ${meta.page >= meta.totalPages ? 'disabled' : ''} aria-label="Next page">Next ›</button>
      </div>
    `;

    containerEl.querySelectorAll('[data-page]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.disabled || typeof onPageChange !== 'function') return;
        const target = Number(btn.getAttribute('data-page'));
        if (target >= 1 && target <= meta.totalPages && target !== meta.page) onPageChange(target);
      });
    });

    const sizeSelect = containerEl.querySelector('.pagination-size-select');
    if (sizeSelect && typeof onPageSizeChange === 'function') {
      sizeSelect.addEventListener('change', () => onPageSizeChange(Number(sizeSelect.value)));
    }
  }

  // --- Modal Helpers ---
  function openModal(modalId) {
    const backdrop = document.getElementById(modalId);
    if (!backdrop) return;
    backdrop.hidden = false;
    refreshDatePowerBars(backdrop);
    const focusable = backdrop.querySelector('input, select, button, textarea');
    if (focusable) focusable.focus();
  }

  function closeModal(modalId) {
    const backdrop = document.getElementById(modalId);
    if (backdrop) backdrop.hidden = true;
  }

  function bindModalClose(modalId) {
    const backdrop = document.getElementById(modalId);
    if (!backdrop) return;
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop || e.target.closest('[data-close-modal]')) closeModal(modalId);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !backdrop.hidden) closeModal(modalId);
    });
  }

  // --- Auth Guard, Sidebar Account & Mobile Bottom Navigation ---
  function getInitials(name) {
    const parts = String(name || 'U').trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return 'U';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  function renderSidebarAccount(user) {
    const footer = document.querySelector('.sidebar-footer');
    if (!footer || !user) return;

    let card = document.getElementById('sidebar-account-card');
    if (!card) {
      card = document.createElement('div');
      card.id = 'sidebar-account-card';
      card.className = 'sidebar-account-card';
      footer.prepend(card);
    }

    card.innerHTML = `
      <div class="sidebar-account-info">
        <div class="sidebar-avatar" aria-hidden="true">${escapeHtml(getInitials(user.name))}</div>
        <div class="sidebar-account-meta">
          <span class="sidebar-account-name">${escapeHtml(user.name)}</span>
          <span class="sidebar-account-email">${escapeHtml(user.email)}</span>
        </div>
      </div>
      <button type="button" class="sidebar-logout-btn" id="sidebar-logout-btn" title="Sign Out" aria-label="Sign Out">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><polyline points="16 17 21 12 16 7" /><line x1="21" y1="12" x2="9" y2="12" />
        </svg>
      </button>
    `;

    const logoutBtn = document.getElementById('sidebar-logout-btn');
    if (logoutBtn) {
      logoutBtn.addEventListener('click', async () => {
        logoutBtn.disabled = true;
        syncDesktopToken('');
        await global.DocuAlertAPI.logout();
        global.location.replace('login.html');
      });
    }
  }

  function enforceAuthGuard() {
    if (!global.DocuAlertAPI) return false;
    const token = global.DocuAlertAPI.getAuthToken();
    const currentFile = (global.location.pathname.split('/').pop() || 'index.html') + (global.location.search || '');

    if (!token) {
      syncDesktopToken('');
      global.location.replace(`login.html?next=${encodeURIComponent(currentFile)}`);
      return false;
    }

    syncDesktopToken(token);
    global.DocuAlertAPI.getCurrentUser()
      .then((user) => renderSidebarAccount(user))
      .catch(() => {
        syncDesktopToken('');
        global.DocuAlertAPI.clearAuthToken();
        global.location.replace(`login.html?next=${encodeURIComponent(currentFile)}`);
      });
    return true;
  }

  function renderMobileBottomNav(activeNavKey) {
    if (document.getElementById('mobile-bottom-nav')) return;

    const nav = document.createElement('nav');
    nav.id = 'mobile-bottom-nav';
    nav.className = 'mobile-bottom-nav';
    nav.setAttribute('aria-label', 'Mobile navigation');

    const items = [
      { key: 'dashboard', href: 'index.html', label: 'Home', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /></svg>' },
      { key: 'upload', href: 'upload.html', label: 'Upload', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="17 8 12 3 7 8" /><line x1="12" y1="3" x2="12" y2="15" /></svg>' },
      { key: 'gallery', href: 'gallery.html', label: 'Vault', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>' },
      { key: 'reminders', href: 'reminders.html', label: 'Alerts', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.73 21a2 2 0 0 1-3.46 0" /></svg>' },
      { key: 'settings', href: 'settings.html', label: 'Settings', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" /></svg>' },
    ];

    nav.innerHTML = items
      .map(
        (item) =>
          `<a href="${item.href}" class="mobile-nav-item ${item.key === activeNavKey ? 'is-active' : ''}">${item.icon}<span>${item.label}</span></a>`
      )
      .join('');

    document.body.appendChild(nav);
  }

  function initShell(activeNavKey) {
    if (global.DocuAlertTheme) global.DocuAlertTheme.initButton();
    initMobileDrawer();
    renderMobileBottomNav(activeNavKey);
    initDatePowerBars();

    if (!enforceAuthGuard()) return;

    initNotificationDrawer();
    refreshSidebarHealth();

    if (activeNavKey) {
      document.querySelectorAll('.nav-link[data-nav]').forEach((link) => {
        link.classList.toggle('is-active', link.getAttribute('data-nav') === activeNavKey);
      });
    }
  }

  global.DocuAlertUI = {
    escapeHtml,
    formatBytes,
    getTodayIso,
    loadStorageSummary,
    parseFlexibleDate,
    refreshDatePowerBars,
    paginate,
    renderPagination,
    initShell,
    showToast,
    formatCountdown,
    formatRelativeTime,
    renderStatusBadge,
    renderPriorityBadge,
    renderChannelChips,
    refreshNotificationsBell,
    openModal,
    closeModal,
    bindModalClose,
  };
})(window);
