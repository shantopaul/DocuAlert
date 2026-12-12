/**
 * Secure Gallery Page Script
 * Displays encrypted documents behind Privacy Shields, supports filtering/pagination,
 * decrypts scans in RAM into an image/PDF viewer, verifies Owner Vault PIN, edits, renews, and deletes.
 */
(function initGalleryPage(global) {
  'use strict';

  const API = global.DocuAlertAPI;
  const UI = global.DocuAlertUI;

  const state = {
    documents: [],
    vaultTotals: null,
    activeDoc: null,
    pendingDeleteId: null,
    pendingUnlockDocId: null,
    activeBlobUrl: null,
    page: 1,
    pageSize: 9,
  };

  function getStatusCardClass(status) {
    if (status === 'Expired') return 'doc-card--expired';
    if (status === 'Expiring Soon') return 'doc-card--soon';
    return 'doc-card--valid';
  }

  function revokeActiveBlob() {
    if (state.activeBlobUrl) {
      URL.revokeObjectURL(state.activeBlobUrl);
      state.activeBlobUrl = null;
    }
  }

  function updateGalleryHeroStats(docs, filters) {
    const isUnfiltered =
      !filters.q &&
      filters.status === 'All' &&
      filters.category === 'All' &&
      filters.priority === 'All' &&
      filters.sensitive === 'All';

    if (isUnfiltered || !state.vaultTotals) {
      let sensitive = 0;
      let soon = 0;
      let expired = 0;
      for (const d of docs) {
        if (d.isSensitive) sensitive += 1;
        if (d.status === 'Expiring Soon') soon += 1;
        if (d.status === 'Expired') expired += 1;
      }
      state.vaultTotals = { total: docs.length, sensitive, soon, expired };
    }

    const s = state.vaultTotals;
    const set = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = String(val);
    };
    set('gallery-stat-total', s.total);
    set('gallery-stat-sensitive', s.sensitive);
    set('gallery-stat-soon', s.soon);
    set('gallery-stat-expired', s.expired);
  }

  async function refreshGalleryStorageMeter() {
    const usedEl = document.getElementById('gallery-storage-used-text');
    if (!usedEl) return;

    try {
      const s = await UI.loadStorageSummary(state.documents);
      const pct = Math.max(0, Math.min(100, Number(s.usedPercent) || 0));
      usedEl.textContent = UI.formatBytes(s.usedBytes);

      const freeEl = document.getElementById('gallery-storage-free-text');
      const pctEl = document.getElementById('gallery-storage-pct');
      const fillEl = document.getElementById('gallery-storage-fill');
      const barEl = document.getElementById('gallery-storage-progressbar');
      if (freeEl) freeEl.textContent = `${UI.formatBytes(s.freeBytes)} available`;
      if (pctEl) pctEl.textContent = `${pct}%`;
      if (barEl) barEl.setAttribute('aria-valuenow', String(Math.round((s.usedBytes || 0) / (1024 * 1024))));
      if (fillEl) {
        fillEl.style.width = `${pct}%`;
        fillEl.classList.toggle('vault-storage-fill--warn', pct >= 75 && pct < 90);
        fillEl.classList.toggle('vault-storage-fill--danger', pct >= 90);
      }
    } catch (_) {
      // Non-blocking storage meter update
    }
  }

  function syncGalleryFilterControls() {
    const statusVal = document.getElementById('filter-status')?.value || 'All';
    document.querySelectorAll('#gallery-status-pills .gallery-status-pill').forEach((pill) => {
      const active = pill.getAttribute('data-status-pill') === statusVal;
      pill.classList.toggle('is-active', active);
      pill.setAttribute('aria-pressed', active ? 'true' : 'false');
    });

    const sensVal = document.getElementById('filter-sensitive')?.value || 'All';
    const sensBtn = document.getElementById('hero-sensitive-toggle-btn');
    if (sensBtn) {
      const onlySens = sensVal === 'true';
      sensBtn.setAttribute('aria-pressed', onlySens ? 'true' : 'false');
      sensBtn.textContent = onlySens ? 'Showing Sensitive Only' : 'Sensitive Only';
    }
  }

  function buildDocCardHtml(doc) {
    const sensitiveCls = doc.isSensitive ? 'doc-card-thumb--sensitive' : '';
    const shieldCaption = doc.isSensitive
      ? 'Sensitive • AES-256 Masked • Click to Decrypt'
      : 'AES-256 Encrypted in R2 • Click to Decrypt';
    const sensBadge = doc.isSensitive
      ? '<span class="badge badge-sensitive">Sensitive</span>'
      : '<span class="badge badge-neutral">Non-sensitive</span>';
    const sizeBadge = doc.fileSize
      ? `<span class="badge badge-neutral mono">${UI.escapeHtml(UI.formatBytes(doc.fileSize))}</span>`
      : '';
    const noteHtml = doc.connectionNote ? `<p class="doc-card-note">${UI.escapeHtml(doc.connectionNote)}</p>` : '';
    const countdown = UI.formatCountdown(doc.daysRemaining, doc.status);

    return `
      <article class="doc-card ${getStatusCardClass(doc.status)}">
        <div class="doc-card-thumb ${sensitiveCls}" data-open-viewer="${UI.escapeHtml(doc.id)}" role="button" tabindex="0">
          <div class="doc-card-shield" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
              <rect x="3" y="11" width="18" height="11" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" />
            </svg>
          </div>
          <span class="doc-card-thumb-caption">${shieldCaption}</span>
          ${sensBadge}
        </div>
        <div class="doc-card-body">
          <div style="display: flex; align-items: flex-start; justify-content: space-between; gap: 8px;">
            <h3 class="doc-card-title">${UI.escapeHtml(doc.name)}</h3>
            ${UI.renderStatusBadge(doc.status)}
          </div>
          <div class="doc-card-meta">${UI.escapeHtml(doc.documentType)} • ${UI.escapeHtml(doc.category)}</div>
          <div class="badge-row">
            ${UI.renderPriorityBadge(doc.priority)}
            <span class="badge badge-neutral mono">${UI.escapeHtml(doc.expiryDate || 'No Expiry')}</span>
            <span class="badge badge-neutral mono">${UI.escapeHtml(countdown)}</span>
            ${sizeBadge}
          </div>
          ${noteHtml}
        </div>
        <div class="doc-card-footer">
          <button type="button" class="btn doc-card-decrypt-btn btn-sm" data-open-viewer="${UI.escapeHtml(doc.id)}">Decrypt &amp; View</button>
          <div class="badge-row">
            <button type="button" class="btn btn-secondary btn-sm" data-edit-doc="${UI.escapeHtml(doc.id)}">Edit</button>
            <button type="button" class="btn btn-ghost btn-sm" data-delete-doc="${UI.escapeHtml(doc.id)}">Delete</button>
          </div>
        </div>
      </article>
    `;
  }

  function renderGallery() {
    const grid = document.getElementById('gallery-grid');
    const countEl = document.getElementById('gallery-result-count');
    const paginationEl = document.getElementById('gallery-pagination-bar');
    const docs = state.documents;

    countEl.textContent = `${docs.length} encrypted document${docs.length === 1 ? '' : 's'} in vault`;

    if (docs.length === 0) {
      if (paginationEl) {
        paginationEl.hidden = true;
        paginationEl.innerHTML = '';
      }
      grid.innerHTML = `
        <div class="panel" style="grid-column: 1 / -1;">
          <div class="empty-state">
            <div class="empty-state-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                <rect x="3" y="11" width="18" height="11" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" />
              </svg>
            </div>
            <h3>No documents found</h3>
            <p>Upload a document to store it encrypted with AES-256-GCM inside your private Cloudflare R2 vault, or adjust your filters.</p>
            <a href="upload.html" class="btn btn-primary btn-sm">Upload Document</a>
          </div>
        </div>
      `;
      return;
    }

    const meta = UI.paginate(docs, state.page, state.pageSize);
    state.page = meta.page;
    grid.innerHTML = meta.slice.map(buildDocCardHtml).join('');

    UI.renderPagination(paginationEl, meta, {
      alwaysShow: true,
      itemLabel: 'documents',
      pageSizeOptions: [6, 9, 18],
      onPageChange: (nextPage) => {
        state.page = nextPage;
        renderGallery();
        grid.scrollIntoView({ behavior: 'smooth', block: 'start' });
      },
      onPageSizeChange: (nextSize) => {
        state.pageSize = nextSize;
        state.page = 1;
        renderGallery();
      },
    });
  }

  async function loadGallery() {
    const filters = {
      q: document.getElementById('gallery-search').value.trim(),
      status: document.getElementById('filter-status').value,
      category: document.getElementById('filter-category').value,
      priority: document.getElementById('filter-priority').value,
      sensitive: document.getElementById('filter-sensitive').value,
    };
    syncGalleryFilterControls();

    try {
      state.documents = (await API.listDocuments(filters)) || [];
      updateGalleryHeroStats(state.documents, filters);
      renderGallery();
      refreshGalleryStorageMeter();
    } catch (err) {
      UI.showToast(err.message || 'Failed to load secure gallery.', 'error');
    }
  }

  function renderViewerMetadata(doc) {
    const badgesEl = document.getElementById('viewer-badges');
    if (badgesEl) {
      badgesEl.innerHTML = [
        UI.renderStatusBadge(doc.status),
        UI.renderPriorityBadge(doc.priority),
        doc.isSensitive ? '<span class="badge badge-sensitive">Sensitive Shield</span>' : '<span class="badge badge-neutral">Standard Vault</span>',
      ].join('');
    }

    const countdown = UI.formatCountdown(doc.daysRemaining, doc.status);
    const noteRow = doc.connectionNote
      ? `<div style="grid-column: 1 / -1;"><span>Connection / Note</span><strong>${UI.escapeHtml(doc.connectionNote)}</strong></div>`
      : '';
    document.getElementById('viewer-meta-grid').innerHTML = `
      <div><span>Document Type</span><strong>${UI.escapeHtml(doc.documentType)}</strong></div>
      <div><span>Category</span><strong>${UI.escapeHtml(doc.category)}</strong></div>
      <div><span>Countdown</span><strong class="mono">${UI.escapeHtml(countdown)}</strong></div>
      <div><span>Issue Date</span><strong class="mono">${UI.escapeHtml(doc.issueDate || '—')}</strong></div>
      <div><span>Expiry Date</span><strong class="mono">${UI.escapeHtml(doc.expiryDate || 'No Expiry')}</strong></div>
      <div><span>Storage Security</span><strong>AES-256-GCM • R2</strong></div>
      ${noteRow}
    `;
  }

  async function openViewerModal(docId) {
    let doc = state.documents.find((d) => d.id === docId);
    if (!doc) {
      try {
        doc = await API.getDocument(docId);
      } catch (err) {
        UI.showToast(err.message || 'Document not found.', 'error');
        return;
      }
    }

    state.activeDoc = doc;
    revokeActiveBlob();

    const dialog = document.getElementById('viewer-modal-dialog');
    const expandBtn = document.getElementById('viewer-expand-btn');
    if (dialog) dialog.classList.remove('is-expanded');
    if (expandBtn) {
      expandBtn.setAttribute('aria-pressed', 'false');
      expandBtn.textContent = 'Expand View';
    }

    document.getElementById('viewer-title').textContent = doc.name;
    document.getElementById('viewer-subtitle').textContent = `${doc.originalFileName || doc.documentType} • Decrypted in memory`;
    renderViewerMetadata(doc);

    const stage = document.getElementById('viewer-stage');
    const pdfBar = document.getElementById('viewer-pdf-bar');
    const openTabLink = document.getElementById('viewer-open-tab-link');
    const downloadLink = document.getElementById('viewer-download-link');

    stage.classList.remove('viewer-stage--pdf', 'viewer-stage--image');
    if (pdfBar) pdfBar.hidden = true;
    if (openTabLink) openTabLink.removeAttribute('href');
    downloadLink.hidden = true;
    stage.innerHTML = '<p class="panel-subtitle">Fetching ciphertext from Cloudflare R2 and decrypting via AES-256-GCM...</p>';

    UI.openModal('viewer-modal');

    try {
      const { blob, contentType } = await API.fetchDocumentFileBlob(doc.id);
      const url = URL.createObjectURL(blob);
      state.activeBlobUrl = url;
      stage.innerHTML = '';

      if (contentType.includes('pdf')) {
        stage.classList.add('viewer-stage--pdf');
        const frame = document.createElement('iframe');
        frame.src = `${url}#toolbar=1&navpanes=0&view=FitH`;
        frame.title = doc.name;
        stage.appendChild(frame);
        if (pdfBar && openTabLink) {
          openTabLink.href = url;
          pdfBar.hidden = false;
        }
      } else {
        stage.classList.add('viewer-stage--image');
        const img = document.createElement('img');
        img.src = url;
        img.alt = doc.name;
        img.title = 'Click to toggle 1:1 zoom';
        img.addEventListener('click', () => img.classList.toggle('is-zoomed'));
        stage.appendChild(img);
      }

      downloadLink.href = url;
      downloadLink.download = doc.originalFileName || `${doc.name}`;
      downloadLink.hidden = false;
    } catch (err) {
      if (err && err.code === 'VAULT_LOCKED') {
        UI.closeModal('viewer-modal');
        state.pendingUnlockDocId = doc.id;
        document.getElementById('vault-pin-input').value = '';
        UI.openModal('pin-modal');
        return;
      }
      stage.innerHTML = `<p class="panel-subtitle" style="color: var(--status-expired);">${UI.escapeHtml(err.message || 'Unable to decrypt document.')}</p>`;
    }
  }

  function openEditModal(docId) {
    const doc = state.documents.find((d) => d.id === docId) || state.activeDoc;
    if (!doc) return;

    document.getElementById('edit-doc-id').value = doc.id;
    document.getElementById('edit-name').value = doc.name || '';
    document.getElementById('edit-type').value = doc.documentType || 'Other';
    document.getElementById('edit-category').value = doc.category || 'Other';
    document.getElementById('edit-priority').value = doc.priority || 'Medium';
    document.getElementById('edit-sensitive').value = doc.isSensitive ? 'true' : 'false';
    document.getElementById('edit-issue-date').value = doc.issueDate || '';
    document.getElementById('edit-expiry-date').value = doc.expiryDate || '';
    document.getElementById('edit-reminder-needed').checked = Boolean(doc.reminderNeeded);
    document.getElementById('edit-note').value = doc.connectionNote || '';
    document.getElementById('edit-file').value = '';
    UI.openModal('edit-modal');
  }

  function openRenewModal(docId) {
    const doc = state.documents.find((d) => d.id === docId) || state.activeDoc;
    if (!doc) return;
    const today = UI.getTodayIso();

    document.getElementById('gallery-renew-id').value = doc.id;
    document.getElementById('gallery-renew-title').textContent = `Renew: ${doc.name}`;
    document.getElementById('gallery-renew-issue').value = today;
    document.getElementById('gallery-renew-expiry').value = '';
    document.getElementById('gallery-renew-expiry').min = today;
    document.getElementById('gallery-renew-file').value = '';
    UI.openModal('gallery-renew-modal');
  }

  function openDeleteModal(docId) {
    const doc = state.documents.find((d) => d.id === docId) || state.activeDoc;
    if (!doc) return;
    state.pendingDeleteId = doc.id;
    document.getElementById('delete-modal-msg').textContent =
      `Permanently delete "${doc.name}"? Its AES-256 encrypted file will also be removed from Cloudflare R2 along with any scheduled reminders.`;
    UI.openModal('delete-modal');
  }

  function bindEvents() {
    for (const id of ['viewer-modal', 'pin-modal', 'edit-modal', 'gallery-renew-modal', 'delete-modal']) {
      UI.bindModalClose(id);
    }

    document.getElementById('viewer-modal').addEventListener('click', (e) => {
      if (e.target.id === 'viewer-modal' || e.target.closest('[data-close-modal]')) revokeActiveBlob();
    });

    for (const id of ['filter-status', 'filter-category', 'filter-priority', 'filter-sensitive']) {
      document.getElementById(id).addEventListener('change', () => {
        state.page = 1;
        loadGallery();
      });
    }

    document.querySelectorAll('#gallery-status-pills .gallery-status-pill').forEach((pill) => {
      pill.addEventListener('click', () => {
        const statusSelect = document.getElementById('filter-status');
        if (!statusSelect) return;
        statusSelect.value = pill.getAttribute('data-status-pill') || 'All';
        state.page = 1;
        loadGallery();
      });
    });

    const heroSensitiveBtn = document.getElementById('hero-sensitive-toggle-btn');
    if (heroSensitiveBtn) {
      heroSensitiveBtn.addEventListener('click', () => {
        const sensSelect = document.getElementById('filter-sensitive');
        if (!sensSelect) return;
        sensSelect.value = sensSelect.value === 'true' ? 'All' : 'true';
        state.page = 1;
        loadGallery();
      });
    }

    let searchDebounce;
    document.getElementById('gallery-search').addEventListener('input', () => {
      clearTimeout(searchDebounce);
      searchDebounce = setTimeout(() => {
        state.page = 1;
        loadGallery();
      }, 180);
    });

    document.getElementById('reset-filters-btn').addEventListener('click', () => {
      document.getElementById('gallery-search').value = '';
      document.getElementById('filter-status').value = 'All';
      document.getElementById('filter-category').value = 'All';
      document.getElementById('filter-priority').value = 'All';
      document.getElementById('filter-sensitive').value = 'All';
      state.page = 1;
      loadGallery();
    });

    const grid = document.getElementById('gallery-grid');
    grid.addEventListener('click', (e) => {
      const openBtn = e.target.closest('[data-open-viewer]');
      if (openBtn) return openViewerModal(openBtn.getAttribute('data-open-viewer'));
      const editBtn = e.target.closest('[data-edit-doc]');
      if (editBtn) return openEditModal(editBtn.getAttribute('data-edit-doc'));
      const delBtn = e.target.closest('[data-delete-doc]');
      if (delBtn) openDeleteModal(delBtn.getAttribute('data-delete-doc'));
    });

    grid.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        const thumb = e.target.closest('[data-open-viewer]');
        if (thumb) {
          e.preventDefault();
          openViewerModal(thumb.getAttribute('data-open-viewer'));
        }
      }
    });

    const expandBtn = document.getElementById('viewer-expand-btn');
    if (expandBtn) {
      expandBtn.addEventListener('click', () => {
        const dialog = document.getElementById('viewer-modal-dialog');
        if (!dialog) return;
        const expanded = dialog.classList.toggle('is-expanded');
        expandBtn.setAttribute('aria-pressed', expanded ? 'true' : 'false');
        expandBtn.textContent = expanded ? 'Compact View' : 'Expand View';
      });
    }

    function wireViewerAction(btnId, openFn) {
      document.getElementById(btnId).addEventListener('click', () => {
        if (!state.activeDoc) return;
        UI.closeModal('viewer-modal');
        revokeActiveBlob();
        openFn(state.activeDoc.id);
      });
    }
    wireViewerAction('viewer-edit-btn', openEditModal);
    wireViewerAction('viewer-renew-btn', openRenewModal);
    wireViewerAction('viewer-delete-btn', openDeleteModal);

    document.getElementById('pin-unlock-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const pin = document.getElementById('vault-pin-input').value.trim();
      const btn = document.getElementById('pin-unlock-btn');
      btn.disabled = true;
      try {
        await API.unlockVault(pin);
        UI.closeModal('pin-modal');
        UI.showToast('Vault unlocked for this session.', 'success');
        if (state.pendingUnlockDocId) {
          const id = state.pendingUnlockDocId;
          state.pendingUnlockDocId = null;
          openViewerModal(id);
        }
      } catch (err) {
        UI.showToast(err.message || 'Incorrect Vault PIN.', 'error');
      } finally {
        btn.disabled = false;
      }
    });

    document.getElementById('edit-doc-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = document.getElementById('edit-doc-id').value;
      const saveBtn = document.getElementById('edit-save-btn');
      const fileInput = document.getElementById('edit-file');

      const fields = {
        name: document.getElementById('edit-name').value.trim(),
        documentType: document.getElementById('edit-type').value,
        category: document.getElementById('edit-category').value,
        priority: document.getElementById('edit-priority').value,
        isSensitive: document.getElementById('edit-sensitive').value === 'true',
        issueDate: document.getElementById('edit-issue-date').value,
        expiryDate: document.getElementById('edit-expiry-date').value,
        reminderNeeded: document.getElementById('edit-reminder-needed').checked,
        connectionNote: document.getElementById('edit-note').value.trim(),
      };

      saveBtn.disabled = true;
      try {
        let payload = fields;
        if (fileInput.files && fileInput.files[0]) {
          payload = new FormData();
          for (const [k, v] of Object.entries(fields)) payload.append(k, String(v));
          payload.append('file', fileInput.files[0]);
        }
        await API.updateDocument(id, payload);
        UI.closeModal('edit-modal');
        UI.showToast('Document updated cleanly.', 'success');
        await loadGallery();
      } catch (err) {
        UI.showToast(err.message || 'Update failed.', 'error');
      } finally {
        saveBtn.disabled = false;
      }
    });

    document.getElementById('gallery-renew-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = document.getElementById('gallery-renew-id').value;
      const issueDate = document.getElementById('gallery-renew-issue').value;
      const expiryDate = document.getElementById('gallery-renew-expiry').value;
      const fileInput = document.getElementById('gallery-renew-file');
      const btn = document.getElementById('gallery-renew-submit');

      btn.disabled = true;
      try {
        let payload;
        if (fileInput.files && fileInput.files[0]) {
          payload = new FormData();
          payload.append('expiryDate', expiryDate);
          if (issueDate) payload.append('issueDate', issueDate);
          payload.append('file', fileInput.files[0]);
        } else {
          payload = { expiryDate, issueDate: issueDate || undefined };
        }
        await API.renewDocument(id, payload);
        UI.closeModal('gallery-renew-modal');
        UI.showToast('Document renewed and marked Valid.', 'success');
        await loadGallery();
      } catch (err) {
        UI.showToast(err.message || 'Renewal failed.', 'error');
      } finally {
        btn.disabled = false;
      }
    });

    document.getElementById('confirm-delete-btn').addEventListener('click', async () => {
      if (!state.pendingDeleteId) return;
      const btn = document.getElementById('confirm-delete-btn');
      btn.disabled = true;
      try {
        await API.deleteDocument(state.pendingDeleteId);
        state.pendingDeleteId = null;
        UI.closeModal('delete-modal');
        UI.showToast('Document and encrypted R2 file permanently deleted.', 'success');
        await loadGallery();
      } catch (err) {
        UI.showToast(err.message || 'Delete failed.', 'error');
      } finally {
        btn.disabled = false;
      }
    });
  }

  document.addEventListener('DOMContentLoaded', async () => {
    UI.initShell('gallery');

    const params = new URLSearchParams(global.location.search);
    const initialCategory = params.get('category');
    if (initialCategory) {
      const catSelect = document.getElementById('filter-category');
      if ([...catSelect.options].some((o) => o.value === initialCategory)) catSelect.value = initialCategory;
    }

    bindEvents();
    await loadGallery();

    const initialDoc = params.get('doc');
    if (initialDoc) openViewerModal(initialDoc);
  });
})(window);
