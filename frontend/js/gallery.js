/**
 * Secure Gallery Page Script
 * Displays encrypted documents behind Privacy Shields, filters/paginates results,
 * decrypts scans in RAM into an image/PDF viewer, edits, renews, and deletes.
 */
(function initGalleryPage(global) {
  'use strict';

  const API = global.DocuAlertAPI;
  const UI = global.DocuAlertUI;
  const state = { documents: [], vaultTotals: null, activeDoc: null, pendingDeleteId: null, activeBlobUrl: null, page: 1, pageSize: 9 };

  function revokeActiveBlob() {
    if (state.activeBlobUrl) {
      URL.revokeObjectURL(state.activeBlobUrl);
      state.activeBlobUrl = null;
    }
  }

  function updateHeroAndFilterUi(docs, filters) {
    if ((!filters.q && filters.status === 'All' && filters.category === 'All' && filters.priority === 'All' && filters.sensitive === 'All') || !state.vaultTotals) {
      state.vaultTotals = {
        total: docs.length,
        sensitive: docs.filter((d) => d.isSensitive).length,
        soon: docs.filter((d) => d.status === 'Expiring Soon').length,
        expired: docs.filter((d) => d.status === 'Expired').length,
      };
    }
    const s = state.vaultTotals;
    for (const [id, val] of [['gallery-stat-total', s.total], ['gallery-stat-sensitive', s.sensitive], ['gallery-stat-soon', s.soon], ['gallery-stat-expired', s.expired]]) {
      const el = document.getElementById(id);
      if (el) el.textContent = String(val);
    }

    const statusVal = document.getElementById('filter-status')?.value || 'All';
    document.querySelectorAll('#gallery-status-pills .gallery-status-pill').forEach((p) => {
      const active = p.getAttribute('data-status-pill') === statusVal;
      p.classList.toggle('is-active', active);
      p.setAttribute('aria-pressed', active ? 'true' : 'false');
    });

    const sensBtn = document.getElementById('hero-sensitive-toggle-btn');
    if (sensBtn) {
      const onlySens = document.getElementById('filter-sensitive')?.value === 'true';
      sensBtn.setAttribute('aria-pressed', onlySens ? 'true' : 'false');
      sensBtn.textContent = onlySens ? 'Showing Sensitive Only' : 'Sensitive Only';
    }
  }

  function renderGallery() {
    const grid = document.getElementById('gallery-grid');
    const paginationEl = document.getElementById('gallery-pagination-bar');
    const docs = state.documents;
    document.getElementById('gallery-result-count').textContent = `${docs.length} encrypted document${docs.length === 1 ? '' : 's'} in vault`;

    if (docs.length === 0) {
      if (paginationEl) { paginationEl.hidden = true; paginationEl.innerHTML = ''; }
      grid.innerHTML = `<div class="panel" style="grid-column:1/-1"><div class="empty-state"><h3>No documents found</h3>
        <p>Upload a document to store it encrypted with AES-256-GCM inside your private Cloudflare R2 vault, or adjust your filters.</p>
        <a href="upload.html" class="btn btn-primary btn-sm">Upload Document</a></div></div>`;
      return;
    }

    const meta = UI.paginate(docs, state.page, state.pageSize);
    state.page = meta.page;
    grid.innerHTML = meta.slice.map((doc) => {
      const cardCls = doc.status === 'Expired' ? 'doc-card--expired' : doc.status === 'Expiring Soon' ? 'doc-card--soon' : 'doc-card--valid';
      const sensBadge = doc.isSensitive ? '<span class="badge badge-sensitive">Sensitive</span>' : '<span class="badge badge-neutral">Non-sensitive</span>';
      const sizeBadge = doc.fileSize ? `<span class="badge badge-neutral mono">${UI.escapeHtml(UI.formatBytes(doc.fileSize))}</span>` : '';
      return `<article class="doc-card ${cardCls}">
        <div class="doc-card-thumb ${doc.isSensitive ? 'doc-card-thumb--sensitive' : ''}" data-open-viewer="${UI.escapeHtml(doc.id)}" role="button" tabindex="0">
          <div class="doc-card-shield" aria-hidden="true"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg></div>
          <span class="doc-card-thumb-caption">${doc.isSensitive ? 'Sensitive • AES-256 Masked • Click to Decrypt' : 'AES-256 Encrypted in R2 • Click to Decrypt'}</span>
          ${sensBadge}
        </div>
        <div class="doc-card-body">
          <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px"><h3 class="doc-card-title">${UI.escapeHtml(doc.name)}</h3>${UI.renderStatusBadge(doc.status)}</div>
          <div class="doc-card-meta">${UI.escapeHtml(doc.documentType)} • ${UI.escapeHtml(doc.category)}</div>
          <div class="badge-row">${UI.renderPriorityBadge(doc.priority)}<span class="badge badge-neutral mono">${UI.escapeHtml(doc.expiryDate || 'No Expiry')}</span><span class="badge badge-neutral mono">${UI.escapeHtml(UI.formatCountdown(doc.daysRemaining, doc.status))}</span>${sizeBadge}</div>
          ${doc.connectionNote ? `<p class="doc-card-note">${UI.escapeHtml(doc.connectionNote)}</p>` : ''}
        </div>
        <div class="doc-card-footer">
          <button type="button" class="btn doc-card-decrypt-btn btn-sm" data-open-viewer="${UI.escapeHtml(doc.id)}">Decrypt &amp; View</button>
          <div class="badge-row"><button type="button" class="btn btn-secondary btn-sm" data-edit-doc="${UI.escapeHtml(doc.id)}">Edit</button><button type="button" class="btn btn-ghost btn-sm" data-delete-doc="${UI.escapeHtml(doc.id)}">Delete</button></div>
        </div>
      </article>`;
    }).join('');

    UI.renderPagination(paginationEl, meta, {
      alwaysShow: true, itemLabel: 'documents', pageSizeOptions: [6, 9, 18],
      onPageChange: (p) => { state.page = p; renderGallery(); grid.scrollIntoView({ behavior: 'smooth', block: 'start' }); },
      onPageSizeChange: (sz) => { state.pageSize = sz; state.page = 1; renderGallery(); },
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
    try {
      state.documents = (await API.listDocuments(filters)) || [];
      updateHeroAndFilterUi(state.documents, filters);
      renderGallery();
      UI.loadStorageSummary(state.documents).then((s) => UI.applyStorageMeterUi(s, {
        used: 'gallery-storage-used-text', free: 'gallery-storage-free-text', pct: 'gallery-storage-pct', fill: 'gallery-storage-fill', bar: 'gallery-storage-progressbar',
      })).catch(() => {});
    } catch (err) {
      UI.showToast(err.message || 'Failed to load secure gallery.', 'error');
    }
  }

  async function openViewerModal(docId) {
    let doc = state.documents.find((d) => d.id === docId);
    if (!doc) {
      try { doc = await API.getDocument(docId); }
      catch (err) { return UI.showToast(err.message || 'Document not found.', 'error'); }
    }
    state.activeDoc = doc;
    revokeActiveBlob();

    const dialog = document.getElementById('viewer-modal-dialog');
    const expandBtn = document.getElementById('viewer-expand-btn');
    if (dialog) dialog.classList.remove('is-expanded');
    if (expandBtn) { expandBtn.setAttribute('aria-pressed', 'false'); expandBtn.textContent = 'Expand View'; }

    document.getElementById('viewer-title').textContent = doc.name;
    document.getElementById('viewer-subtitle').textContent = `${doc.originalFileName || doc.documentType} • Decrypted in memory`;
    document.getElementById('viewer-badges').innerHTML = [
      UI.renderStatusBadge(doc.status), UI.renderPriorityBadge(doc.priority),
      doc.isSensitive ? '<span class="badge badge-sensitive">Sensitive Shield</span>' : '<span class="badge badge-neutral">Standard Vault</span>',
    ].join('');

    document.getElementById('viewer-meta-grid').innerHTML = `
      <div><span>Document Type</span><strong>${UI.escapeHtml(doc.documentType)}</strong></div>
      <div><span>Category</span><strong>${UI.escapeHtml(doc.category)}</strong></div>
      <div><span>Countdown</span><strong class="mono">${UI.escapeHtml(UI.formatCountdown(doc.daysRemaining, doc.status))}</strong></div>
      <div><span>Issue Date</span><strong class="mono">${UI.escapeHtml(doc.issueDate || '—')}</strong></div>
      <div><span>Expiry Date</span><strong class="mono">${UI.escapeHtml(doc.expiryDate || 'No Expiry')}</strong></div>
      <div><span>Storage Security</span><strong>AES-256-GCM • R2</strong></div>
      ${doc.connectionNote ? `<div style="grid-column:1/-1"><span>Connection / Note</span><strong>${UI.escapeHtml(doc.connectionNote)}</strong></div>` : ''}`;

    const stage = document.getElementById('viewer-stage');
    const pdfBar = document.getElementById('viewer-pdf-bar');
    const openTab = document.getElementById('viewer-open-tab-link');
    const dlLink = document.getElementById('viewer-download-link');
    stage.classList.remove('viewer-stage--pdf', 'viewer-stage--image');
    if (pdfBar) pdfBar.hidden = true;
    openTab?.removeAttribute('href');
    dlLink.hidden = true;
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
        if (pdfBar && openTab) { openTab.href = url; pdfBar.hidden = false; }
      } else {
        stage.classList.add('viewer-stage--image');
        const img = document.createElement('img');
        img.src = url;
        img.alt = doc.name;
        img.title = 'Click to toggle 1:1 zoom';
        img.addEventListener('click', () => img.classList.toggle('is-zoomed'));
        stage.appendChild(img);
      }
      dlLink.href = url;
      dlLink.download = doc.originalFileName || doc.name;
      dlLink.hidden = false;
    } catch (err) {
      stage.innerHTML = `<p class="panel-subtitle" style="color:var(--status-expired)">${UI.escapeHtml(err.message || 'Unable to decrypt document.')}</p>`;
    }
  }

  function findDoc(id) {
    return state.documents.find((d) => d.id === id) || state.activeDoc;
  }

  function openEditModal(id) {
    const doc = findDoc(id);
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

  function openRenewModal(id) {
    const doc = findDoc(id);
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

  function openDeleteModal(id) {
    const doc = findDoc(id);
    if (!doc) return;
    state.pendingDeleteId = doc.id;
    document.getElementById('delete-modal-msg').textContent = `Permanently delete "${doc.name}"? Its AES-256 encrypted file will also be removed from Cloudflare R2 along with any scheduled reminders.`;
    UI.openModal('delete-modal');
  }

  function bindEvents() {
    ['viewer-modal', 'edit-modal', 'gallery-renew-modal', 'delete-modal'].forEach(UI.bindModalClose);
    document.getElementById('viewer-modal').addEventListener('click', (e) => {
      if (e.target.id === 'viewer-modal' || e.target.closest('[data-close-modal]')) revokeActiveBlob();
    });

    ['filter-status', 'filter-category', 'filter-priority', 'filter-sensitive'].forEach((id) => {
      document.getElementById(id).addEventListener('change', () => { state.page = 1; loadGallery(); });
    });
    document.querySelectorAll('#gallery-status-pills .gallery-status-pill').forEach((p) => {
      p.addEventListener('click', () => { document.getElementById('filter-status').value = p.getAttribute('data-status-pill') || 'All'; state.page = 1; loadGallery(); });
    });
    document.getElementById('hero-sensitive-toggle-btn')?.addEventListener('click', () => {
      const sel = document.getElementById('filter-sensitive');
      sel.value = sel.value === 'true' ? 'All' : 'true';
      state.page = 1;
      loadGallery();
    });

    let timer;
    document.getElementById('gallery-search').addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(() => { state.page = 1; loadGallery(); }, 180);
    });
    document.getElementById('reset-filters-btn').addEventListener('click', () => {
      ['gallery-search', 'filter-status', 'filter-category', 'filter-priority', 'filter-sensitive'].forEach((id, i) => {
        document.getElementById(id).value = i === 0 ? '' : 'All';
      });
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
      const thumb = (e.key === 'Enter' || e.key === ' ') && e.target.closest('[data-open-viewer]');
      if (thumb) { e.preventDefault(); openViewerModal(thumb.getAttribute('data-open-viewer')); }
    });

    document.getElementById('viewer-expand-btn')?.addEventListener('click', () => {
      const d = document.getElementById('viewer-modal-dialog');
      const expanded = d.classList.toggle('is-expanded');
      document.getElementById('viewer-expand-btn').textContent = expanded ? 'Compact View' : 'Expand View';
    });

    [['viewer-edit-btn', openEditModal], ['viewer-renew-btn', openRenewModal], ['viewer-delete-btn', openDeleteModal]].forEach(([btnId, fn]) => {
      document.getElementById(btnId).addEventListener('click', () => {
        if (!state.activeDoc) return;
        UI.closeModal('viewer-modal');
        revokeActiveBlob();
        fn(state.activeDoc.id);
      });
    });

    document.getElementById('edit-doc-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const saveBtn = document.getElementById('edit-save-btn');
      const file = document.getElementById('edit-file').files?.[0];
      const fields = {
        name: document.getElementById('edit-name').value.trim(), documentType: document.getElementById('edit-type').value,
        category: document.getElementById('edit-category').value, priority: document.getElementById('edit-priority').value,
        isSensitive: document.getElementById('edit-sensitive').value === 'true', issueDate: document.getElementById('edit-issue-date').value,
        expiryDate: document.getElementById('edit-expiry-date').value, reminderNeeded: document.getElementById('edit-reminder-needed').checked,
        connectionNote: document.getElementById('edit-note').value.trim(),
      };
      let payload = fields;
      if (file) {
        payload = new FormData();
        Object.entries(fields).forEach(([k, v]) => payload.append(k, String(v)));
        payload.append('file', file);
      }
      saveBtn.disabled = true;
      try {
        await API.updateDocument(document.getElementById('edit-doc-id').value, payload);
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
      const btn = document.getElementById('gallery-renew-submit');
      btn.disabled = true;
      try {
        const payload = UI.buildRenewPayload({
          expiryDate: document.getElementById('gallery-renew-expiry').value,
          issueDate: document.getElementById('gallery-renew-issue').value,
          file: document.getElementById('gallery-renew-file').files?.[0],
        });
        await API.renewDocument(document.getElementById('gallery-renew-id').value, payload);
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
    const cat = params.get('category');
    if (cat) {
      const sel = document.getElementById('filter-category');
      if ([...sel.options].some((o) => o.value === cat)) sel.value = cat;
    }
    bindEvents();
    await loadGallery();
    if (params.get('doc')) openViewerModal(params.get('doc'));
  });
})(window);
