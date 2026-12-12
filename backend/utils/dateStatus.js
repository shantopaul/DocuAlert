/**
 * Expiry Date & Document Status Helpers
 * Validates YYYY-MM-DD strings, computes days remaining, assigns Valid/Expiring Soon/Expired,
 * and removes internal crypto IV/AuthTag fields before sending documents to the browser.
 */
'use strict';

const { DOCUMENT_STATUS, PRIORITY_RULES } = require('../config/constants');

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

// Parses a strict YYYY-MM-DD date into UTC midnight milliseconds, or null if invalid.
function parseIsoDateToUtcMs(dateStr) {
  if (typeof dateStr !== 'string') return null;
  const match = dateStr.trim().match(ISO_DATE_PATTERN);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  const utcMs = Date.UTC(year, month - 1, day);
  const check = new Date(utcMs);

  // Reject impossible dates like 2026-02-31 that JS Date rolls forward into March
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }

  return utcMs;
}

function isValidIsoDate(dateStr) {
  return parseIsoDateToUtcMs(dateStr) !== null;
}

// Normalizes today's local calendar date (or an optional reference date) to UTC midnight ms.
function getReferenceUtcMidnightMs(referenceDate) {
  if (typeof referenceDate === 'string') {
    const parsed = parseIsoDateToUtcMs(referenceDate);
    if (parsed !== null) return parsed;
  }
  const ref = referenceDate instanceof Date ? referenceDate : new Date();
  return Date.UTC(ref.getFullYear(), ref.getMonth(), ref.getDate());
}

// Returns integer days left until expiryDate (negative means overdue; null means no expiry set).
function getDaysRemaining(expiryDate, referenceDate) {
  if (!expiryDate) return null;
  const expiryMs = parseIsoDateToUtcMs(expiryDate);
  if (expiryMs === null) return null;

  const todayMs = getReferenceUtcMidnightMs(referenceDate);
  return Math.round((expiryMs - todayMs) / MS_PER_DAY);
}

// What: Determines whether a document is Valid, Expiring Soon, or Expired based on its priority window.
function computeDocumentStatus(expiryDate, priority = 'Medium', referenceDate) {
  const daysRemaining = getDaysRemaining(expiryDate, referenceDate);

  if (daysRemaining === null) {
    return { status: DOCUMENT_STATUS.VALID, daysRemaining: null, hasExpiry: false };
  }
  if (daysRemaining < 0) {
    return { status: DOCUMENT_STATUS.EXPIRED, daysRemaining, hasExpiry: true };
  }

  const rule = PRIORITY_RULES[priority] || PRIORITY_RULES.Medium;
  if (daysRemaining <= rule.expiringSoonDays) {
    return { status: DOCUMENT_STATUS.EXPIRING_SOON, daysRemaining, hasExpiry: true };
  }

  return { status: DOCUMENT_STATUS.VALID, daysRemaining, hasExpiry: true };
}

// Formats a stored document safely for API responses (strips encryption IV and AuthTag).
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

// Sorts documents so expired/soonest-expiring appear first, and no-expiry documents appear last.
function sortSoonestExpiringFirst(docs) {
  return [...docs].sort((a, b) => {
    const aHas = typeof a.daysRemaining === 'number';
    const bHas = typeof b.daysRemaining === 'number';

    if (aHas && bHas) {
      if (a.daysRemaining !== b.daysRemaining) return a.daysRemaining - b.daysRemaining;
      return String(a.name || '').localeCompare(String(b.name || ''));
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
