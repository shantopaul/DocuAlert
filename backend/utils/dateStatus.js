'use strict';

const {
  DOCUMENT_STATUS,
  PRIORITY_RULES,
} = require('../config/constants');

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Parses a strict YYYY-MM-DD string into a UTC-midnight timestamp (ms).
 * Returns null if the input is empty or not a valid calendar date.
 *
 * @param {string|null|undefined} dateStr
 * @returns {number|null}
 */
function parseIsoDateToUtcMs(dateStr) {
  if (typeof dateStr !== 'string') return null;
  const trimmed = dateStr.trim();
  const match = trimmed.match(ISO_DATE_PATTERN);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }

  const utcMs = Date.UTC(year, month - 1, day);
  const verify = new Date(utcMs);

  // Reject overflowed calendar dates such as 2026-02-31
  if (
    verify.getUTCFullYear() !== year ||
    verify.getUTCMonth() !== month - 1 ||
    verify.getUTCDate() !== day
  ) {
    return null;
  }

  return utcMs;
}

/**
 * Validates whether a string is a real YYYY-MM-DD calendar date.
 * @param {string} dateStr
 * @returns {boolean}
 */
function isValidIsoDate(dateStr) {
  return parseIsoDateToUtcMs(dateStr) !== null;
}

/**
 * Returns today's local calendar date normalized to UTC midnight (ms)
 * so day-level expiry calculations are consistent regardless of time of day.
 *
 * @param {Date|string} [referenceDate]
 * @returns {number}
 */
function getReferenceUtcMidnightMs(referenceDate) {
  if (typeof referenceDate === 'string') {
    const parsed = parseIsoDateToUtcMs(referenceDate);
    if (parsed !== null) return parsed;
  }

  const ref = referenceDate instanceof Date ? referenceDate : new Date();
  return Date.UTC(ref.getFullYear(), ref.getMonth(), ref.getDate());
}

/**
 * Formats a Date as YYYY-MM-DD using its local calendar fields.
 * @param {Date} [date]
 * @returns {string}
 */
function formatLocalIsoDate(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Calculates integer days from referenceDate until expiryDate.
 * Positive => days left; 0 => expires today; Negative => days overdue.
 *
 * @param {string|null|undefined} expiryDate
 * @param {Date|string} [referenceDate]
 * @returns {number|null}
 */
function getDaysRemaining(expiryDate, referenceDate) {
  if (!expiryDate) return null;
  const expiryMs = parseIsoDateToUtcMs(expiryDate);
  if (expiryMs === null) return null;

  const todayMs = getReferenceUtcMidnightMs(referenceDate);
  return Math.round((expiryMs - todayMs) / MS_PER_DAY);
}

/**
 * Resolves live document status ("Expired" | "Expiring Soon" | "Valid")
 * based on expiryDate and priority alert window.
 *
 * @param {string|null|undefined} expiryDate
 * @param {'High'|'Medium'|'Low'} [priority='Medium']
 * @param {Date|string} [referenceDate]
 * @returns {{ status: string, daysRemaining: number|null, hasExpiry: boolean }}
 */
function computeDocumentStatus(
  expiryDate,
  priority = 'Medium',
  referenceDate
) {
  const daysRemaining = getDaysRemaining(expiryDate, referenceDate);

  if (daysRemaining === null) {
    return {
      status: DOCUMENT_STATUS.VALID,
      daysRemaining: null,
      hasExpiry: false,
    };
  }

  if (daysRemaining < 0) {
    return {
      status: DOCUMENT_STATUS.EXPIRED,
      daysRemaining,
      hasExpiry: true,
    };
  }

  const rule = PRIORITY_RULES[priority] || PRIORITY_RULES.Medium;
  if (daysRemaining <= rule.expiringSoonDays) {
    return {
      status: DOCUMENT_STATUS.EXPIRING_SOON,
      daysRemaining,
      hasExpiry: true,
    };
  }

  return {
    status: DOCUMENT_STATUS.VALID,
    daysRemaining,
    hasExpiry: true,
  };
}

/**
 * Produces a client-safe document object with dynamically computed expiry status.
 * Strips internal crypto IV/AuthTag fields from API list/detail responses.
 *
 * @param {Object} doc
 * @param {Date|string} [referenceDate]
 * @returns {Object}
 */
function toPublicDocument(doc, referenceDate) {
  const computed = computeDocumentStatus(
    doc.expiryDate,
    doc.priority,
    referenceDate
  );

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

/**
 * Sorts documents so the soonest-expiring (and already expired) appear first.
 * Documents without an expiry date are placed at the end sorted by newest updatedAt.
 *
 * @param {Array<Object>} docs
 * @returns {Array<Object>}
 */
function sortSoonestExpiringFirst(docs) {
  return [...docs].sort((a, b) => {
    const aHas = typeof a.daysRemaining === 'number';
    const bHas = typeof b.daysRemaining === 'number';

    if (aHas && bHas) {
      if (a.daysRemaining !== b.daysRemaining) {
        return a.daysRemaining - b.daysRemaining;
      }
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
  formatLocalIsoDate,
  getDaysRemaining,
  computeDocumentStatus,
  toPublicDocument,
  sortSoonestExpiringFirst,
};
