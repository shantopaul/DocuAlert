/**
 * Guided Upload Page Script
 * Validates 20 MB file limit & 200 MB quota, applies smart presets per document type,
 * previews images/PDFs safely in memory, and uploads via FormData.
 */
(function initUploadPage(global) {
  'use strict';

  const API = global.DocuAlertAPI;
  const UI = global.DocuAlertUI;
  const MAX_BYTES = 20 * 1024 * 1024;
  const ALLOWED = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
  const PLACEHOLDERS = {
    Passport: 'e.g., Personal e-Passport (BD)', NID: 'e.g., National ID Smart Card',
    'Driving License': 'e.g., Smart Driving License', 'Birth Certificate': 'e.g., Digital Birth Registration Certificate',
    Certificate: 'e.g., University / Board Academic Certificate', 'Trade License': 'e.g., City Corporation Trade License 2026',
    'Vehicle Document': 'e.g., Vehicle Registration / Tax Token', Other: 'e.g., Insurance Policy, Lease Agreement, Tax Return',
  };

  let selectedFile = null;
  let previewUrl = null;
  let priorityEdited = false;
  let lastSuggestion = null;
  let storageSummary = null;

  function updateStepper() {
    const s1 = document.getElementById('upload-step-1');
    const s2 = document.getElementById('upload-step-2');
    const s3 = document.getElementById('upload-step-3');
    if (!s1 || !s2 || !s3) return;
    const hasFile = Boolean(selectedFile);
    const remYes = document.querySelector('input[name="reminderNeeded"]:checked')?.value === 'true';
    const done = Boolean(document.getElementById('doc-name')?.value.trim()) && (!remYes || Boolean(document.getElementById('doc-expiry-date')?.value));
    s1.classList.toggle('is-done', hasFile); s1.classList.toggle('is-active', !hasFile);
    s2.classList.toggle('is-done', hasFile && done); s2.classList.toggle('is-active', hasFile && !done);
    s3.classList.toggle('is-done', hasFile && done); s3.classList.toggle('is-active', hasFile && done);
  }

  function clearFile() {
    selectedFile = null;
    if (previewUrl) { URL.revokeObjectURL(previewUrl); previewUrl = null; }
    document.getElementById('upload-file-input').value = '';
    document.getElementById('upload-dropzone')?.classList.remove('is-has-file');
    const hd = document.getElementById('dropzone-heading');
    if (hd) hd.textContent = 'Drop document image or PDF here';
    document.getElementById('file-preview-box').hidden = true;
    const img = document.getElementById('file-preview-img');
    img.hidden = true; img.removeAttribute('src');
    document.getElementById('file-preview-pdf').hidden = true;
    updateStepper();
  }

  function selectFile(file) {
    if (!file) return clearFile();
    if (!ALLOWED.includes(file.type)) { UI.showToast('Only JPG, PNG, WebP, and PDF files are allowed.', 'error'); return clearFile(); }
    if (file.size > MAX_BYTES) { UI.showToast('File exceeds the 20 MB per-file size limit.', 'error'); return clearFile(); }
    if (storageSummary && file.size > storageSummary.freeBytes) {
      UI.showToast(`Not enough free storage (${UI.formatBytes(storageSummary.freeBytes)} free of 200 MB).`, 'warning');
      return clearFile();
    }
    if (previewUrl) { URL.revokeObjectURL(previewUrl); previewUrl = null; }
    selectedFile = file;

    document.getElementById('upload-dropzone')?.classList.add('is-has-file');
    const hd = document.getElementById('dropzone-heading');
    if (hd) hd.textContent = 'File ready — drop another to replace';
    document.getElementById('file-preview-box').hidden = false;
    document.getElementById('file-preview-name').textContent = `${file.name} (${UI.formatBytes(file.size)})`;

    const img = document.getElementById('file-preview-img');
    const pdf = document.getElementById('file-preview-pdf');
    if (file.type.startsWith('image/')) { previewUrl = URL.createObjectURL(file); img.src = previewUrl; img.hidden = false; pdf.hidden = true; }
    else { img.hidden = true; pdf.hidden = false; }

    const nameEl = document.getElementById('doc-name');
    if (nameEl && !nameEl.value.trim()) {
      const cleaned = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      if (cleaned) nameEl.value = cleaned;
    }
    updateStepper();
  }

  function renderSmartPreview(s, chosenPriority) {
    const p = chosenPriority || s.priority;
    document.getElementById('smart-priority-badge').innerHTML = UI.renderPriorityBadge(p);
    const remYes = document.querySelector('input[name="reminderNeeded"]:checked')?.value === 'true';
    const reasonEl = document.getElementById('smart-reason-text');
    const milEl = document.getElementById('smart-milestones-row');
    const chEl = document.getElementById('smart-channels-row');

    if (!remYes) {
      reasonEl.textContent = 'Vault-only mode active: document stays AES-256 encrypted in R2 without expiry reminder notifications.';
      if (milEl) milEl.innerHTML = '';
      chEl.innerHTML = '<span class="channel-chip">Encrypted Vault Only</span>';
      return;
    }
    const schedules = { High: [60, 30, 15, 7, 3, 1, 0], Medium: [30, 14, 7, 1, 0], Low: [14, 3, 0] };
    reasonEl.textContent = s.reason;
    if (milEl) milEl.innerHTML = (schedules[p] || s.scheduleDays || []).map((d) => `<span class="milestone-pill">${d === 0 ? 'Expiry Day' : `${Number(d)}d before`}</span>`).join('');
    const chips = ['<span class="channel-chip channel-chip--sent">In-App</span>', '<span class="channel-chip channel-chip--sent">Desktop</span>'];
    if (p !== 'Low') chips.push('<span class="channel-chip channel-chip--sent">Email</span>');
    if (p === 'High') chips.push('<span class="channel-chip channel-chip--sms">Mobile SMS Active</span>');
    chEl.innerHTML = chips.join('');
  }

  function syncChoiceCards() {
    const remYes = document.querySelector('input[name="reminderNeeded"]:checked')?.value === 'true';
    document.querySelectorAll('[data-choice-reminder]').forEach((c) => c.classList.toggle('is-selected', (c.getAttribute('data-choice-reminder') === 'true') === remYes));
    document.getElementById('doc-expiry-date').required = remYes;
    document.getElementById('expiry-date-label').textContent = remYes ? 'Expiry Date *' : 'Expiry Date (Optional)';

    const sens = document.querySelector('input[name="isSensitive"]:checked')?.value === 'true';
    document.querySelectorAll('[data-choice-sensitive]').forEach((c) => {
      const val = c.getAttribute('data-choice-sensitive') === 'true';
      c.classList.toggle('is-selected-sensitive', val && sens);
      c.classList.toggle('is-selected', !val && !sens);
    });
    if (lastSuggestion) renderSmartPreview(lastSuggestion, document.getElementById('doc-priority')?.value);
    updateStepper();
  }

  async function refreshSmartDefaults(applyDefaults) {
    const docType = document.getElementById('doc-type').value;
    const catEl = document.getElementById('doc-category');
    const priEl = document.getElementById('doc-priority');

    document.querySelectorAll('#doc-type-chips .doc-type-chip').forEach((c) => {
      const match = c.getAttribute('data-doc-type') === docType;
      c.classList.toggle('is-active', match);
      c.setAttribute('aria-pressed', match ? 'true' : 'false');
    });
    const nameEl = document.getElementById('doc-name');
    if (nameEl && PLACEHOLDERS[docType]) nameEl.placeholder = PLACEHOLDERS[docType];

    try {
      const s = await API.suggestReminder({ documentType: docType, category: applyDefaults ? '' : catEl.value });
      lastSuggestion = s;
      if (applyDefaults) {
        catEl.value = s.category;
        const radio = document.querySelector(`input[name="isSensitive"][value="${s.isSensitive ? 'true' : 'false'}"]`);
        if (radio) radio.checked = true;
        syncChoiceCards();
      }
      if (!priorityEdited) priEl.value = s.priority;
      renderSmartPreview(s, priEl.value);
    } catch (_) {}
  }

  function bindEvents() {
    const dropzone = document.getElementById('upload-dropzone');
    const fileInput = document.getElementById('upload-file-input');
    const typeEl = document.getElementById('doc-type');
    const submitBtn = document.getElementById('upload-submit-btn');

    fileInput.addEventListener('change', () => selectFile(fileInput.files[0]));
    document.getElementById('change-file-btn')?.addEventListener('click', () => fileInput.click());
    document.getElementById('clear-file-btn').addEventListener('click', clearFile);

    ['dragenter', 'dragover'].forEach((ev) => dropzone.addEventListener(ev, (e) => { e.preventDefault(); dropzone.classList.add('is-dragover'); }));
    ['dragleave', 'drop'].forEach((ev) => dropzone.addEventListener(ev, (e) => { e.preventDefault(); dropzone.classList.remove('is-dragover'); }));
    dropzone.addEventListener('drop', (e) => { if (e.dataTransfer?.files?.[0]) selectFile(e.dataTransfer.files[0]); });

    document.querySelectorAll('#doc-type-chips .doc-type-chip').forEach((c) => c.addEventListener('click', () => {
      typeEl.value = c.getAttribute('data-doc-type');
      priorityEdited = false;
      refreshSmartDefaults(true);
    }));
    document.getElementById('doc-name')?.addEventListener('input', updateStepper);
    document.getElementById('doc-expiry-date')?.addEventListener('change', updateStepper);
    document.querySelectorAll('input[name="reminderNeeded"], input[name="isSensitive"]').forEach((r) => r.addEventListener('change', syncChoiceCards));
    typeEl.addEventListener('change', () => { priorityEdited = false; refreshSmartDefaults(true); });
    document.getElementById('doc-category').addEventListener('change', () => refreshSmartDefaults(false));
    document.getElementById('doc-priority').addEventListener('change', () => { priorityEdited = true; refreshSmartDefaults(false); });

    document.getElementById('upload-document-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = document.getElementById('doc-name').value.trim();
      const issueDate = document.getElementById('doc-issue-date').value;
      const expiryDate = document.getElementById('doc-expiry-date').value;
      const remYes = document.querySelector('input[name="reminderNeeded"]:checked')?.value === 'true';

      if (!selectedFile) return UI.showToast('Please select a document image or PDF file to encrypt and upload.', 'warning');
      if (!name) return UI.showToast('Please enter a Document Name.', 'warning');
      if (remYes && !expiryDate) return UI.showToast('Expiry Date is required when Reminder Needed is set to Yes.', 'warning');
      if (issueDate && expiryDate && expiryDate < issueDate) return UI.showToast('Expiry Date cannot be earlier than Issue Date.', 'warning');

      const fd = new FormData();
      fd.append('file', selectedFile);
      fd.append('name', name);
      fd.append('documentType', typeEl.value);
      fd.append('category', document.getElementById('doc-category').value);
      fd.append('priority', document.getElementById('doc-priority').value);
      fd.append('isSensitive', String(document.querySelector('input[name="isSensitive"]:checked')?.value === 'true'));
      fd.append('reminderNeeded', String(remYes));
      if (issueDate) fd.append('issueDate', issueDate);
      if (expiryDate) fd.append('expiryDate', expiryDate);
      fd.append('connectionNote', document.getElementById('doc-connection-note').value.trim());

      submitBtn.disabled = true;
      submitBtn.textContent = 'Encrypting & Uploading to R2...';
      try {
        const created = await API.createDocument(fd);
        UI.showToast(`"${created.name}" encrypted with AES-256 and saved to Cloudflare R2!`, 'success');
        global.setTimeout(() => (global.location.href = `gallery.html?doc=${encodeURIComponent(created.id)}`), 700);
      } catch (err) {
        UI.showToast(err.message || 'Upload failed. Check AES key and Cloudflare R2 config.', 'error');
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Encrypt & Upload to R2 Vault';
      }
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    UI.initShell('upload');
    syncChoiceCards();
    bindEvents();
    refreshSmartDefaults(true);
    UI.loadStorageSummary().then((s) => {
      storageSummary = s;
      UI.applyStorageMeterUi(s, {
        badge: 'upload-storage-badge', used: 'upload-storage-used', free: 'upload-storage-free',
        files: 'upload-storage-files', fill: 'upload-storage-fill', bar: 'upload-storage-progressbar',
      });
    }).catch(() => { const b = document.getElementById('upload-storage-badge'); if (b) b.textContent = '200 MB limit'; });
  });
})(window);
