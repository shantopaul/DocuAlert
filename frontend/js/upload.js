/**
 * DocuAlert Guided Upload Controller
 * Handles drag-and-drop file preview, live Smart Priority suggestions,
 * guided option cards, and AES-256 + R2 multipart submission.
 */
(function initUploadPage(global) {
  'use strict';

  const API = global.DocuAlertAPI;
  const UI = global.DocuAlertUI;

  const MAX_SIZE_BYTES = 10 * 1024 * 1024;
  const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

  let selectedFile = null;
  let previewObjectUrl = null;
  let priorityManuallyEdited = false;

  function formatBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function clearSelectedFile() {
    selectedFile = null;
    if (previewObjectUrl) {
      URL.revokeObjectURL(previewObjectUrl);
      previewObjectUrl = null;
    }
    const input = document.getElementById('upload-file-input');
    const previewBox = document.getElementById('file-preview-box');
    const previewImg = document.getElementById('file-preview-img');
    const previewPdf = document.getElementById('file-preview-pdf');

    input.value = '';
    previewBox.hidden = true;
    previewImg.hidden = true;
    previewImg.removeAttribute('src');
    previewPdf.hidden = true;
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
      UI.showToast('File exceeds the 10 MB size limit.', 'error');
      clearSelectedFile();
      return;
    }

    if (previewObjectUrl) {
      URL.revokeObjectURL(previewObjectUrl);
      previewObjectUrl = null;
    }

    selectedFile = file;
    const previewBox = document.getElementById('file-preview-box');
    const previewImg = document.getElementById('file-preview-img');
    const previewPdf = document.getElementById('file-preview-pdf');
    const previewName = document.getElementById('file-preview-name');

    previewBox.hidden = false;
    previewName.textContent = `${file.name} (${formatBytes(file.size)})`;

    if (file.type.startsWith('image/')) {
      previewObjectUrl = URL.createObjectURL(file);
      previewImg.src = previewObjectUrl;
      previewImg.hidden = false;
      previewPdf.hidden = true;
    } else {
      previewImg.hidden = true;
      previewPdf.hidden = false;
    }

    // Auto-fill Document Name from filename if still blank
    const nameInput = document.getElementById('doc-name');
    if (nameInput && !nameInput.value.trim()) {
      const cleaned = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      if (cleaned) nameInput.value = cleaned;
    }
  }

  function syncChoiceCardVisuals() {
    const reminderYes =
      document.querySelector('input[name="reminderNeeded"]:checked')?.value === 'true';
    document.querySelectorAll('[data-choice-reminder]').forEach((card) => {
      const val = card.getAttribute('data-choice-reminder') === 'true';
      card.classList.toggle('is-selected', val === reminderYes);
    });

    const expiryInput = document.getElementById('doc-expiry-date');
    const expiryLabel = document.getElementById('expiry-date-label');
    expiryInput.required = reminderYes;
    expiryLabel.textContent = reminderYes ? 'Expiry Date *' : 'Expiry Date (Optional)';

    const isSensitive =
      document.querySelector('input[name="isSensitive"]:checked')?.value === 'true';
    document.querySelectorAll('[data-choice-sensitive]').forEach((card) => {
      const val = card.getAttribute('data-choice-sensitive') === 'true';
      card.classList.toggle('is-selected-sensitive', val && isSensitive);
      card.classList.toggle('is-selected', !val && !isSensitive);
    });
  }

  function renderSmartPreview(suggestion, chosenPriority) {
    const badgeHost = document.getElementById('smart-priority-badge');
    const reasonEl = document.getElementById('smart-reason-text');
    const channelsEl = document.getElementById('smart-channels-row');

    const activePriority = chosenPriority || suggestion.priority;
    badgeHost.innerHTML = UI.renderPriorityBadge(activePriority);

    const scheduleMap = {
      High: [60, 30, 15, 7, 3, 1, 0],
      Medium: [30, 14, 7, 1, 0],
      Low: [14, 3, 0],
    };
    const days = scheduleMap[activePriority] || suggestion.scheduleDays || [];

    reasonEl.textContent =
      `${suggestion.reason} Alert milestones: ${days.map((d) => (d === 0 ? 'Expiry Day' : `${d}d`)).join(', ')}.`;

    const chips = [
      '<span class="channel-chip channel-chip--sent">In-App</span>',
      '<span class="channel-chip channel-chip--sent">Desktop</span>',
    ];
    if (activePriority === 'High' || activePriority === 'Medium') {
      chips.push('<span class="channel-chip channel-chip--sent">Email</span>');
    }
    if (activePriority === 'High') {
      chips.push('<span class="channel-chip channel-chip--sms">Mobile SMS Active</span>');
    }
    channelsEl.innerHTML = chips.join('');
  }

  async function refreshSmartDefaults(applyCategoryAndSensitivity) {
    const documentType = document.getElementById('doc-type').value;
    const categorySelect = document.getElementById('doc-category');
    const prioritySelect = document.getElementById('doc-priority');

    try {
      const suggestion = await API.suggestReminder({
        documentType,
        category: applyCategoryAndSensitivity ? '' : categorySelect.value,
      });

      if (applyCategoryAndSensitivity) {
        categorySelect.value = suggestion.category;

        const sensRadio = document.querySelector(
          `input[name="isSensitive"][value="${suggestion.isSensitive ? 'true' : 'false'}"]`
        );
        if (sensRadio) sensRadio.checked = true;
        syncChoiceCardVisuals();
      }

      if (!priorityManuallyEdited) {
        prioritySelect.value = suggestion.priority;
      }

      renderSmartPreview(suggestion, prioritySelect.value);
    } catch (_) {
      // Fallback gracefully if offline
    }
  }

  function bindEvents() {
    const dropzone = document.getElementById('upload-dropzone');
    const fileInput = document.getElementById('upload-file-input');
    const clearBtn = document.getElementById('clear-file-btn');
    const typeSelect = document.getElementById('doc-type');
    const categorySelect = document.getElementById('doc-category');
    const prioritySelect = document.getElementById('doc-priority');
    const form = document.getElementById('upload-document-form');
    const submitBtn = document.getElementById('upload-submit-btn');

    fileInput.addEventListener('change', () => {
      handleFileSelection(fileInput.files[0]);
    });

    ['dragenter', 'dragover'].forEach((evt) => {
      dropzone.addEventListener(evt, (e) => {
        e.preventDefault();
        dropzone.classList.add('is-dragover');
      });
    });

    ['dragleave', 'drop'].forEach((evt) => {
      dropzone.addEventListener(evt, (e) => {
        e.preventDefault();
        dropzone.classList.remove('is-dragover');
      });
    });

    dropzone.addEventListener('drop', (e) => {
      const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (file) {
        handleFileSelection(file);
      }
    });

    clearBtn.addEventListener('click', clearSelectedFile);

    document
      .querySelectorAll('input[name="reminderNeeded"], input[name="isSensitive"]')
      .forEach((radio) => {
        radio.addEventListener('change', syncChoiceCardVisuals);
      });

    typeSelect.addEventListener('change', () => {
      priorityManuallyEdited = false;
      refreshSmartDefaults(true);
    });

    categorySelect.addEventListener('change', () => {
      refreshSmartDefaults(false);
    });

    prioritySelect.addEventListener('change', () => {
      priorityManuallyEdited = true;
      refreshSmartDefaults(false);
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();

      const name = document.getElementById('doc-name').value.trim();
      const documentType = typeSelect.value;
      const category = categorySelect.value;
      const priority = prioritySelect.value;
      const issueDate = document.getElementById('doc-issue-date').value;
      const expiryDate = document.getElementById('doc-expiry-date').value;
      const connectionNote = document.getElementById('doc-connection-note').value.trim();
      const reminderNeeded =
        document.querySelector('input[name="reminderNeeded"]:checked')?.value === 'true';
      const isSensitive =
        document.querySelector('input[name="isSensitive"]:checked')?.value === 'true';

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
      fd.append('documentType', documentType);
      fd.append('category', category);
      fd.append('priority', priority);
      fd.append('isSensitive', String(isSensitive));
      fd.append('reminderNeeded', String(reminderNeeded));
      if (issueDate) fd.append('issueDate', issueDate);
      if (expiryDate) fd.append('expiryDate', expiryDate);
      fd.append('connectionNote', connectionNote);

      submitBtn.disabled = true;
      submitBtn.textContent = 'Encrypting & Uploading to R2...';

      try {
        const created = await API.createDocument(fd);
        UI.showToast(
          `"${created.name}" encrypted with AES-256 and saved to Cloudflare R2!`,
          'success'
        );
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
  });
})(window);
