/**
 * Shared DocuAlert UI Helpers & Shell Controller
 * Manages Theme Toggle, Mobile Drawer, Notification Bell, Health Pill, Toasts, Modals, and XSS-safe rendering.
 */
(function initDocuAlertUi(global) {
  'use strict';

  const THEME_STORAGE_KEY = 'docualert_theme';

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  const SUN_ICON_SVG =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4" /><path d="M12 2v2" /><path d="M12 20v2" /><path d="M4.93 4.93l1.41 1.41" /><path d="M17.66 17.66l1.41 1.41" /><path d="M2 12h2" /><path d="M20 12h2" /><path d="M6.34 17.66l-1.41 1.41" /><path d="M19.07 4.93l-1.41 1.41" /></svg>';

  const MOON_ICON_SVG =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" /></svg>';

  function syncThemeButton(theme) {
    const toggleBtn = document.getElementById('theme-toggle-btn');
    if (!toggleBtn) return;
    const isDark = theme === 'dark';
    toggleBtn.innerHTML = isDark ? SUN_ICON_SVG : MOON_ICON_SVG;
    toggleBtn.setAttribute(
      'aria-label',
      isDark ? 'Switch to light theme' : 'Switch to dark theme'
    );
    toggleBtn.setAttribute(
      'title',
      isDark ? 'Switch to Light mode' : 'Switch to Dark mode'
    );
  }

  function applyTheme(theme, persist = true) {
    const resolved = theme === 'dark' ? 'dark' : 'light';
    const root = document.documentElement;
    const isChanging = root.getAttribute('data-theme') !== resolved;

    if (isChanging) {
      root.classList.add('theme-switching');
      root.setAttribute('data-theme', resolved);
      root.style.colorScheme = resolved;
      // Force single atomic repaint before restoring interactive transitions
      void root.offsetHeight;
      global.requestAnimationFrame(() => {
        root.classList.remove('theme-switching');
      });
    } else {
      root.style.colorScheme = resolved;
    }

    if (persist) {
      try {
        global.localStorage.setItem(THEME_STORAGE_KEY, resolved);
      } catch (_) {
        // Ignore storage errors
      }
    }

    syncThemeButton(resolved);
  }

  function initTheme() {
    const current =
      document.documentElement.getAttribute('data-theme') === 'dark'
        ? 'dark'
        : 'light';
    syncThemeButton(current);

    const toggleBtn = document.getElementById('theme-toggle-btn');
    if (toggleBtn) {
      toggleBtn.addEventListener('click', () => {
        const active = document.documentElement.getAttribute('data-theme');
        applyTheme(active === 'dark' ? 'light' : 'dark', true);
      });
    }

    global.addEventListener('storage', (e) => {
      if (e.key === THEME_STORAGE_KEY && (e.newValue === 'dark' || e.newValue === 'light')) {
        applyTheme(e.newValue, false);
      }
    });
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

    toggle.addEventListener('click', () => {
      setOpen(!sidebar.classList.contains('is-open'));
    });

    backdrop.addEventListener('click', () => setOpen(false));

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && sidebar.classList.contains('is-open')) {
        setOpen(false);
      }
    });
  }

  function ensureToastContainer() {
    let container = document.getElementById('toast-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'toast-container';
      container.className = 'toast-container';
      container.setAttribute('aria-live', 'polite');
      document.body.appendChild(container);
    }
    return container;
  }

  function showToast(message, type = 'info', durationMs = 4200) {
    const container = ensureToastContainer();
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
      global.setTimeout(() => {
        toast.remove();
      }, durationMs);
    }
  }

  function formatCountdown(daysRemaining, status) {
    if (typeof daysRemaining !== 'number') {
      return 'No Expiry';
    }
    if (daysRemaining < 0) {
      const overdue = Math.abs(daysRemaining);
      return `Expired ${overdue}d ago`;
    }
    if (daysRemaining === 0) {
      return 'Expires Today';
    }
    if (status === 'Expiring Soon') {
      return `${daysRemaining}d left`;
    }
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
    const days = Math.floor(hours / 24);
    return `${days}d ago`;
  }

  function renderStatusBadge(status) {
    const safe = escapeHtml(status || 'Valid');
    if (status === 'Expired') {
      return `<span class="badge badge-expired">${safe}</span>`;
    }
    if (status === 'Expiring Soon') {
      return `<span class="badge badge-soon">${safe}</span>`;
    }
    return `<span class="badge badge-valid">${safe}</span>`;
  }

  function renderPriorityBadge(priority) {
    const safe = escapeHtml(priority || 'Medium');
    const cls =
      priority === 'High'
        ? 'badge-high'
        : priority === 'Low'
          ? 'badge-low'
          : 'badge-medium';
    return `<span class="badge ${cls}">${safe}</span>`;
  }

  function renderChannelChips(channels) {
    if (!channels) return '';
    const chips = [];

    if (channels.inApp?.status === 'sent') {
      chips.push('<span class="channel-chip channel-chip--sent">In-App ✓</span>');
    }
    if (channels.desktop?.status === 'delivered') {
      chips.push('<span class="channel-chip channel-chip--sent">Desktop ✓</span>');
    } else if (channels.desktop?.status === 'queued') {
      chips.push('<span class="channel-chip">Desktop Queued</span>');
    }
    if (channels.email?.status === 'sent') {
      chips.push('<span class="channel-chip channel-chip--sent">Email ✓</span>');
    } else if (channels.email?.status === 'failed') {
      chips.push('<span class="channel-chip channel-chip--failed">Email Failed</span>');
    } else if (channels.email?.status === 'skipped') {
      chips.push('<span class="channel-chip">Email Pending Setup</span>');
    }

    if (channels.sms?.status === 'sent') {
      chips.push('<span class="channel-chip channel-chip--sms">SMS Sent ✓</span>');
    } else if (channels.sms?.status === 'demo_logged') {
      chips.push('<span class="channel-chip channel-chip--demo">SMS Demo Logged</span>');
    } else if (channels.sms?.status === 'failed') {
      chips.push('<span class="channel-chip channel-chip--failed">SMS Failed</span>');
    }

    return chips.join('');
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
        listEl.innerHTML = `
          <div class="empty-state" style="padding: 28px 16px;">
            <p>No expiry notifications yet. Run a reminder check or upload an expiring document.</p>
          </div>
        `;
        return;
      }

      listEl.innerHTML = items
        .slice(0, 15)
        .map(
          (n) => `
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
            ${
              !n.read
                ? `<div><button type="button" class="btn btn-ghost btn-sm" data-mark-read="${escapeHtml(n.id)}">Mark read</button></div>`
                : ''
            }
          </div>
        `
        )
        .join('');
    } catch (_) {
      // Non-blocking bell refresh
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
      if (willOpen) {
        refreshNotificationsBell();
      }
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
        const id = btn.getAttribute('data-mark-read');
        try {
          await global.DocuAlertAPI.markNotificationRead(id);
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

  function openModal(modalId) {
    const backdrop = document.getElementById(modalId);
    if (!backdrop) return;
    backdrop.hidden = false;
    const focusable = backdrop.querySelector('input, select, button, textarea');
    if (focusable) focusable.focus();
  }

  function closeModal(modalId) {
    const backdrop = document.getElementById(modalId);
    if (backdrop) {
      backdrop.hidden = true;
    }
  }

  function bindModalClose(modalId) {
    const backdrop = document.getElementById(modalId);
    if (!backdrop) return;

    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop || e.target.closest('[data-close-modal]')) {
        closeModal(modalId);
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !backdrop.hidden) {
        closeModal(modalId);
      }
    });
  }

  function getInitials(name) {
    const parts = String(name || 'U')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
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
          <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
          <polyline points="16 17 21 12 16 7" />
          <line x1="21" y1="12" x2="9" y2="12" />
        </svg>
      </button>
    `;

    const logoutBtn = document.getElementById('sidebar-logout-btn');
    if (logoutBtn) {
      logoutBtn.addEventListener('click', async () => {
        logoutBtn.disabled = true;
        await global.DocuAlertAPI.logout();
        global.location.replace('login.html');
      });
    }
  }

  function enforceAuthGuard() {
    if (!global.DocuAlertAPI) return false;
    const token = global.DocuAlertAPI.getAuthToken();
    const currentFile =
      (global.location.pathname.split('/').pop() || 'index.html') +
      (global.location.search || '');

    if (!token) {
      global.location.replace(
        `login.html?next=${encodeURIComponent(currentFile)}`
      );
      return false;
    }

    global.DocuAlertAPI.getCurrentUser()
      .then((user) => {
        renderSidebarAccount(user);
      })
      .catch(() => {
        global.DocuAlertAPI.clearAuthToken();
        global.location.replace(
          `login.html?next=${encodeURIComponent(currentFile)}`
        );
      });

    return true;
  }

  function initShell(activeNavKey) {
    initTheme();
    initMobileDrawer();

    if (!enforceAuthGuard()) {
      return;
    }

    initNotificationDrawer();
    refreshSidebarHealth();

    if (activeNavKey) {
      document.querySelectorAll('.nav-link[data-nav]').forEach((link) => {
        link.classList.toggle(
          'is-active',
          link.getAttribute('data-nav') === activeNavKey
        );
      });
    }
  }

  global.DocuAlertUI = {
    escapeHtml,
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
