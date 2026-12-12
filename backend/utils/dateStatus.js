/**
 * Expiry Date & Document Status Helpers
 * Validates YYYY-MM-DD dates, computes days left, assigns Valid/Expiring Soon/Expired,
 * and strips internal crypto fields before sending documents to the frontend.
 */
'use strict';

const { DOCUMENT_STATUS, PRIORITY_RULES } = require('../config/constants');

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function parseIsoDateToUtcMs(dateStr) {
  if (typeof dateStr !== 'string') return null;
  const m = dateStr.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;

  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  const utcMs = Date.UTC(year, month - 1, day);
  const check = new Date(utcMs);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
    return null;
  }
  return utcMs;
}

function isValidIsoDate(dateStr) {
  return parseIsoDateToUtcMs(dateStr) !== null;
}

function getDaysRemaining(expiryDate, referenceDate) {
  const expiryMs = parseIsoDateToUtcMs(expiryDate);
  if (expiryMs === null) return null;

  const refParsed = typeof referenceDate === 'string' ? parseIsoDateToUtcMs(referenceDate) : null;
  const now = referenceDate instanceof Date ? referenceDate : new Date();
  const todayMs = refParsed !== null ? refParsed : Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((expiryMs - todayMs) / MS_PER_DAY);
}

function computeDocumentStatus(expiryDate, priority = 'Medium', referenceDate) {
  const daysRemaining = getDaysRemaining(expiryDate, referenceDate);
  if (daysRemaining === null) return { status: DOCUMENT_STATUS.VALID, daysRemaining: null, hasExpiry: false };
  if (daysRemaining < 0) return { status: DOCUMENT_STATUS.EXPIRED, daysRemaining, hasExpiry: true };

  const rule = PRIORITY_RULES[priority] || PRIORITY_RULES.Medium;
  const status = daysRemaining <= rule.expiringSoonDays ? DOCUMENT_STATUS.EXPIRING_SOON : DOCUMENT_STATUS.VALID;
  return { status, daysRemaining, hasExpiry: true };
}

function toPublicDocument(doc, referenceDate) {
  const computed = computeDocumentStatus(doc.expiryDate, doc.priority, referenceDate);
  return {
    id: doc.id,
    name: doc.name,
    documentType: doc.documentType,
    category: doc.category,
    isSensitive: Boolean(doc.isSensitive),
    issueDate: doc.issueDate || null,
    expiryDate: doc.expiryDate || null,
    reminderNeeded: Boolean(doc.reminderNeeded),
    priority: doc.priority,
    connectionNote: doc.connectionNote || '',
    hasFile: Boolean(doc.r2Key),
    originalFileName: doc.originalFileName || null,
    mimeType: doc.mimeType || null,
    fileSize: doc.fileSize || null,
    encryptionAlgorithm: doc.encryptionAlgorithm || 'aes-256-gcm',
    storageProvider: doc.r2Key ? 'cloudflare-r2' : null,
    status: computed.status,
    daysRemaining: computed.daysRemaining,
    hasExpiry: computed.hasExpiry,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
    lastRenewedAt: doc.lastRenewedAt || null,
  };
}

function sortSoonestExpiringFirst(docs) {
  return [...docs].sort((a, b) => {
    const aHas = typeof a.daysRemaining === 'number';
    const bHas = typeof b.daysRemaining === 'number';
    if (aHas && bHas) {
      return a.daysRemaining !== b.daysRemaining
        ? a.daysRemaining - b.daysRemaining
        : String(a.name || '').localeCompare(String(b.name || ''));
    }
    if (aHas) return -1;
    if (bHas) return 1;
    return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
  });
}

module.exports = {
  parseIsoDateToUtcMs,
  isValidIsoDate,
  getDaysRemaining,
  computeDocumentStatus,
  toPublicDocument,
  sortSoonestExpiringFirst,
};
