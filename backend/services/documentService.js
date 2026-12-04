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

/**
 * Parses boolean-like values from JSON or multipart/form-data fields.
 * @param {*} value
 * @param {boolean} fallback
 * @returns {boolean}
 */
function parseBoolean(value, fallback) {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (['true', 'yes', '1', 'on'].includes(normalized)) return true;
    if (['false', 'no', '0', 'off'].includes(normalized)) return false;
  }
  return fallback;
}

/**
 * Resolves smart default category, priority, and sensitivity for a document type.
 * @param {string} documentType
 * @param {string} [category]
 */
function resolveSmartDefaults(documentType, category) {
  const typeDefaults =
    SMART_TYPE_DEFAULTS[documentType] || SMART_TYPE_DEFAULTS.Other;
  const resolvedCategory = category || typeDefaults.category;
  const resolvedPriority =
    documentType && documentType !== 'Other'
      ? typeDefaults.priority
      : CATEGORY_DEFAULT_PRIORITY[resolvedCategory] || typeDefaults.priority;

  return {
    category: resolvedCategory,
    priority: resolvedPriority,
    isSensitive: typeDefaults.isSensitive,
  };
}

/**
 * Validates and normalizes document metadata for create or update operations.
 * @param {Object} input
 * @param {Object} [existing]
 */
function validateDocumentMetadata(input = {}, existing = null) {
  const rawName =
    input.name !== undefined ? String(input.name).trim() : existing?.name || '';
  if (!rawName || rawName.length > 120) {
    throw new AppError(
      400,
      'INVALID_DOCUMENT_NAME',
      'Document name is required and must be 120 characters or fewer.'
    );
  }

  const documentType =
    input.documentType !== undefined && String(input.documentType).trim() !== ''
      ? String(input.documentType).trim()
      : existing?.documentType || '';

  if (!DOCUMENT_TYPES.includes(documentType)) {
    throw new AppError(
      400,
      'INVALID_DOCUMENT_TYPE',
      `Document type must be one of: ${DOCUMENT_TYPES.join(', ')}.`
    );
  }

  const requestedCategory =
    input.category !== undefined && String(input.category).trim() !== ''
      ? String(input.category).trim()
      : existing?.category || '';

  const defaults = resolveSmartDefaults(documentType, requestedCategory);
  const category = requestedCategory || defaults.category;

  if (!CATEGORIES.includes(category)) {
    throw new AppError(
      400,
      'INVALID_CATEGORY',
      `Category must be one of: ${CATEGORIES.join(', ')}.`
    );
  }

  const priority =
    input.priority !== undefined && String(input.priority).trim() !== ''
      ? String(input.priority).trim()
      : existing?.priority || defaults.priority;

  if (!PRIORITIES.includes(priority)) {
    throw new AppError(
      400,
      'INVALID_PRIORITY',
      `Priority must be one of: ${PRIORITIES.join(', ')}.`
    );
  }

  const isSensitive =
    input.isSensitive !== undefined
      ? parseBoolean(input.isSensitive, defaults.isSensitive)
      : existing
        ? Boolean(existing.isSensitive)
        : defaults.isSensitive;

  const reminderNeeded =
    input.reminderNeeded !== undefined
      ? parseBoolean(input.reminderNeeded, true)
      : existing
        ? Boolean(existing.reminderNeeded)
        : true;

  const rawIssueDate =
    input.issueDate !== undefined
      ? String(input.issueDate || '').trim()
      : existing?.issueDate || '';
  const issueDate = rawIssueDate || null;

  if (issueDate && !isValidIsoDate(issueDate)) {
    throw new AppError(
      400,
      'INVALID_ISSUE_DATE',
      'Issue date must be a valid calendar date in YYYY-MM-DD format.'
    );
  }

  const rawExpiryDate =
    input.expiryDate !== undefined
      ? String(input.expiryDate || '').trim()
      : existing?.expiryDate || '';
  const expiryDate = rawExpiryDate || null;

  if (expiryDate && !isValidIsoDate(expiryDate)) {
    throw new AppError(
      400,
      'INVALID_EXPIRY_DATE',
      'Expiry date must be a valid calendar date in YYYY-MM-DD format.'
    );
  }

  if (reminderNeeded && !expiryDate) {
    throw new AppError(
      400,
      'EXPIRY_DATE_REQUIRED',
      'Expiry date is required when Reminder Needed is set to Yes.'
    );
  }

  if (issueDate && expiryDate) {
    if (parseIsoDateToUtcMs(expiryDate) < parseIsoDateToUtcMs(issueDate)) {
      throw new AppError(
        400,
        'INVALID_DATE_RANGE',
        'Expiry date cannot be earlier than Issue date.'
      );
    }
  }

  const connectionNote =
    input.connectionNote !== undefined
      ? String(input.connectionNote || '').trim().slice(0, 500)
      : existing?.connectionNote || '';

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

/**
 * Synchronizes a document's linked reminder record in reminders.json.
 * @param {Object} doc
 * @param {{ resetMilestones?: boolean }} [options]
 */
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

function computeStorageSummary(docs, userId) {
  const userDocs = (docs || []).filter((d) => belongsToUser(d, userId));
  const usedBytes = userDocs.reduce(
    (sum, doc) => sum + Math.max(0, Number(doc.fileSize) || 0),
    0
  );
  const maxBytes = UPLOAD_LIMITS.MAX_TOTAL_STORAGE_BYTES;
  const freeBytes = Math.max(0, maxBytes - usedBytes);
  const usedPercent = Math.min(
    100,
    Number(((usedBytes / maxBytes) * 100).toFixed(1))
  );

  return {
    usedBytes,
    maxBytes,
    freeBytes,
    usedPercent,
    fileCount: userDocs.length,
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

async function getStorageSummary(userId) {
  const docs = await readStore('documents');
  return computeStorageSummary(docs, userId);
}

/**
 * Creates a new document: validates metadata, checks 200 MB vault quota,
 * encrypts file via AES-256-GCM in memory, uploads ciphertext to Cloudflare R2,
 * saves metadata, and attaches smart reminder if requested.
 */
async function createDocument(payload, file, runtimeOptions = {}) {
  if (!file || !Buffer.isBuffer(file.buffer) || file.buffer.length === 0) {
    throw new AppError(
      400,
      'FILE_REQUIRED',
      'A document image or PDF file is required.'
    );
  }

  const meta = validateDocumentMetadata(payload);
  const existingDocs = await readStore('documents');
  assertStorageQuota({
    incomingBytes: file.buffer.length,
    replacedBytes: 0,
    docs: existingDocs,
    userId: runtimeOptions.userId,
  });

  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  // Mandatory AES-256-GCM encryption in memory before upload
  const { encryptedBuffer, iv, authTag, algorithm } = encryptBuffer(
    file.buffer,
    runtimeOptions.encryptionKey
  );

  // Store ciphertext exclusively in private Cloudflare R2 bucket
  const r2Key = buildVaultObjectKey(id);
  await uploadEncryptedFile(r2Key, encryptedBuffer, runtimeOptions.r2Options);

  const record = {
    id,
    userId: runtimeOptions.userId || null,
    ...meta,
    r2Key,
    originalFileName: file.safeOriginalName || file.originalname || 'document',
    mimeType: file.mimetype,
    fileSize: file.buffer.length,
    encryptionIv: iv,
    encryptionAuthTag: authTag,
    encryptionAlgorithm: algorithm,
    createdAt: now,
    updatedAt: now,
    lastRenewedAt: null,
  };

  try {
    await updateStore('documents', (docs) => [...docs, record]);
  } catch (err) {
    // Prevent orphaned ciphertext object in R2 if metadata write fails
    try {
      await deleteEncryptedFile(r2Key, runtimeOptions.r2Options);
    } catch (_) {
      // Ignore rollback cleanup failure
    }
    throw err;
  }

  await syncDocumentReminder(record, { resetMilestones: true });
  return toPublicDocument(record);
}

/**
 * Lists documents with dynamic expiry status, optional filtering, and soonest-first sorting.
 */
async function listDocuments(filters = {}) {
  const docs = await readStore('documents');
  let enriched = docs
    .filter((doc) => belongsToUser(doc, filters.userId))
    .map((doc) => toPublicDocument(doc));

  if (filters.status && filters.status !== 'All') {
    const target = String(filters.status).trim().toLowerCase();
    enriched = enriched.filter((d) => d.status.toLowerCase() === target);
  }

  if (filters.category && filters.category !== 'All') {
    const target = String(filters.category).trim().toLowerCase();
    enriched = enriched.filter((d) => d.category.toLowerCase() === target);
  }

  if (filters.priority && filters.priority !== 'All') {
    const target = String(filters.priority).trim().toLowerCase();
    enriched = enriched.filter((d) => d.priority.toLowerCase() === target);
  }

  if (
    filters.sensitive !== undefined &&
    filters.sensitive !== '' &&
    filters.sensitive !== 'All'
  ) {
    const wantSensitive = parseBoolean(filters.sensitive, false);
    enriched = enriched.filter((d) => d.isSensitive === wantSensitive);
  }

  if (filters.q && String(filters.q).trim()) {
    const needle = String(filters.q).trim().toLowerCase();
    enriched = enriched.filter(
      (d) =>
        d.name.toLowerCase().includes(needle) ||
        d.documentType.toLowerCase().includes(needle) ||
        d.category.toLowerCase().includes(needle) ||
        (d.connectionNote || '').toLowerCase().includes(needle)
    );
  }

  return sortSoonestExpiringFirst(enriched);
}

/**
 * Computes dashboard KPIs, urgent expired items, upcoming deadlines, and High-priority watchlist.
 */
async function getDashboardSummary(userId) {
  const allDocs = await listDocuments({ userId });

  const expiredDocs = allDocs.filter(
    (d) => d.status === DOCUMENT_STATUS.EXPIRED
  );
  const expiringSoonDocs = allDocs.filter(
    (d) => d.status === DOCUMENT_STATUS.EXPIRING_SOON
  );
  const validDocs = allDocs.filter((d) => d.status === DOCUMENT_STATUS.VALID);
  const highPriorityDocs = allDocs.filter((d) => d.priority === 'High');
  const sensitiveCount = allDocs.filter((d) => d.isSensitive).length;

  // Soonest upcoming expiries (non-expired documents that have an expiry date)
  const upcomingDocs = allDocs
    .filter((d) => d.hasExpiry && d.status !== DOCUMENT_STATUS.EXPIRED)
    .slice(0, 10);

  const categoryBreakdown = {};
  for (const cat of CATEGORIES) {
    categoryBreakdown[cat] = 0;
  }
  for (const doc of allDocs) {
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

/**
 * Fetches metadata for a single document by ID.
 */
async function getDocumentById(id, userId) {
  const docs = await readStore('documents');
  const found = docs.find((d) => d.id === id && belongsToUser(d, userId));
  if (!found) {
    throw new AppError(404, 'DOCUMENT_NOT_FOUND', 'Document not found.');
  }
  return toPublicDocument(found);
}

/**
 * Fetches an encrypted document blob from Cloudflare R2 and decrypts it in memory.
 */
async function getDecryptedDocumentFile(id, runtimeOptions = {}) {
  const docs = await readStore('documents');
  const doc = docs.find(
    (d) => d.id === id && belongsToUser(d, runtimeOptions.userId)
  );

  if (!doc) {
    throw new AppError(404, 'DOCUMENT_NOT_FOUND', 'Document not found.');
  }

  if (!doc.r2Key || !doc.encryptionIv || !doc.encryptionAuthTag) {
    throw new AppError(
      404,
      'DOCUMENT_FILE_NOT_FOUND',
      'No encrypted file is associated with this document.'
    );
  }

  const encryptedBuffer = await downloadEncryptedFile(
    doc.r2Key,
    runtimeOptions.r2Options
  );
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

/**
 * Updates document metadata and optionally replaces the encrypted file on Cloudflare R2.
 */
async function updateDocument(id, payload, file, runtimeOptions = {}) {
  const docs = await readStore('documents');
  const existing = docs.find(
    (d) => d.id === id && belongsToUser(d, runtimeOptions.userId)
  );

  if (!existing) {
    throw new AppError(404, 'DOCUMENT_NOT_FOUND', 'Document not found.');
  }

  const meta = validateDocumentMetadata(payload, existing);
  const now = new Date().toISOString();

  let filePatch = {};
  let newR2Key = null;
  const oldR2Key = existing.r2Key;

  if (file && Buffer.isBuffer(file.buffer) && file.buffer.length > 0) {
    assertStorageQuota({
      incomingBytes: file.buffer.length,
      replacedBytes: Number(existing.fileSize) || 0,
      docs,
      userId: runtimeOptions.userId,
    });

    const { encryptedBuffer, iv, authTag, algorithm } = encryptBuffer(
      file.buffer,
      runtimeOptions.encryptionKey
    );
    newR2Key = buildVaultObjectKey(id);
    await uploadEncryptedFile(
      newR2Key,
      encryptedBuffer,
      runtimeOptions.r2Options
    );

    filePatch = {
      r2Key: newR2Key,
      originalFileName: file.safeOriginalName || file.originalname || 'document',
      mimeType: file.mimetype,
      fileSize: file.buffer.length,
      encryptionIv: iv,
      encryptionAuthTag: authTag,
      encryptionAlgorithm: algorithm,
    };
  }

  const updatedRecord = {
    ...existing,
    ...meta,
    ...filePatch,
    updatedAt: now,
  };

  try {
    await updateStore('documents', (current) =>
      current.map((d) => (d.id === id ? updatedRecord : d))
    );
  } catch (err) {
    if (newR2Key) {
      try {
        await deleteEncryptedFile(newR2Key, runtimeOptions.r2Options);
      } catch (_) {
        // Ignore rollback error
      }
    }
    throw err;
  }

  // Delete previous R2 blob only after replacement succeeded and persisted
  if (newR2Key && oldR2Key && oldR2Key !== newR2Key) {
    try {
      await deleteEncryptedFile(oldR2Key, runtimeOptions.r2Options);
    } catch (err) {
      console.warn(
        `[DocuAlert Warning] Could not delete superseded R2 object ${oldR2Key}:`,
        err.message
      );
    }
  }

  const expiryChanged = existing.expiryDate !== updatedRecord.expiryDate;
  await syncDocumentReminder(updatedRecord, { resetMilestones: expiryChanged });

  return toPublicDocument(updatedRecord);
}

/**
 * Renews an expired or expiring document with a new expiry date (and optional new scan),
 * resetting reminder milestones and transitioning status back to Valid.
 */
async function renewDocument(id, payload = {}, file, runtimeOptions = {}) {
  const docs = await readStore('documents');
  const existing = docs.find(
    (d) => d.id === id && belongsToUser(d, runtimeOptions.userId)
  );

  if (!existing) {
    throw new AppError(404, 'DOCUMENT_NOT_FOUND', 'Document not found.');
  }

  const newExpiryDate = String(payload.expiryDate || '').trim();
  if (!newExpiryDate || !isValidIsoDate(newExpiryDate)) {
    throw new AppError(
      400,
      'INVALID_EXPIRY_DATE',
      'A valid new expiry date (YYYY-MM-DD) is required to renew this document.'
    );
  }

  if (getDaysRemaining(newExpiryDate) < 0) {
    throw new AppError(
      400,
      'RENEWAL_DATE_IN_PAST',
      'The renewed expiry date cannot be in the past.'
    );
  }

  const newIssueDate =
    payload.issueDate !== undefined && String(payload.issueDate).trim() !== ''
      ? String(payload.issueDate).trim()
      : existing.issueDate;

  if (newIssueDate && !isValidIsoDate(newIssueDate)) {
    throw new AppError(
      400,
      'INVALID_ISSUE_DATE',
      'New issue date must be a valid calendar date in YYYY-MM-DD format.'
    );
  }

  if (
    newIssueDate &&
    parseIsoDateToUtcMs(newExpiryDate) < parseIsoDateToUtcMs(newIssueDate)
  ) {
    throw new AppError(
      400,
      'INVALID_DATE_RANGE',
      'New expiry date cannot be earlier than issue date.'
    );
  }

  const now = new Date().toISOString();
  let filePatch = {};
  let newR2Key = null;
  const oldR2Key = existing.r2Key;

  if (file && Buffer.isBuffer(file.buffer) && file.buffer.length > 0) {
    const allDocs = await readStore('documents');
    assertStorageQuota({
      incomingBytes: file.buffer.length,
      replacedBytes: Number(existing.fileSize) || 0,
      docs: allDocs,
      userId: runtimeOptions.userId,
    });

    const { encryptedBuffer, iv, authTag, algorithm } = encryptBuffer(
      file.buffer,
      runtimeOptions.encryptionKey
    );
    newR2Key = buildVaultObjectKey(id);
    await uploadEncryptedFile(
      newR2Key,
      encryptedBuffer,
      runtimeOptions.r2Options
    );

    filePatch = {
      r2Key: newR2Key,
      originalFileName: file.safeOriginalName || file.originalname || 'document',
      mimeType: file.mimetype,
      fileSize: file.buffer.length,
      encryptionIv: iv,
      encryptionAuthTag: authTag,
      encryptionAlgorithm: algorithm,
    };
  }

  const renewedRecord = {
    ...existing,
    issueDate: newIssueDate || null,
    expiryDate: newExpiryDate,
    connectionNote:
      payload.connectionNote !== undefined
        ? String(payload.connectionNote).trim().slice(0, 500)
        : existing.connectionNote,
    ...filePatch,
    lastRenewedAt: now,
    updatedAt: now,
  };

  try {
    await updateStore('documents', (current) =>
      current.map((d) => (d.id === id ? renewedRecord : d))
    );
  } catch (err) {
    if (newR2Key) {
      try {
        await deleteEncryptedFile(newR2Key, runtimeOptions.r2Options);
      } catch (_) {
        // Ignore rollback failure
      }
    }
    throw err;
  }

  if (newR2Key && oldR2Key && oldR2Key !== newR2Key) {
    try {
      await deleteEncryptedFile(oldR2Key, runtimeOptions.r2Options);
    } catch (err) {
      console.warn(
        `[DocuAlert Warning] Could not delete old R2 object ${oldR2Key} after renewal:`,
        err.message
      );
    }
  }

  // Reset sent reminder milestones so alerts re-arm for the new renewal cycle
  await syncDocumentReminder(renewedRecord, { resetMilestones: true });

  return toPublicDocument(renewedRecord);
}

/**
 * Permanently deletes a document: deletes encrypted blob from Cloudflare R2 first,
 * then removes metadata and linked reminders.
 */
async function deleteDocument(id, runtimeOptions = {}) {
  const docs = await readStore('documents');
  const existing = docs.find(
    (d) => d.id === id && belongsToUser(d, runtimeOptions.userId)
  );

  if (!existing) {
    throw new AppError(404, 'DOCUMENT_NOT_FOUND', 'Document not found.');
  }

  let r2Deleted = false;
  if (existing.r2Key) {
    await deleteEncryptedFile(existing.r2Key, runtimeOptions.r2Options);
    r2Deleted = true;
  }

  await updateStore('documents', (current) => current.filter((d) => d.id !== id));
  await updateStore('reminders', (reminders) =>
    reminders.filter((r) => r.documentId !== id)
  );

  return {
    deleted: true,
    id,
    r2Deleted,
  };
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
