/**
 * Reminder Scheduler & Recommendation Service
 * Suggests priority/channels by document type, manages reminder CRUD, and runs
 * milestone expiry checks without repeating alerts already sent in the current cycle.
 */
'use strict';

const crypto = require('crypto');
const {
  CATEGORIES,
  DOCUMENT_TYPES,
  PRIORITIES,
  PRIORITY_RULES,
  SMART_TYPE_DEFAULTS,
  CATEGORY_DEFAULT_PRIORITY,
  REMINDER_CHECK_INTERVAL_MS,
} = require('../config/constants');
const { readStore, updateStore } = require('../utils/storage');
const { computeDocumentStatus, sortSoonestExpiringFirst } = require('../utils/dateStatus');
const notificationService = require('./notification');
const { AppError } = require('../middleware/errorHandler');

let schedulerTimer = null;

// What: Recommends priority level, alert milestones, and channels (Email/SMS) for a document type.
function suggestReminderConfig(input = {}) {
  const rawType = String(input.documentType || '').trim();
  const rawCategory = String(input.category || '').trim();

  const documentType = DOCUMENT_TYPES.includes(rawType) ? rawType : 'Other';
  const typeDefaults = SMART_TYPE_DEFAULTS[documentType] || SMART_TYPE_DEFAULTS.Other;
  const category = CATEGORIES.includes(rawCategory) ? rawCategory : typeDefaults.category;

  let priority;
  let reason;
  if (documentType !== 'Other' && SMART_TYPE_DEFAULTS[documentType]) {
    priority = typeDefaults.priority;
    reason = typeDefaults.reason;
  } else {
    priority = CATEGORY_DEFAULT_PRIORITY[category] || 'Low';
    reason = `Recommended ${priority} priority based on the "${category}" category.`;
  }

  const rule = PRIORITY_RULES[priority] || PRIORITY_RULES.Low;
  return {
    documentType,
    category,
    priority,
    isSensitive: Boolean(typeDefaults.isSensitive),
    expiringSoonDays: rule.expiringSoonDays,
    scheduleDays: [...rule.scheduleDays],
    channels: { ...rule.channels },
    description: rule.description,
    reason,
  };
}

// Finds the smallest due milestone (in days) that has not been sent yet, or 'expired'.
function determineDueMilestone(daysRemaining, scheduleDays = [], sentMilestones = []) {
  if (typeof daysRemaining !== 'number') return null;
  const sentSet = new Set(sentMilestones);

  if (daysRemaining < 0) {
    return sentSet.has('expired') ? null : 'expired';
  }

  const sortedAsc = scheduleDays
    .map(Number)
    .filter((n) => Number.isFinite(n) && n >= 0)
    .sort((a, b) => a - b);

  for (const threshold of sortedAsc) {
    if (daysRemaining <= threshold) {
      return sentSet.has(threshold) ? null : threshold;
    }
  }
  return null;
}

function computeNextMilestone(daysRemaining, scheduleDays = [], sentMilestones = []) {
  if (typeof daysRemaining !== 'number') return null;
  if (daysRemaining < 0) return 'expired';

  const sentSet = new Set(sentMilestones);
  const nums = scheduleDays.map(Number);

  const upcomingDesc = nums.filter((m) => m <= daysRemaining && !sentSet.has(m)).sort((a, b) => b - a);
  if (upcomingDesc.length > 0) return upcomingDesc[0];

  const largerAsc = nums.filter((m) => m >= daysRemaining && !sentSet.has(m)).sort((a, b) => a - b);
  return largerAsc.length > 0 ? largerAsc[0] : null;
}

// What: Lists reminders for the user enriched with live expiry status and days remaining.
async function listReminders(referenceDate, userId) {
  const [reminders, documents] = await Promise.all([
    readStore('reminders'),
    readStore('documents'),
  ]);

  const docMap = new Map();
  for (const d of documents) {
    if (!userId || d.userId === userId) {
      docMap.set(d.id, d);
    }
  }

  const enriched = [];
  for (const r of reminders) {
    const doc = docMap.get(r.documentId);
    if (!doc) continue;

    const computed = computeDocumentStatus(doc.expiryDate, r.priority || doc.priority, referenceDate);
    const rule = PRIORITY_RULES[r.priority] || PRIORITY_RULES.Medium;
    const scheduleDays = r.scheduleDays || [...rule.scheduleDays];

    enriched.push({
      ...r,
      documentName: doc.name,
      documentType: doc.documentType,
      category: doc.category,
      expiryDate: doc.expiryDate,
      isSensitive: Boolean(doc.isSensitive),
      status: computed.status,
      daysRemaining: computed.daysRemaining,
      channels: r.channels || { ...rule.channels },
      scheduleDays,
      nextMilestone: computeNextMilestone(computed.daysRemaining, scheduleDays, r.sentMilestones || []),
    });
  }

  return sortSoonestExpiringFirst(enriched);
}

// What: Attaches or updates a smart reminder for an existing document that has an expiry date.
async function createReminder(payload = {}, userId) {
  const documentId = String(payload.documentId || '').trim();
  if (!documentId) {
    throw new AppError(400, 'DOCUMENT_ID_REQUIRED', 'Select a document to attach a reminder.');
  }

  const documents = await readStore('documents');
  const doc = documents.find((d) => d.id === documentId && (!userId || d.userId === userId));
  if (!doc) {
    throw new AppError(404, 'DOCUMENT_NOT_FOUND', 'Document not found.');
  }
  if (!doc.expiryDate) {
    throw new AppError(400, 'EXPIRY_DATE_REQUIRED', 'This document has no expiry date. Add an expiry date before setting a reminder.');
  }

  const suggestion = suggestReminderConfig({ documentType: doc.documentType, category: doc.category });
  const requestedPriority = payload.priority ? String(payload.priority).trim() : '';
  const priority = PRIORITIES.includes(requestedPriority) ? requestedPriority : suggestion.priority;
  const rule = PRIORITY_RULES[priority] || PRIORITY_RULES.Medium;
  const enabled = payload.enabled !== undefined ? Boolean(payload.enabled) : true;
  const now = new Date().toISOString();

  let savedReminder = null;
  await updateStore('reminders', (reminders) => {
    const idx = reminders.findIndex((r) => r.documentId === doc.id);
    if (idx !== -1) {
      const next = [...reminders];
      savedReminder = {
        ...next[idx],
        documentName: doc.name,
        documentType: doc.documentType,
        category: doc.category,
        expiryDate: doc.expiryDate,
        priority,
        scheduleDays: [...rule.scheduleDays],
        channels: { ...rule.channels },
        enabled,
        updatedAt: now,
      };
      next[idx] = savedReminder;
      return next;
    }

    savedReminder = {
      id: crypto.randomUUID(),
      userId: doc.userId || userId || null,
      documentId: doc.id,
      documentName: doc.name,
      documentType: doc.documentType,
      category: doc.category,
      expiryDate: doc.expiryDate,
      priority,
      scheduleDays: [...rule.scheduleDays],
      channels: { ...rule.channels },
      enabled,
      sentMilestones: [],
      lastNotifiedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    return [...reminders, savedReminder];
  });

  await updateStore('documents', (list) =>
    list.map((d) => (d.id === doc.id ? { ...d, reminderNeeded: true, priority, updatedAt: now } : d))
  );

  const computed = computeDocumentStatus(doc.expiryDate, priority);
  return {
    ...savedReminder,
    status: computed.status,
    daysRemaining: computed.daysRemaining,
    smartRecommendation: suggestion,
  };
}

// What: Updates priority, pause/resume state, or resets milestones on a reminder.
async function updateReminder(id, payload = {}, userId) {
  const reminders = await readStore('reminders');
  const existing = reminders.find((r) => r.id === id && (!userId || r.userId === userId));
  if (!existing) {
    throw new AppError(404, 'REMINDER_NOT_FOUND', 'Reminder not found.');
  }

  let priority = existing.priority;
  if (payload.priority !== undefined) {
    const candidate = String(payload.priority).trim();
    if (!PRIORITIES.includes(candidate)) {
      throw new AppError(400, 'INVALID_PRIORITY', `Priority must be one of: ${PRIORITIES.join(', ')}.`);
    }
    priority = candidate;
  }

  const rule = PRIORITY_RULES[priority] || PRIORITY_RULES.Medium;
  const enabled = payload.enabled !== undefined ? Boolean(payload.enabled) : Boolean(existing.enabled);
  const resetMilestones = Boolean(payload.resetMilestones);
  const now = new Date().toISOString();

  const updatedRecord = {
    ...existing,
    priority,
    scheduleDays: [...rule.scheduleDays],
    channels: { ...rule.channels },
    enabled,
    sentMilestones: resetMilestones ? [] : existing.sentMilestones || [],
    lastNotifiedAt: resetMilestones ? null : existing.lastNotifiedAt || null,
    updatedAt: now,
  };

  await updateStore('reminders', (list) => list.map((r) => (r.id === id ? updatedRecord : r)));
  await updateStore('documents', (docs) =>
    docs.map((d) => (d.id === existing.documentId ? { ...d, priority, reminderNeeded: enabled, updatedAt: now } : d))
  );

  const computed = computeDocumentStatus(updatedRecord.expiryDate, priority);
  return { ...updatedRecord, status: computed.status, daysRemaining: computed.daysRemaining };
}

// What: Deletes a reminder and marks reminderNeeded = false on its document.
async function deleteReminder(id, userId) {
  const reminders = await readStore('reminders');
  const existing = reminders.find((r) => r.id === id && (!userId || r.userId === userId));
  if (!existing) {
    throw new AppError(404, 'REMINDER_NOT_FOUND', 'Reminder not found.');
  }

  await updateStore('reminders', (list) => list.filter((r) => r.id !== id));
  await updateStore('documents', (docs) =>
    docs.map((d) =>
      d.id === existing.documentId
        ? { ...d, reminderNeeded: false, updatedAt: new Date().toISOString() }
        : d
    )
  );
  return { deleted: true, id };
}

// What: Scans enabled reminders and sends due notifications once per milestone.
async function checkExpiringDocuments(options = {}) {
  const [reminders, documents, users, legacyUser] = await Promise.all([
    readStore('reminders'),
    readStore('documents'),
    readStore('users'),
    readStore('user'),
  ]);

  const userMap = new Map();
  for (const u of users) userMap.set(u.id, u);

  const docMap = new Map();
  for (const d of documents) {
    if (!options.userId || d.userId === options.userId) {
      docMap.set(d.id, d);
    }
  }

  const activeReminders = [];
  for (const r of reminders) {
    if (r.enabled !== false && docMap.has(r.documentId)) {
      activeReminders.push(r);
    }
  }

  const triggeredNotifications = [];
  const milestoneUpdates = new Map();
  const checkedAt = new Date().toISOString();

  for (const reminder of activeReminders) {
    const doc = docMap.get(reminder.documentId);
    if (!doc || !doc.expiryDate) continue;

    const owner = (doc.userId && userMap.get(doc.userId)) || legacyUser;
    const priority = reminder.priority || doc.priority || 'Medium';
    const rule = PRIORITY_RULES[priority] || PRIORITY_RULES.Medium;
    const scheduleDays =
      Array.isArray(reminder.scheduleDays) && reminder.scheduleDays.length > 0
        ? reminder.scheduleDays
        : rule.scheduleDays;

    const computed = computeDocumentStatus(doc.expiryDate, priority, options.referenceDate);
    const dueMilestone = determineDueMilestone(
      computed.daysRemaining,
      scheduleDays,
      reminder.sentMilestones || []
    );
    if (dueMilestone === null) continue;

    const notification = await notificationService.dispatchExpiryNotification(
      {
        userId: doc.userId || null,
        documentId: doc.id,
        reminderId: reminder.id,
        documentName: doc.name,
        documentType: doc.documentType,
        category: doc.category,
        priority,
        expiryDate: doc.expiryDate,
        daysRemaining: computed.daysRemaining,
        status: computed.status,
        milestone: dueMilestone,
      },
      { user: owner, transporter: options.transporter, smsSender: options.smsSender }
    );

    triggeredNotifications.push(notification);
    milestoneUpdates.set(reminder.id, {
      sentMilestones: [...(reminder.sentMilestones || []), dueMilestone],
      lastNotifiedAt: checkedAt,
    });
  }

  if (milestoneUpdates.size > 0) {
    await updateStore('reminders', (list) =>
      list.map((r) => {
        const patch = milestoneUpdates.get(r.id);
        return patch ? { ...r, ...patch, updatedAt: checkedAt } : r;
      })
    );
  }

  return {
    checkedAt,
    totalActiveReminders: activeReminders.length,
    alertsTriggered: triggeredNotifications.length,
    notifications: triggeredNotifications,
  };
}

function startReminderScheduler(intervalMs = REMINDER_CHECK_INTERVAL_MS) {
  stopReminderScheduler();

  checkExpiringDocuments().catch((err) => {
    console.error('[DocuAlert Scheduler Startup Error]:', err.message);
  });

  schedulerTimer = setInterval(() => {
    checkExpiringDocuments().catch((err) => {
      console.error('[DocuAlert Scheduler Interval Error]:', err.message);
    });
  }, intervalMs);

  if (typeof schedulerTimer.unref === 'function') {
    schedulerTimer.unref();
  }
  return schedulerTimer;
}

function stopReminderScheduler() {
  if (schedulerTimer) {
    clearInterval(schedulerTimer);
    schedulerTimer = null;
  }
}

module.exports = {
  suggestReminderConfig,
  determineDueMilestone,
  listReminders,
  createReminder,
  updateReminder,
  deleteReminder,
  checkExpiringDocuments,
  startReminderScheduler,
  stopReminderScheduler,
};
