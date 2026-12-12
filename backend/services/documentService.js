/**
 * Document Service
 * Handles validation, 200 MB quota checks, AES-256-GCM encryption + R2 storage,
 * decrypted downloads, renewal, editing, deletion, and dashboard summary KPIs.
 */
'use strict';

const crypto = require('crypto');
const {
  CATEGORIES,
  DOCUMENT_TYPES,
  PRIORITIES,
  DOCUMENT_STATUS,
  PRIORITY_RULES,
  SMART_TYPE_DEFAULTS,
  CATEGORY_DEFAULT_PRIORITY,
  UPLOAD_LIMITS,
} = require('../config/constants');
const { readStore, updateStore } = require('../utils/storage');
const { encryptBuffer, decryptBuffer } = require('../utils/encryption');
const {
  buildVaultObjectKey,
  uploadEncryptedFile,
  downloadEncryptedFile,
  deleteEncryptedFile,
} = require('../utils/r2');
const {
  isValidIsoDate,
  parseIsoDateToUtcMs,
  getDaysRemaining,
  toPublicDocument,
  sortSoonestExpiringFirst,
} = require('../utils/dateStatus');
const { AppError } = require('../middleware/errorHandler');

function belongsToUser(record, userId) {
  if (!userId) return true;
  return record.userId === userId;
}

// Converts form/JSON boolean inputs ("true", "yes", "1", "on") into true/false.
function parseBoolean(value, fallback) {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true' || normalized === 'yes' || normalized === '1' || normalized === 'on') {
      return true;
    }
    if (normalized === 'false' || normalized === 'no' || normalized === '0' || normalized === 'off') {
      return false;
    }
  }
  return fallback;
}

// Picks trimmed text from new input when provided, otherwise keeps existing value.
function pickTextField(incomingValue, existingValue) {
  if (incomingValue !== undefined && String(incomingValue).trim() !== '') {
    return String(incomingValue).trim();
  }
  return existingValue || '';
}

// Picks boolean from new input when provided, otherwise uses existing record or smart default.
function pickBoolField(incomingValue, existingValue, defaultValue) {
  if (incomingValue !== undefined) {
    return parseBoolean(incomingValue, defaultValue);
  }
  if (existingValue !== undefined && existingValue !== null) {
    return Boolean(existingValue);
  }
  return defaultValue;
}

function resolveSmartDefaults(documentType, category) {
  const typeDefaults = SMART_TYPE_DEFAULTS[documentType] || SMART_TYPE_DEFAULTS.Other;
  const resolvedCategory = category || typeDefaults.category;
  let resolvedPriority = typeDefaults.priority;

  if (!documentType || documentType === 'Other') {
    resolvedPriority = CATEGORY_DEFAULT_PRIORITY[resolvedCategory] || typeDefaults.priority;
  }

  return {
    category: resolvedCategory,
    priority: resolvedPriority,
    isSensitive: typeDefaults.isSensitive,
  };
}

// What: Checks and normalizes all metadata fields before creating or updating a document.
function validateDocumentMetadata(input = {}, existing = null) {
  let rawName = existing ? existing.name || '' : '';
  if (input.name !== undefined) {
    rawName = String(input.name).trim();
  }
  if (!rawName || rawName.length > 120) {
    throw new AppError(400, 'INVALID_DOCUMENT_NAME', 'Document name is required and must be 120 characters or fewer.');
  }

  const documentType = pickTextField(input.documentType, existing && existing.documentType);
  if (!DOCUMENT_TYPES.includes(documentType)) {
    throw new AppError(400, 'INVALID_DOCUMENT_TYPE', `Document type must be one of: ${DOCUMENT_TYPES.join(', ')}.`);
  }

  const requestedCategory = pickTextField(input.category, existing && existing.category);
  const defaults = resolveSmartDefaults(documentType, requestedCategory);
  const category = requestedCategory || defaults.category;
  if (!CATEGORIES.includes(category)) {
    throw new AppError(400, 'INVALID_CATEGORY', `Category must be one of: ${CATEGORIES.join(', ')}.`);
  }

  const priority =
    pickTextField(input.priority, existing && existing.priority) || defaults.priority;
  if (!PRIORITIES.includes(priority)) {
    throw new AppError(400, 'INVALID_PRIORITY', `Priority must be one of: ${PRIORITIES.join(', ')}.`);
  }

  const isSensitive = pickBoolField(input.isSensitive, existing && existing.isSensitive, defaults.isSensitive);
  const reminderNeeded = pickBoolField(input.reminderNeeded, existing && existing.reminderNeeded, true);

  let rawIssueDate = existing && existing.issueDate ? existing.issueDate : '';
  if (input.issueDate !== undefined) {
    rawIssueDate = String(input.issueDate || '').trim();
  }
  const issueDate = rawIssueDate || null;
  if (issueDate && !isValidIsoDate(issueDate)) {
    throw new AppError(400, 'INVALID_ISSUE_DATE', 'Issue date must be a valid calendar date in YYYY-MM-DD format.');
  }

  let rawExpiryDate = existing && existing.expiryDate ? existing.expiryDate : '';
  if (input.expiryDate !== undefined) {
    rawExpiryDate = String(input.expiryDate || '').trim();
  }
  const expiryDate = rawExpiryDate || null;
  if (expiryDate && !isValidIsoDate(expiryDate)) {
    throw new AppError(400, 'INVALID_EXPIRY_DATE', 'Expiry date must be a valid calendar date in YYYY-MM-DD format.');
  }

  if (reminderNeeded && !expiryDate) {
    throw new AppError(400, 'EXPIRY_DATE_REQUIRED', 'Expiry date is required when Reminder Needed is set to Yes.');
  }

  if (issueDate && expiryDate && parseIsoDateToUtcMs(expiryDate) < parseIsoDateToUtcMs(issueDate)) {
    throw new AppError(400, 'INVALID_DATE_RANGE', 'Expiry date cannot be earlier than Issue date.');
  }

  let connectionNote = existing && existing.connectionNote ? existing.connectionNote : '';
  if (input.connectionNote !== undefined) {
    connectionNote = String(input.connectionNote || '').trim().slice(0, 500);
  }

  return {
    name: rawName,
    documentType,
    category,
    isSensitive,
    issueDate,
    expiryDate,
    reminderNeeded,
    priority,
    connectionNote,
  };
}

// Keeps the matching reminder entry in reminders store synchronized with its parent document.
async function syncDocumentReminder(doc, options = {}) {
  const { resetMilestones = false } = options;
  const now = new Date().toISOString();

  await updateStore('reminders', (reminders) => {
    const idx = reminders.findIndex((r) => r.documentId === doc.id);

    if (!doc.reminderNeeded || !doc.expiryDate) {
      if (idx === -1) return reminders;
      return reminders.filter((r) => r.documentId !== doc.id);
    }

    const rule = PRIORITY_RULES[doc.priority] || PRIORITY_RULES.Medium;

    if (idx === -1) {
      return [
        ...reminders,
        {
          id: crypto.randomUUID(),
          userId: doc.userId || null,
          documentId: doc.id,
          documentName: doc.name,
          documentType: doc.documentType,
          category: doc.category,
          priority: doc.priority,
          expiryDate: doc.expiryDate,
          scheduleDays: [...rule.scheduleDays],
          channels: { ...rule.channels },
          enabled: true,
          sentMilestones: [],
          lastNotifiedAt: null,
          createdAt: now,
          updatedAt: now,
        },
      ];
    }

    const existing = reminders[idx];
    const next = [...reminders];
    next[idx] = {
      ...existing,
      documentName: doc.name,
      documentType: doc.documentType,
      category: doc.category,
      priority: doc.priority,
      expiryDate: doc.expiryDate,
      scheduleDays: [...rule.scheduleDays],
      channels: { ...rule.channels },
      enabled: true,
      sentMilestones: resetMilestones ? [] : existing.sentMilestones || [],
      lastNotifiedAt: resetMilestones ? null : existing.lastNotifiedAt || null,
      updatedAt: now,
    };
    return next;
  });
}

function formatMbLabel(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

// Calculates vault quota usage (used, free, percent out of 200 MB) for a single user.
function computeStorageSummary(docs, userId) {
  let usedBytes = 0;
  let fileCount = 0;

  for (const doc of docs || []) {
    if (!belongsToUser(doc, userId)) continue;
    fileCount += 1;
    usedBytes += Math.max(0, Number(doc.fileSize) || 0);
  }

  const maxBytes = UPLOAD_LIMITS.MAX_TOTAL_STORAGE_BYTES;
  const freeBytes = Math.max(0, maxBytes - usedBytes);
  const usedPercent = Math.min(100, Number(((usedBytes / maxBytes) * 100).toFixed(1)));

  return {
    usedBytes,
    maxBytes,
    freeBytes,
    usedPercent,
    fileCount,
    maxFileSizeBytes: UPLOAD_LIMITS.MAX_FILE_SIZE_BYTES,
    maxFileSizeLabel: UPLOAD_LIMITS.MAX_FILE_SIZE_LABEL,
    maxTotalStorageLabel: UPLOAD_LIMITS.MAX_TOTAL_STORAGE_LABEL,
  };
}

function assertStorageQuota({ incomingBytes, replacedBytes = 0, docs, userId }) {
  const { usedBytes, maxBytes, freeBytes } = computeStorageSummary(docs, userId);
  const netIncrease = Math.max(0, incomingBytes - Math.max(0, replacedBytes));
  if (usedBytes + netIncrease > maxBytes) {
    throw new AppError(
      413,
      'STORAGE_QUOTA_EXCEEDED',
      `Vault storage quota of ${UPLOAD_LIMITS.MAX_TOTAL_STORAGE_LABEL} exceeded (${formatMbLabel(freeBytes)} free). Delete unused documents or upload a smaller file.`
    );
  }
}

// Shared helper used by create, update, and renew to check quota, encrypt in RAM, and upload to R2.
async function encryptAndUploadDocumentFile(docId, file, docs, replacedBytes, runtimeOptions) {
  assertStorageQuota({
    incomingBytes: file.buffer.length,
    replacedBytes,
    docs,
    userId: runtimeOptions.userId,
  });

  const encrypted = encryptBuffer(file.buffer, runtimeOptions.encryptionKey);
  const r2Key = buildVaultObjectKey(docId);
  await uploadEncryptedFile(r2Key, encrypted.encryptedBuffer, runtimeOptions.r2Options);

  return {
    r2Key,
    originalFileName: file.safeOriginalName || file.originalname || 'document',
    mimeType: file.mimetype,
    fileSize: file.buffer.length,
    encryptionIv: encrypted.iv,
    encryptionAuthTag: encrypted.authTag,
    encryptionAlgorithm: encrypted.algorithm,
  };
}

// Safely deletes an R2 blob during rollback or replacement cleanup without throwing on failure.
async function deleteR2ObjectSafely(r2Key, contextLabel, r2Options) {
  if (!r2Key) return;
  try {
    await deleteEncryptedFile(r2Key, r2Options);
  } catch (err) {
    if (contextLabel) {
      console.warn(`[DocuAlert Warning] Could not delete R2 object ${r2Key} (${contextLabel}):`, err.message);
    }
  }
}

async function getStorageSummary(userId) {
  const docs = await readStore('documents');
  return computeStorageSummary(docs, userId);
}

// What: Validates metadata, encrypts file in RAM, uploads to R2, saves record, and schedules reminder.
async function createDocument(payload, file, runtimeOptions = {}) {
  if (!file || !Buffer.isBuffer(file.buffer) || file.buffer.length === 0) {
    throw new AppError(400, 'FILE_REQUIRED', 'A document image or PDF file is required.');
  }

  const meta = validateDocumentMetadata(payload);
  const existingDocs = await readStore('documents');
  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  const fileFields = await encryptAndUploadDocumentFile(id, file, existingDocs, 0, runtimeOptions);

  const record = {
    id,
    userId: runtimeOptions.userId || null,
    ...meta,
    ...fileFields,
    createdAt: now,
    updatedAt: now,
    lastRenewedAt: null,
  };

  try {
    await updateStore('documents', (docs) => [...docs, record]);
  } catch (err) {
    await deleteR2ObjectSafely(fileFields.r2Key, null, runtimeOptions.r2Options);
    throw err;
  }

  await syncDocumentReminder(record, { resetMilestones: true });
  return toPublicDocument(record);
}

// What: Lists a user's documents filtered by status, category, priority, sensitive flag, or text query.
async function listDocuments(filters = {}) {
  const docs = await readStore('documents');
  const needle = filters.q ? String(filters.q).trim().toLowerCase() : '';
  const hasSensFilter =
    filters.sensitive !== undefined && filters.sensitive !== '' && filters.sensitive !== 'All';
  const wantSensitive = hasSensFilter ? parseBoolean(filters.sensitive, false) : false;

  const matched = [];
  for (const raw of docs) {
    if (!belongsToUser(raw, filters.userId)) continue;
    const pub = toPublicDocument(raw);

    if (filters.status && filters.status !== 'All' && pub.status.toLowerCase() !== String(filters.status).trim().toLowerCase()) {
      continue;
    }
    if (filters.category && filters.category !== 'All' && pub.category.toLowerCase() !== String(filters.category).trim().toLowerCase()) {
      continue;
    }
    if (filters.priority && filters.priority !== 'All' && pub.priority.toLowerCase() !== String(filters.priority).trim().toLowerCase()) {
      continue;
    }
    if (hasSensFilter && pub.isSensitive !== wantSensitive) {
      continue;
    }
    if (needle) {
      const hit =
        pub.name.toLowerCase().includes(needle) ||
        pub.documentType.toLowerCase().includes(needle) ||
        pub.category.toLowerCase().includes(needle) ||
        (pub.connectionNote || '').toLowerCase().includes(needle);
      if (!hit) continue;
    }

    matched.push(pub);
  }

  return sortSoonestExpiringFirst(matched);
}

// What: Computes Dashboard KPIs, Expired/Expiring lists, High-priority watchlist, and category totals.
async function getDashboardSummary(userId) {
  const allDocs = await listDocuments({ userId });
  const expiredDocs = [];
  const expiringSoonDocs = [];
  const validDocs = [];
  const highPriorityDocs = [];
  const upcomingDocs = [];
  let sensitiveCount = 0;

  const categoryBreakdown = {};
  for (const cat of CATEGORIES) {
    categoryBreakdown[cat] = 0;
  }

  for (const doc of allDocs) {
    if (doc.status === DOCUMENT_STATUS.EXPIRED) expiredDocs.push(doc);
    else if (doc.status === DOCUMENT_STATUS.EXPIRING_SOON) expiringSoonDocs.push(doc);
    else validDocs.push(doc);

    if (doc.priority === 'High') highPriorityDocs.push(doc);
    if (doc.isSensitive) sensitiveCount += 1;
    if (doc.hasExpiry && doc.status !== DOCUMENT_STATUS.EXPIRED && upcomingDocs.length < 10) {
      upcomingDocs.push(doc);
    }
    categoryBreakdown[doc.category] = (categoryBreakdown[doc.category] || 0) + 1;
  }

  const allStoreDocs = await readStore('documents');

  return {
    counts: {
      total: allDocs.length,
      expired: expiredDocs.length,
      expiringSoon: expiringSoonDocs.length,
      valid: validDocs.length,
      highPriority: highPriorityDocs.length,
      sensitive: sensitiveCount,
    },
    storage: computeStorageSummary(allStoreDocs, userId),
    expiredDocs,
    expiringSoonDocs,
    upcomingDocs,
    highPriorityDocs,
    categoryBreakdown,
  };
}

async function getDocumentById(id, userId) {
  const docs = await readStore('documents');
  const found = docs.find((d) => d.id === id && belongsToUser(d, userId));
  if (!found) {
    throw new AppError(404, 'DOCUMENT_NOT_FOUND', 'Document not found.');
  }
  return toPublicDocument(found);
}

// What: Downloads encrypted bytes from R2, decrypts them in RAM, and returns file buffer + MIME type.
async function getDecryptedDocumentFile(id, runtimeOptions = {}) {
  const docs = await readStore('documents');
  const doc = docs.find((d) => d.id === id && belongsToUser(d, runtimeOptions.userId));

  if (!doc) {
    throw new AppError(404, 'DOCUMENT_NOT_FOUND', 'Document not found.');
  }
  if (!doc.r2Key || !doc.encryptionIv || !doc.encryptionAuthTag) {
    throw new AppError(404, 'DOCUMENT_FILE_NOT_FOUND', 'No encrypted file is associated with this document.');
  }

  const encryptedBuffer = await downloadEncryptedFile(doc.r2Key, runtimeOptions.r2Options);
  const plainBuffer = decryptBuffer(
    encryptedBuffer,
    doc.encryptionIv,
    doc.encryptionAuthTag,
    runtimeOptions.encryptionKey
  );

  return {
    buffer: plainBuffer,
    mimeType: doc.mimeType || 'application/octet-stream',
    fileName: doc.originalFileName || `${doc.name}.bin`,
  };
}

// Shared persistence + old-blob cleanup step used by both updateDocument and renewDocument.
async function saveUpdatedDocument(id, updatedRecord, newR2Key, oldR2Key, resetMilestones, r2Options) {
  try {
    await updateStore('documents', (current) =>
      current.map((d) => (d.id === id ? updatedRecord : d))
    );
  } catch (err) {
    await deleteR2ObjectSafely(newR2Key, null, r2Options);
    throw err;
  }

  if (newR2Key && oldR2Key && oldR2Key !== newR2Key) {
    await deleteR2ObjectSafely(oldR2Key, 'superseded blob', r2Options);
  }

  await syncDocumentReminder(updatedRecord, { resetMilestones });
  return toPublicDocument(updatedRecord);
}

// What: Updates document metadata and optionally encrypts + replaces its R2 scan.
async function updateDocument(id, payload, file, runtimeOptions = {}) {
  const docs = await readStore('documents');
  const existing = docs.find((d) => d.id === id && belongsToUser(d, runtimeOptions.userId));
  if (!existing) {
    throw new AppError(404, 'DOCUMENT_NOT_FOUND', 'Document not found.');
  }

  const meta = validateDocumentMetadata(payload, existing);
  const now = new Date().toISOString();
  let filePatch = {};
  let newR2Key = null;

  if (file && Buffer.isBuffer(file.buffer) && file.buffer.length > 0) {
    filePatch = await encryptAndUploadDocumentFile(
      id,
      file,
      docs,
      Number(existing.fileSize) || 0,
      runtimeOptions
    );
    newR2Key = filePatch.r2Key;
  }

  const updatedRecord = { ...existing, ...meta, ...filePatch, updatedAt: now };
  const expiryChanged = existing.expiryDate !== updatedRecord.expiryDate;

  return saveUpdatedDocument(
    id,
    updatedRecord,
    newR2Key,
    existing.r2Key,
    expiryChanged,
    runtimeOptions.r2Options
  );
}

// What: Renews an expired/expiring document with a future expiry date and resets sent reminder alerts.
async function renewDocument(id, payload = {}, file, runtimeOptions = {}) {
  const docs = await readStore('documents');
  const existing = docs.find((d) => d.id === id && belongsToUser(d, runtimeOptions.userId));
  if (!existing) {
    throw new AppError(404, 'DOCUMENT_NOT_FOUND', 'Document not found.');
  }

  const newExpiryDate = String(payload.expiryDate || '').trim();
  if (!newExpiryDate || !isValidIsoDate(newExpiryDate)) {
    throw new AppError(400, 'INVALID_EXPIRY_DATE', 'A valid new expiry date (YYYY-MM-DD) is required to renew this document.');
  }
  if (getDaysRemaining(newExpiryDate) < 0) {
    throw new AppError(400, 'RENEWAL_DATE_IN_PAST', 'The renewed expiry date cannot be in the past.');
  }

  let newIssueDate = existing.issueDate;
  if (payload.issueDate !== undefined && String(payload.issueDate).trim() !== '') {
    newIssueDate = String(payload.issueDate).trim();
  }
  if (newIssueDate && !isValidIsoDate(newIssueDate)) {
    throw new AppError(400, 'INVALID_ISSUE_DATE', 'New issue date must be a valid calendar date in YYYY-MM-DD format.');
  }
  if (newIssueDate && parseIsoDateToUtcMs(newExpiryDate) < parseIsoDateToUtcMs(newIssueDate)) {
    throw new AppError(400, 'INVALID_DATE_RANGE', 'New expiry date cannot be earlier than issue date.');
  }

  const now = new Date().toISOString();
  let filePatch = {};
  let newR2Key = null;

  if (file && Buffer.isBuffer(file.buffer) && file.buffer.length > 0) {
    filePatch = await encryptAndUploadDocumentFile(
      id,
      file,
      docs,
      Number(existing.fileSize) || 0,
      runtimeOptions
    );
    newR2Key = filePatch.r2Key;
  }

  let nextNote = existing.connectionNote;
  if (payload.connectionNote !== undefined) {
    nextNote = String(payload.connectionNote).trim().slice(0, 500);
  }

  const renewedRecord = {
    ...existing,
    issueDate: newIssueDate || null,
    expiryDate: newExpiryDate,
    connectionNote: nextNote,
    ...filePatch,
    lastRenewedAt: now,
    updatedAt: now,
  };

  return saveUpdatedDocument(
    id,
    renewedRecord,
    newR2Key,
    existing.r2Key,
    true,
    runtimeOptions.r2Options
  );
}

// What: Deletes R2 blob first, then removes document metadata and linked reminders.
async function deleteDocument(id, runtimeOptions = {}) {
  const docs = await readStore('documents');
  const existing = docs.find((d) => d.id === id && belongsToUser(d, runtimeOptions.userId));
  if (!existing) {
    throw new AppError(404, 'DOCUMENT_NOT_FOUND', 'Document not found.');
  }

  let r2Deleted = false;
  if (existing.r2Key) {
    await deleteEncryptedFile(existing.r2Key, runtimeOptions.r2Options);
    r2Deleted = true;
  }

  await updateStore('documents', (current) => current.filter((d) => d.id !== id));
  await updateStore('reminders', (reminders) => reminders.filter((r) => r.documentId !== id));

  return { deleted: true, id, r2Deleted };
}

module.exports = {
  validateDocumentMetadata,
  createDocument,
  listDocuments,
  getDashboardSummary,
  getStorageSummary,
  getDocumentById,
  getDecryptedDocumentFile,
  updateDocument,
  renewDocument,
  deleteDocument,
};
