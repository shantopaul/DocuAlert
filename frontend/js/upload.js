/**
 * Guided Upload Page Script
 * Validates file type & 20 MB cap, checks 200 MB quota, applies smart presets per document type,
 * previews images/PDFs safely in RAM, and uploads via multipart FormData.
 */
(function initUploadPage(global) {
  'use strict';

  const API = global.DocuAlertAPI;
  const UI = global.DocuAlertUI;

  const MAX_SIZE_BYTES = 20 * 1024 * 1024;
  const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
  const DOC_NAME_PLACEHOLDERS = {
    Passport: 'e.g., Personal e-Passport (BD)',
    NID: 'e.g., National ID Smart Card',
    'Driving License': 'e.g., Smart Driving License',
    'Birth Certificate': 'e.g., Digital Birth Registration Certificate',
    Certificate: 'e.g., University / Board Academic Certificate',
    'Trade License': 'e.g., City Corporation Trade License 2026',
    'Vehicle Document': 'e.g., Vehicle Registration / Tax Token',
    Other: 'e.g., Insurance Policy, Lease Agreement, Tax Return',
  };

  let selectedFile = null;
  let previewObjectUrl = null;
  let priorityManuallyEdited = false;
  let lastSuggestion = null;
  let storageSummary = null;

  async function refreshStorageMeter() {
    const badgeEl = document.getElementById('upload-storage-badge');
    const fillEl = document.getElementById('upload-storage-fill');
    const barEl = document.getElementById('upload-storage-progressbar');
    const usedEl = document.getElementById('upload-storage-used');
    const freeEl = document.getElementById('upload-storage-free');
    const filesEl = document.getElementById('upload-storage-files');
    if (!badgeEl) return;

    try {
      const s = await UI.loadStorageSummary();
      storageSummary = s;
      const pct = Math.max(0, Math.min(100, Number(s.usedPercent) || 0));
      badgeEl.textContent = `${UI.formatBytes(s.usedBytes)} / ${s.maxTotalStorageLabel || '200 MB'} (${pct}%)`;
      if (usedEl) usedEl.textContent = UI.formatBytes(s.usedBytes);
      if (freeEl) freeEl.textContent = `${UI.formatBytes(s.freeBytes)} available`;
      if (filesEl) filesEl.textContent = String(s.fileCount || 0);
      if (barEl) barEl.setAttribute('aria-valuenow', String(Math.round((s.usedBytes || 0) / (1024 * 1024))));
      if (fillEl) {
        fillEl.style.width = `${pct}%`;
        fillEl.classList.toggle('vault-storage-fill--warn', pct >= 75 && pct < 90);
        fillEl.classList.toggle('vault-storage-fill--danger', pct >= 90);
      }
    } catch (_) {
      badgeEl.textContent = '200 MB limit';
    }
  }

  function updateStepperState() {
    const step1 = document.getElementById('upload-step-1');
    const step2 = document.getElementById('upload-step-2');
    const step3 = document.getElementById('upload-step-3');
    if (!step1 || !step2 || !step3) return;

    const hasFile = Boolean(selectedFile);
    const docName = (document.getElementById('doc-name')?.value || '').trim();
    const reminderYes = document.querySelector('input[name="reminderNeeded"]:checked')?.value === 'true';
    const expiryDate = document.getElementById('doc-expiry-date')?.value || '';
    const detailsComplete = Boolean(docName) && (!reminderYes || Boolean(expiryDate));

    step1.classList.toggle('is-done', hasFile);
    step1.classList.toggle('is-active', !hasFile);
    step2.classList.toggle('is-done', hasFile && detailsComplete);
    step2.classList.toggle('is-active', hasFile && !detailsComplete);
    step3.classList.toggle('is-done', hasFile && detailsComplete);
    step3.classList.toggle('is-active', hasFile && detailsComplete);
  }

  function syncTypeChips(docTypeValue) {
    document.querySelectorAll('#doc-type-chips .doc-type-chip').forEach((chip) => {
      const isMatch = chip.getAttribute('data-doc-type') === docTypeValue;
      chip.classList.toggle('is-active', isMatch);
      chip.setAttribute('aria-pressed', isMatch ? 'true' : 'false');
    });

    const nameInput = document.getElementById('doc-name');
    if (nameInput && DOC_NAME_PLACEHOLDERS[docTypeValue]) {
      nameInput.placeholder = DOC_NAME_PLACEHOLDERS[docTypeValue];
    }
  }

  function clearSelectedFile() {
    selectedFile = null;
    if (previewObjectUrl) {
      URL.revokeObjectURL(previewObjectUrl);
      previewObjectUrl = null;
    }

    document.getElementById('upload-file-input').value = '';
    const dropzone = document.getElementById('upload-dropzone');
    const dropHeading = document.getElementById('dropzone-heading');
    if (dropzone) dropzone.classList.remove('is-has-file');
    if (dropHeading) dropHeading.textContent = 'Drop document image or PDF here';

    document.getElementById('file-preview-box').hidden = true;
    const previewImg = document.getElementById('file-preview-img');
    previewImg.hidden = true;
    previewImg.removeAttribute('src');
    document.getElementById('file-preview-pdf').hidden = true;
    updateStepperState();
  }

  function handleFileSelection(file) {
    if (!file) {
      clearSelectedFile();
      return;
    }
    if (!ALLOWED_TYPES.includes(file.type)) {
      UI.showToast('Only JPG, PNG, WebP, and PDF files are allowed.', 'error');
      clearSelectedFile();
      return;
    }
    if (file.size > MAX_SIZE_BYTES) {
      UI.showToast('File exceeds the 20 MB per-file size limit.', 'error');
      clearSelectedFile();
      return;
    }
    if (storageSummary && file.size > storageSummary.freeBytes) {
      UI.showToast(
        `Not enough free storage (${UI.formatBytes(storageSummary.freeBytes)} free of 200 MB). Remove old files in Secure Gallery first.`,
        'warning'
      );
      clearSelectedFile();
      return;
    }

    if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
    previewObjectUrl = null;
    selectedFile = file;

    const dropzone = document.getElementById('upload-dropzone');
    const dropHeading = document.getElementById('dropzone-heading');
    if (dropzone) dropzone.classList.add('is-has-file');
    if (dropHeading) dropHeading.textContent = 'File ready — drop another to replace';

    document.getElementById('file-preview-box').hidden = false;
    document.getElementById('file-preview-name').textContent = `${file.name} (${UI.formatBytes(file.size)})`;

    const previewImg = document.getElementById('file-preview-img');
    const previewPdf = document.getElementById('file-preview-pdf');
    if (file.type.startsWith('image/')) {
      previewObjectUrl = URL.createObjectURL(file);
      previewImg.src = previewObjectUrl;
      previewImg.hidden = false;
      previewPdf.hidden = true;
    } else {
      previewImg.hidden = true;
      previewPdf.hidden = false;
    }

    const nameInput = document.getElementById('doc-name');
    if (nameInput && !nameInput.value.trim()) {
      const cleaned = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      if (cleaned) nameInput.value = cleaned;
    }
    updateStepperState();
  }

  function renderSmartPreview(suggestion, chosenPriority) {
    const badgeHost = document.getElementById('smart-priority-badge');
    const reasonEl = document.getElementById('smart-reason-text');
    const milestonesEl = document.getElementById('smart-milestones-row');
    const channelsEl = document.getElementById('smart-channels-row');

    const activePriority = chosenPriority || suggestion.priority;
    badgeHost.innerHTML = UI.renderPriorityBadge(activePriority);

    const reminderYes = document.querySelector('input[name="reminderNeeded"]:checked')?.value === 'true';
    if (!reminderYes) {
      reasonEl.textContent = 'Vault-only mode active: document stays AES-256 encrypted in R2 without expiry reminder notifications.';
      if (milestonesEl) milestonesEl.innerHTML = '';
      channelsEl.innerHTML = '<span class="channel-chip">Encrypted Vault Only</span>';
      return;
    }

    const scheduleMap = { High: [60, 30, 15, 7, 3, 1, 0], Medium: [30, 14, 7, 1, 0], Low: [14, 3, 0] };
    const days = scheduleMap[activePriority] || suggestion.scheduleDays || [];

    reasonEl.textContent = suggestion.reason;
    if (milestonesEl) {
      milestonesEl.innerHTML = days
        .map((d) => `<span class="milestone-pill">${d === 0 ? 'Expiry Day' : `${Number(d)}d before`}</span>`)
        .join('');
    }

    const chips = [
      '<span class="channel-chip channel-chip--sent">In-App</span>',
      '<span class="channel-chip channel-chip--sent">Desktop</span>',
    ];
    if (activePriority === 'High' || activePriority === 'Medium') chips.push('<span class="channel-chip channel-chip--sent">Email</span>');
    if (activePriority === 'High') chips.push('<span class="channel-chip channel-chip--sms">Mobile SMS Active</span>');
    channelsEl.innerHTML = chips.join('');
  }

  function syncChoiceCardVisuals() {
    const reminderYes = document.querySelector('input[name="reminderNeeded"]:checked')?.value === 'true';
    document.querySelectorAll('[data-choice-reminder]').forEach((card) => {
      card.classList.toggle('is-selected', (card.getAttribute('data-choice-reminder') === 'true') === reminderYes);
    });

    const expiryInput = document.getElementById('doc-expiry-date');
    expiryInput.required = reminderYes;
    document.getElementById('expiry-date-label').textContent = reminderYes ? 'Expiry Date *' : 'Expiry Date (Optional)';

    const isSensitive = document.querySelector('input[name="isSensitive"]:checked')?.value === 'true';
    document.querySelectorAll('[data-choice-sensitive]').forEach((card) => {
      const val = card.getAttribute('data-choice-sensitive') === 'true';
      card.classList.toggle('is-selected-sensitive', val && isSensitive);
      card.classList.toggle('is-selected', !val && !isSensitive);
    });

    if (lastSuggestion) {
      const prioritySelect = document.getElementById('doc-priority');
      renderSmartPreview(lastSuggestion, prioritySelect ? prioritySelect.value : lastSuggestion.priority);
    }
    updateStepperState();
  }

  async function refreshSmartDefaults(applyCategoryAndSensitivity) {
    const documentType = document.getElementById('doc-type').value;
    const categorySelect = document.getElementById('doc-category');
    const prioritySelect = document.getElementById('doc-priority');

    syncTypeChips(documentType);
    try {
      const suggestion = await API.suggestReminder({
        documentType,
        category: applyCategoryAndSensitivity ? '' : categorySelect.value,
      });
      lastSuggestion = suggestion;

      if (applyCategoryAndSensitivity) {
        categorySelect.value = suggestion.category;
        const sensRadio = document.querySelector(`input[name="isSensitive"][value="${suggestion.isSensitive ? 'true' : 'false'}"]`);
        if (sensRadio) sensRadio.checked = true;
        syncChoiceCardVisuals();
      }
      if (!priorityManuallyEdited) prioritySelect.value = suggestion.priority;

      renderSmartPreview(suggestion, prioritySelect.value);
    } catch (_) {
      // Ignore offline recommendation error
    }
  }

  function bindEvents() {
    const dropzone = document.getElementById('upload-dropzone');
    const fileInput = document.getElementById('upload-file-input');
    const typeSelect = document.getElementById('doc-type');
    const categorySelect = document.getElementById('doc-category');
    const prioritySelect = document.getElementById('doc-priority');
    const form = document.getElementById('upload-document-form');
    const submitBtn = document.getElementById('upload-submit-btn');

    fileInput.addEventListener('change', () => handleFileSelection(fileInput.files[0]));
    const changeBtn = document.getElementById('change-file-btn');
    if (changeBtn) changeBtn.addEventListener('click', () => fileInput.click());
    document.getElementById('clear-file-btn').addEventListener('click', clearSelectedFile);

    for (const evt of ['dragenter', 'dragover']) {
      dropzone.addEventListener(evt, (e) => {
        e.preventDefault();
        dropzone.classList.add('is-dragover');
      });
    }
    for (const evt of ['dragleave', 'drop']) {
      dropzone.addEventListener(evt, (e) => {
        e.preventDefault();
        dropzone.classList.remove('is-dragover');
      });
    }
    dropzone.addEventListener('drop', (e) => {
      const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (file) handleFileSelection(file);
    });

    document.querySelectorAll('#doc-type-chips .doc-type-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        const nextType = chip.getAttribute('data-doc-type');
        if (!nextType) return;
        typeSelect.value = nextType;
        priorityManuallyEdited = false;
        refreshSmartDefaults(true);
      });
    });

    const docNameInput = document.getElementById('doc-name');
    const expiryDateInput = document.getElementById('doc-expiry-date');
    if (docNameInput) docNameInput.addEventListener('input', updateStepperState);
    if (expiryDateInput) expiryDateInput.addEventListener('change', updateStepperState);

    document.querySelectorAll('input[name="reminderNeeded"], input[name="isSensitive"]').forEach((radio) => {
      radio.addEventListener('change', syncChoiceCardVisuals);
    });

    typeSelect.addEventListener('change', () => {
      priorityManuallyEdited = false;
      refreshSmartDefaults(true);
    });
    categorySelect.addEventListener('change', () => refreshSmartDefaults(false));
    prioritySelect.addEventListener('change', () => {
      priorityManuallyEdited = true;
      refreshSmartDefaults(false);
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = document.getElementById('doc-name').value.trim();
      const issueDate = document.getElementById('doc-issue-date').value;
      const expiryDate = document.getElementById('doc-expiry-date').value;
      const connectionNote = document.getElementById('doc-connection-note').value.trim();
      const reminderNeeded = document.querySelector('input[name="reminderNeeded"]:checked')?.value === 'true';
      const isSensitive = document.querySelector('input[name="isSensitive"]:checked')?.value === 'true';

      if (!selectedFile) {
        UI.showToast('Please select a document image or PDF file to encrypt and upload.', 'warning');
        return;
      }
      if (!name) {
        UI.showToast('Please enter a Document Name.', 'warning');
        document.getElementById('doc-name').focus();
        return;
      }
      if (reminderNeeded && !expiryDate) {
        UI.showToast('Expiry Date is required when Reminder Needed is set to Yes.', 'warning');
        document.getElementById('doc-expiry-date').focus();
        return;
      }
      if (issueDate && expiryDate && expiryDate < issueDate) {
        UI.showToast('Expiry Date cannot be earlier than Issue Date.', 'warning');
        return;
      }

      const fd = new FormData();
      fd.append('file', selectedFile);
      fd.append('name', name);
      fd.append('documentType', typeSelect.value);
      fd.append('category', categorySelect.value);
      fd.append('priority', prioritySelect.value);
      fd.append('isSensitive', String(isSensitive));
      fd.append('reminderNeeded', String(reminderNeeded));
      if (issueDate) fd.append('issueDate', issueDate);
      if (expiryDate) fd.append('expiryDate', expiryDate);
      fd.append('connectionNote', connectionNote);

      submitBtn.disabled = true;
      submitBtn.textContent = 'Encrypting & Uploading to R2...';
      try {
        const created = await API.createDocument(fd);
        UI.showToast(`"${created.name}" encrypted with AES-256 and saved to Cloudflare R2!`, 'success');
        global.setTimeout(() => {
          global.location.href = `gallery.html?doc=${encodeURIComponent(created.id)}`;
        }, 700);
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
    syncChoiceCardVisuals();
    bindEvents();
    refreshSmartDefaults(true);
    refreshStorageMeter();
  });
})(window);
