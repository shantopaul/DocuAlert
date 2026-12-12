/**
 * Document Vault Routes (/api/documents)
 * Validates multipart uploads in RAM, enforces 200 MB quota, encrypts/decrypts via AES-256-GCM + R2,
 * renews, edits, deletes, filters, and computes Dashboard summary KPIs.
 */
'use strict';

const crypto = require('crypto');
const express = require('express');
const multer = require('multer');
const {
  CATEGORIES, DOCUMENT_TYPES, PRIORITIES, DOCUMENT_STATUS,
  PRIORITY_RULES, SMART_TYPE_DEFAULTS, CATEGORY_DEFAULT_PRIORITY, UPLOAD_LIMITS,
} = require('../config/constants');
const { readStore, updateStore } = require('../utils/storage');
const { encryptBuffer, decryptBuffer } = require('../utils/encryption');
const { buildVaultObjectKey, uploadEncryptedFile, downloadEncryptedFile, deleteEncryptedFile } = require('../utils/r2');
const { isValidIsoDate, parseIsoDateToUtcMs, getDaysRemaining, toPublicDocument, sortSoonestExpiringFirst } = require('../utils/dateStatus');
const { requireAuth } = require('./auth');
const { AppError, asyncHandler } = require('../middleware/errorHandler');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: UPLOAD_LIMITS.MAX_FILE_SIZE_BYTES, files: 1 },
  fileFilter: (_req, file, cb) =>
    UPLOAD_LIMITS.ALLOWED_MIME_TYPES.includes(file.mimetype)
      ? cb(null, true)
      : cb(new AppError(400, 'INVALID_FILE_TYPE', `Only JPG, PNG, WebP, and PDF files up to ${UPLOAD_LIMITS.MAX_FILE_SIZE_LABEL} are allowed.`)),
});

function hasValidMagicBytes(buf, mime) {
  if (!Buffer.isBuffer(buf) || buf.length < 4) return false;
  if (mime === 'image/jpeg') return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  if (mime === 'image/png') return buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  if (mime === 'image/webp') return buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP';
  return mime === 'application/pdf' && buf.length >= 5 && buf.subarray(0, 5).toString('ascii') === '%PDF-';
}

function uploadDocumentFile(required) {
  const parser = upload.single('file');
  return (req, res, next) => parser(req, res, (err) => {
    if (err) return next(err);
    if (!req.file) return required ? next(new AppError(400, 'FILE_REQUIRED', 'Please attach a document image or PDF file to upload.')) : next();
    if (!req.file.buffer?.length) return next(new AppError(400, 'EMPTY_FILE', 'Uploaded document file is empty.'));
    if (!hasValidMagicBytes(req.file.buffer, req.file.mimetype)) return next(new AppError(400, 'INVALID_FILE_SIGNATURE', 'File content does not match JPG, PNG, WebP, or PDF.'));
    req.file.safeOriginalName = String(req.file.originalname || 'document').replace(/[\\/]/g, '_').replace(/[^\w.\-\s()]/g, '').trim().slice(0, 120) || 'document';
    return next();
  });
}

function parseBool(v, fallback) {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'string') {
    const s = v.trim().toLowerCase();
    if (['true', 'yes', '1', 'on'].includes(s)) return true;
    if (['false', 'no', '0', 'off'].includes(s)) return false;
  }
  return fallback;
}

function validateMetadata(input = {}, existing = null) {
  const name = (input.name !== undefined ? String(input.name) : existing?.name || '').trim();
  if (!name || name.length > 120) throw new AppError(400, 'INVALID_DOCUMENT_NAME', 'Document name is required (max 120 chars).');

  const documentType = String(input.documentType || existing?.documentType || '').trim();
  if (!DOCUMENT_TYPES.includes(documentType)) throw new AppError(400, 'INVALID_DOCUMENT_TYPE', `Invalid document type.`);

  const defaults = SMART_TYPE_DEFAULTS[documentType] || SMART_TYPE_DEFAULTS.Other;
  const category = String(input.category || existing?.category || defaults.category).trim();
  if (!CATEGORIES.includes(category)) throw new AppError(400, 'INVALID_CATEGORY', 'Invalid category.');

  const defaultPriority = documentType === 'Other' ? CATEGORY_DEFAULT_PRIORITY[category] || defaults.priority : defaults.priority;
  const priority = String(input.priority || existing?.priority || defaultPriority).trim();
  if (!PRIORITIES.includes(priority)) throw new AppError(400, 'INVALID_PRIORITY', 'Invalid priority.');

  const isSensitive = input.isSensitive !== undefined ? parseBool(input.isSensitive, defaults.isSensitive) : Boolean(existing?.isSensitive ?? defaults.isSensitive);
  const reminderNeeded = input.reminderNeeded !== undefined ? parseBool(input.reminderNeeded, true) : Boolean(existing?.reminderNeeded ?? true);

  const issueDate = (input.issueDate !== undefined ? String(input.issueDate || '') : existing?.issueDate || '').trim() || null;
  if (issueDate && !isValidIsoDate(issueDate)) throw new AppError(400, 'INVALID_ISSUE_DATE', 'Issue date must be YYYY-MM-DD.');

  const expiryDate = (input.expiryDate !== undefined ? String(input.expiryDate || '') : existing?.expiryDate || '').trim() || null;
  if (expiryDate && !isValidIsoDate(expiryDate)) throw new AppError(400, 'INVALID_EXPIRY_DATE', 'Expiry date must be YYYY-MM-DD.');
  if (reminderNeeded && !expiryDate) throw new AppError(400, 'EXPIRY_DATE_REQUIRED', 'Expiry date is required when Reminder Needed is Yes.');
  if (issueDate && expiryDate && parseIsoDateToUtcMs(expiryDate) < parseIsoDateToUtcMs(issueDate)) {
    throw new AppError(400, 'INVALID_DATE_RANGE', 'Expiry date cannot be earlier than Issue date.');
  }

  const connectionNote = (input.connectionNote !== undefined ? String(input.connectionNote || '') : existing?.connectionNote || '').trim().slice(0, 500);
  return { name, documentType, category, isSensitive, issueDate, expiryDate, reminderNeeded, priority, connectionNote };
}

function computeStorageSummary(docs, userId) {
  let usedBytes = 0;
  let fileCount = 0;
  for (const d of docs || []) {
    if (userId && d.userId !== userId) continue;
    fileCount += 1;
    usedBytes += Math.max(0, Number(d.fileSize) || 0);
  }
  const maxBytes = UPLOAD_LIMITS.MAX_TOTAL_STORAGE_BYTES;
  return {
    usedBytes, maxBytes, freeBytes: Math.max(0, maxBytes - usedBytes),
    usedPercent: Math.min(100, Number(((usedBytes / maxBytes) * 100).toFixed(1))), fileCount,
    maxFileSizeBytes: UPLOAD_LIMITS.MAX_FILE_SIZE_BYTES, maxFileSizeLabel: UPLOAD_LIMITS.MAX_FILE_SIZE_LABEL, maxTotalStorageLabel: UPLOAD_LIMITS.MAX_TOTAL_STORAGE_LABEL,
  };
}

async function encryptAndUploadFile(docId, file, docs, replacedBytes, opts) {
  const { usedBytes, maxBytes, freeBytes } = computeStorageSummary(docs, opts.userId);
  if (usedBytes + Math.max(0, file.buffer.length - replacedBytes) > maxBytes) {
    throw new AppError(413, 'STORAGE_QUOTA_EXCEEDED', `Vault storage quota exceeded (${(freeBytes / 1048576).toFixed(2)} MB free).`);
  }
  const enc = encryptBuffer(file.buffer, opts.encryptionKey);
  const r2Key = buildVaultObjectKey(docId);
  await uploadEncryptedFile(r2Key, enc.encryptedBuffer, opts.r2Options);
  return {
    r2Key, originalFileName: file.safeOriginalName || file.originalname || 'document', mimeType: file.mimetype,
    fileSize: file.buffer.length, encryptionIv: enc.iv, encryptionAuthTag: enc.authTag, encryptionAlgorithm: enc.algorithm,
  };
}

async function syncDocumentReminder(doc, resetMilestones = false) {
  const now = new Date().toISOString();
  await updateStore('reminders', (reminders) => {
    if (!doc.reminderNeeded || !doc.expiryDate) return reminders.filter((r) => r.documentId !== doc.id);
    const rule = PRIORITY_RULES[doc.priority] || PRIORITY_RULES.Medium;
    const existing = reminders.find((r) => r.documentId === doc.id);
    if (!existing) {
      return [...reminders, {
        id: crypto.randomUUID(), userId: doc.userId || null, documentId: doc.id, documentName: doc.name,
        documentType: doc.documentType, category: doc.category, priority: doc.priority, expiryDate: doc.expiryDate,
        scheduleDays: [...rule.scheduleDays], channels: { ...rule.channels }, enabled: true, sentMilestones: [],
        lastNotifiedAt: null, createdAt: now, updatedAt: now,
      }];
    }
    return reminders.map((r) => (r.documentId === doc.id ? {
      ...existing, documentName: doc.name, documentType: doc.documentType, category: doc.category,
      priority: doc.priority, expiryDate: doc.expiryDate, scheduleDays: [...rule.scheduleDays], channels: { ...rule.channels },
      enabled: true, sentMilestones: resetMilestones ? [] : existing.sentMilestones || [], lastNotifiedAt: resetMilestones ? null : existing.lastNotifiedAt || null, updatedAt: now,
    } : r));
  });
}

async function listUserDocuments(filters = {}) {
  const docs = await readStore('documents');
  const q = filters.q ? String(filters.q).trim().toLowerCase() : '';
  const hasSens = filters.sensitive !== undefined && filters.sensitive !== '' && filters.sensitive !== 'All';
  const wantSens = hasSens ? parseBool(filters.sensitive, false) : false;

  const matched = [];
  for (const raw of docs) {
    if (filters.userId && raw.userId !== filters.userId) continue;
    const pub = toPublicDocument(raw);
    if (filters.status && filters.status !== 'All' && pub.status.toLowerCase() !== String(filters.status).trim().toLowerCase()) continue;
    if (filters.category && filters.category !== 'All' && pub.category.toLowerCase() !== String(filters.category).trim().toLowerCase()) continue;
    if (filters.priority && filters.priority !== 'All' && pub.priority.toLowerCase() !== String(filters.priority).trim().toLowerCase()) continue;
    if (hasSens && pub.isSensitive !== wantSens) continue;
    if (q && ![pub.name, pub.documentType, pub.category, pub.connectionNote || ''].some((v) => v.toLowerCase().includes(q))) continue;
    matched.push(pub);
  }
  return sortSoonestExpiringFirst(matched);
}

async function saveModifiedDoc(existing, patch, file, resetMilestones, opts) {
  let filePatch = {};
  let newR2Key = null;
  if (file?.buffer?.length > 0) {
    filePatch = await encryptAndUploadFile(existing.id, file, await readStore('documents'), Number(existing.fileSize) || 0, opts);
    newR2Key = filePatch.r2Key;
  }
  const updatedRecord = { ...existing, ...patch, ...filePatch, updatedAt: new Date().toISOString() };
  try {
    await updateStore('documents', (list) => list.map((d) => (d.id === existing.id ? updatedRecord : d)));
  } catch (err) {
    if (newR2Key) await deleteEncryptedFile(newR2Key, opts.r2Options).catch(() => {});
    throw err;
  }
  if (newR2Key && existing.r2Key && existing.r2Key !== newR2Key) {
    await deleteEncryptedFile(existing.r2Key, opts.r2Options).catch(() => {});
  }
  await syncDocumentReminder(updatedRecord, resetMilestones);
  return toPublicDocument(updatedRecord);
}

function createDocumentsRouter(runtimeOptions = {}) {
  const router = express.Router();
  if (!runtimeOptions.skipAuth) router.use(requireAuth);

  router.get('/dashboard', asyncHandler(async (req, res) => {
    const userId = req.user?.id;
    const [allDocs, rawDocs] = await Promise.all([listUserDocuments({ userId }), readStore('documents')]);
    const expiredDocs = [], expiringSoonDocs = [], validDocs = [], highPriorityDocs = [], upcomingDocs = [];
    const categoryBreakdown = Object.fromEntries(CATEGORIES.map((c) => [c, 0]));
    let sensitive = 0;

    for (const doc of allDocs) {
      if (doc.status === DOCUMENT_STATUS.EXPIRED) expiredDocs.push(doc);
      else if (doc.status === DOCUMENT_STATUS.EXPIRING_SOON) expiringSoonDocs.push(doc);
      else validDocs.push(doc);
      if (doc.priority === 'High') highPriorityDocs.push(doc);
      if (doc.isSensitive) sensitive += 1;
      if (doc.hasExpiry && doc.status !== DOCUMENT_STATUS.EXPIRED && upcomingDocs.length < 10) upcomingDocs.push(doc);
      categoryBreakdown[doc.category] = (categoryBreakdown[doc.category] || 0) + 1;
    }

    res.status(200).json({
      success: true,
      data: {
        counts: { total: allDocs.length, expired: expiredDocs.length, expiringSoon: expiringSoonDocs.length, valid: validDocs.length, highPriority: highPriorityDocs.length, sensitive },
        storage: computeStorageSummary(rawDocs, userId), expiredDocs, expiringSoonDocs, upcomingDocs, highPriorityDocs, categoryBreakdown,
      },
    });
  }));

  router.get('/storage', asyncHandler(async (req, res) => res.status(200).json({ success: true, data: computeStorageSummary(await readStore('documents'), req.user?.id) })));

  router.get('/', asyncHandler(async (req, res) => {
    const docs = await listUserDocuments({ userId: req.user?.id, status: req.query.status, category: req.query.category, priority: req.query.priority, sensitive: req.query.sensitive, q: req.query.q });
    res.status(200).json({ success: true, data: docs });
  }));

  router.post('/', uploadDocumentFile(true), asyncHandler(async (req, res) => {
    const meta = validateMetadata(req.body);
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const opts = { ...runtimeOptions, userId: req.user?.id };
    const fileFields = await encryptAndUploadFile(id, req.file, await readStore('documents'), 0, opts);

    const record = { id, userId: opts.userId || null, ...meta, ...fileFields, createdAt: now, updatedAt: now, lastRenewedAt: null };
    try {
      await updateStore('documents', (list) => [...list, record]);
    } catch (err) {
      await deleteEncryptedFile(fileFields.r2Key, opts.r2Options).catch(() => {});
      throw err;
    }
    await syncDocumentReminder(record, true);
    res.status(201).json({ success: true, data: toPublicDocument(record) });
  }));

  router.get('/:id/file', asyncHandler(async (req, res) => {
    const doc = (await readStore('documents')).find((d) => d.id === req.params.id && (!req.user?.id || d.userId === req.user.id));
    if (!doc) throw new AppError(404, 'DOCUMENT_NOT_FOUND', 'Document not found.');
    if (!doc.r2Key || !doc.encryptionIv || !doc.encryptionAuthTag) throw new AppError(404, 'DOCUMENT_FILE_NOT_FOUND', 'No encrypted file attached.');

    const cipher = await downloadEncryptedFile(doc.r2Key, runtimeOptions.r2Options);
    const plain = decryptBuffer(cipher, doc.encryptionIv, doc.encryptionAuthTag, runtimeOptions.encryptionKey);
    const disp = req.query.download === '1' || req.query.download === 'true' ? 'attachment' : 'inline';

    res.setHeader('Content-Type', doc.mimeType || 'application/octet-stream');
    res.setHeader('Content-Disposition', `${disp}; filename="${String(doc.originalFileName || `${doc.name}.bin`).replace(/"/g, '')}"`);
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.status(200).send(plain);
  }));

  router.get('/:id', asyncHandler(async (req, res) => {
    const found = (await readStore('documents')).find((d) => d.id === req.params.id && (!req.user?.id || d.userId === req.user.id));
    if (!found) throw new AppError(404, 'DOCUMENT_NOT_FOUND', 'Document not found.');
    res.status(200).json({ success: true, data: toPublicDocument(found) });
  }));

  router.put('/:id', uploadDocumentFile(false), asyncHandler(async (req, res) => {
    const existing = (await readStore('documents')).find((d) => d.id === req.params.id && (!req.user?.id || d.userId === req.user.id));
    if (!existing) throw new AppError(404, 'DOCUMENT_NOT_FOUND', 'Document not found.');
    const meta = validateMetadata(req.body, existing);
    const updated = await saveModifiedDoc(existing, meta, req.file, existing.expiryDate !== meta.expiryDate, { ...runtimeOptions, userId: req.user?.id });
    res.status(200).json({ success: true, data: updated });
  }));

  router.post('/:id/renew', uploadDocumentFile(false), asyncHandler(async (req, res) => {
    const existing = (await readStore('documents')).find((d) => d.id === req.params.id && (!req.user?.id || d.userId === req.user.id));
    if (!existing) throw new AppError(404, 'DOCUMENT_NOT_FOUND', 'Document not found.');

    const payload = req.body || {};
    const newExpiry = String(payload.expiryDate || '').trim();
    if (!newExpiry || !isValidIsoDate(newExpiry)) throw new AppError(400, 'INVALID_EXPIRY_DATE', 'Valid new expiry date (YYYY-MM-DD) required.');
    if (getDaysRemaining(newExpiry) < 0) throw new AppError(400, 'RENEWAL_DATE_IN_PAST', 'Renewed expiry date cannot be in the past.');

    const newIssue = payload.issueDate !== undefined && String(payload.issueDate).trim() ? String(payload.issueDate).trim() : existing.issueDate;
    if (newIssue && !isValidIsoDate(newIssue)) throw new AppError(400, 'INVALID_ISSUE_DATE', 'New issue date must be YYYY-MM-DD.');
    if (newIssue && parseIsoDateToUtcMs(newExpiry) < parseIsoDateToUtcMs(newIssue)) throw new AppError(400, 'INVALID_DATE_RANGE', 'New expiry date cannot be earlier than issue date.');

    const nextNote = payload.connectionNote !== undefined ? String(payload.connectionNote).trim().slice(0, 500) : existing.connectionNote;
    const renewed = await saveModifiedDoc(existing, { issueDate: newIssue || null, expiryDate: newExpiry, connectionNote: nextNote, lastRenewedAt: new Date().toISOString() }, req.file, true, { ...runtimeOptions, userId: req.user?.id });
    res.status(200).json({ success: true, data: renewed });
  }));

  router.delete('/:id', asyncHandler(async (req, res) => {
    const existing = (await readStore('documents')).find((d) => d.id === req.params.id && (!req.user?.id || d.userId === req.user.id));
    if (!existing) throw new AppError(404, 'DOCUMENT_NOT_FOUND', 'Document not found.');
    if (existing.r2Key) await deleteEncryptedFile(existing.r2Key, runtimeOptions.r2Options);
    await updateStore('documents', (list) => list.filter((d) => d.id !== req.params.id));
    await updateStore('reminders', (list) => list.filter((r) => r.documentId !== req.params.id));
    res.status(200).json({ success: true, data: { deleted: true, id: req.params.id, r2Deleted: Boolean(existing.r2Key) } });
  }));

  return router;
}

const defaultRouter = createDocumentsRouter();
defaultRouter.createDocumentsRouter = createDocumentsRouter;
module.exports = defaultRouter;
