'use strict';

/**
 * Core domain constants for DocuAlert.
 * Defines allowed categories, document types, priority schedules,
 * smart recommendation defaults, and file upload constraints.
 */

const CATEGORIES = Object.freeze([
  'Identity',
  'Travel',
  'Driving',
  'Education',
  'Professional',
  'Personal',
  'Other',
]);

const DOCUMENT_TYPES = Object.freeze([
  'NID',
  'Passport',
  'Driving License',
  'Certificate',
  'Birth Certificate',
  'Trade License',
  'Vehicle Document',
  'Other',
]);

const PRIORITIES = Object.freeze(['High', 'Medium', 'Low']);

const DOCUMENT_STATUS = Object.freeze({
  VALID: 'Valid',
  EXPIRING_SOON: 'Expiring Soon',
  EXPIRED: 'Expired',
});

/**
 * Priority-based reminder configuration:
 * - expiringSoonDays: threshold for dashboard "Expiring Soon" status
 * - scheduleDays: milestone offsets (days before expiry) to trigger alerts
 * - channels: notification channels activated for this priority
 */
const PRIORITY_RULES = Object.freeze({
  High: Object.freeze({
    expiringSoonDays: 30,
    scheduleDays: Object.freeze([60, 30, 15, 7, 3, 1, 0]),
    channels: Object.freeze({
      inApp: true,
      desktop: true,
      email: true,
      sms: true,
    }),
    description: 'Critical document — frequent early alerts via Email, In-App, Desktop, and SMS.',
  }),
  Medium: Object.freeze({
    expiringSoonDays: 30,
    scheduleDays: Object.freeze([30, 14, 7, 1, 0]),
    channels: Object.freeze({
      inApp: true,
      desktop: true,
      email: true,
      sms: false,
    }),
    description: 'Important document — standard alerts via Email, In-App, and Desktop.',
  }),
  Low: Object.freeze({
    expiringSoonDays: 14,
    scheduleDays: Object.freeze([14, 3, 0]),
    channels: Object.freeze({
      inApp: true,
      desktop: true,
      email: false,
      sms: false,
    }),
    description: 'Standard document — light reminders via In-App and Desktop.',
  }),
});

/**
 * Smart default mapping from Document Type to Category, Priority, and Sensitivity.
 * Used during Guided Upload and Smart Add Reminder suggestions.
 */
const SMART_TYPE_DEFAULTS = Object.freeze({
  Passport: Object.freeze({
    category: 'Travel',
    priority: 'High',
    isSensitive: true,
    reason: 'Passport renewal requires early lead time and strict identity protection (Email + SMS enabled).',
  }),
  NID: Object.freeze({
    category: 'Identity',
    priority: 'High',
    isSensitive: true,
    reason: 'National ID is a critical identity record requiring high-priority multi-channel alerts.',
  }),
  'Driving License': Object.freeze({
    category: 'Driving',
    priority: 'High',
    isSensitive: true,
    reason: 'An expired driving license can cause fines and renewal delays (Email + SMS enabled).',
  }),
  'Trade License': Object.freeze({
    category: 'Professional',
    priority: 'High',
    isSensitive: false,
    reason: 'Trade licenses require timely legal renewal to avoid business penalties.',
  }),
  'Vehicle Document': Object.freeze({
    category: 'Driving',
    priority: 'Medium',
    isSensitive: false,
    reason: 'Vehicle fitness, tax token, and insurance need timely renewal reminders.',
  }),
  'Birth Certificate': Object.freeze({
    category: 'Identity',
    priority: 'Medium',
    isSensitive: true,
    reason: 'Birth certificates are sensitive identity documents stored with AES-256 protection.',
  }),
  Certificate: Object.freeze({
    category: 'Education',
    priority: 'Low',
    isSensitive: false,
    reason: 'Academic and training certificates typically need light or storage-only tracking.',
  }),
  Other: Object.freeze({
    category: 'Other',
    priority: 'Low',
    isSensitive: false,
    reason: 'General custom document with lightweight In-App and Desktop reminders.',
  }),
});

/**
 * Fallback priority recommendation by Category when Document Type is "Other" or custom.
 */
const CATEGORY_DEFAULT_PRIORITY = Object.freeze({
  Identity: 'High',
  Travel: 'High',
  Driving: 'Medium',
  Professional: 'Medium',
  Education: 'Low',
  Personal: 'Low',
  Other: 'Low',
});

const UPLOAD_LIMITS = Object.freeze({
  MAX_FILE_SIZE_BYTES: 20 * 1024 * 1024, // 20 MB per document
  MAX_FILE_SIZE_LABEL: '20 MB',
  MAX_TOTAL_STORAGE_BYTES: 200 * 1024 * 1024, // 200 MB total vault quota
  MAX_TOTAL_STORAGE_LABEL: '200 MB',
  ALLOWED_MIME_TYPES: Object.freeze([
    'image/jpeg',
    'image/png',
    'image/webp',
    'application/pdf',
  ]),
});

const REMINDER_CHECK_INTERVAL_MS = 60 * 60 * 1000; // 1 hour

module.exports = {
  CATEGORIES,
  DOCUMENT_TYPES,
  PRIORITIES,
  DOCUMENT_STATUS,
  PRIORITY_RULES,
  SMART_TYPE_DEFAULTS,
  CATEGORY_DEFAULT_PRIORITY,
  UPLOAD_LIMITS,
  REMINDER_CHECK_INTERVAL_MS,
};
