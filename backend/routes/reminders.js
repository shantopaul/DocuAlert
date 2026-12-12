/**
 * Reminder Routes & Hourly Expiry Scheduler (/api/reminders)
 * Recommends priority/channels by document type, manages reminder CRUD, and triggers due alerts.
 */
'use strict';

const crypto = require('crypto');
const express = require('express');
const {
  CATEGORIES, DOCUMENT_TYPES, PRIORITIES, PRIORITY_RULES,
  SMART_TYPE_DEFAULTS, CATEGORY_DEFAULT_PRIORITY, REMINDER_CHECK_INTERVAL_MS,
} = require('../config/constants');
const { readStore, updateStore } = require('../utils/storage');
const { computeDocumentStatus, sortSoonestExpiringFirst } = require('../utils/dateStatus');
const { dispatchExpiryNotification } = require('./notifications');
const { requireAuth } = require('./auth');
const { AppError, asyncHandler } = require('../middleware/errorHandler');

let schedulerTimer = null;

function suggestReminderConfig(input = {}) {
  const rawType = String(input.documentType || '').trim();
  const rawCat = String(input.category || '').trim();
  const documentType = DOCUMENT_TYPES.includes(rawType) ? rawType : 'Other';
  const defaults = SMART_TYPE_DEFAULTS[documentType] || SMART_TYPE_DEFAULTS.Other;
  const category = CATEGORIES.includes(rawCat) ? rawCat : defaults.category;
  const priority = documentType !== 'Other' ? defaults.priority : CATEGORY_DEFAULT_PRIORITY[category] || 'Low';
  const reason = documentType !== 'Other' ? defaults.reason : `Recommended ${priority} priority based on the "${category}" category.`;
  const rule = PRIORITY_RULES[priority] || PRIORITY_RULES.Low;

  return {
    documentType, category, priority, isSensitive: Boolean(defaults.isSensitive),
    expiringSoonDays: rule.expiringSoonDays, scheduleDays: [...rule.scheduleDays],
    channels: { ...rule.channels }, description: rule.description, reason,
  };
}

function determineDueMilestone(daysLeft, scheduleDays = [], sent = []) {
  if (typeof daysLeft !== 'number') return null;
  const sentSet = new Set(sent);
  if (daysLeft < 0) return sentSet.has('expired') ? null : 'expired';
  const sorted = scheduleDays.map(Number).filter((n) => Number.isFinite(n) && n >= 0).sort((a, b) => a - b);
  for (const t of sorted) {
    if (daysLeft <= t) return sentSet.has(t) ? null : t;
  }
  return null;
}

function computeNextMilestone(daysLeft, scheduleDays = [], sent = []) {
  if (typeof daysLeft !== 'number') return null;
  if (daysLeft < 0) return 'expired';
  const sentSet = new Set(sent);
  const nums = scheduleDays.map(Number);
  const dueSoon = nums.filter((m) => m <= daysLeft && !sentSet.has(m)).sort((a, b) => b - a);
  if (dueSoon.length > 0) return dueSoon[0];
  const upcoming = nums.filter((m) => m >= daysLeft && !sentSet.has(m)).sort((a, b) => a - b);
  return upcoming.length > 0 ? upcoming[0] : null;
}

async function checkExpiringDocuments(options = {}) {
  const [reminders, documents, users, legacyUser] = await Promise.all([
    readStore('reminders'), readStore('documents'), readStore('users'), readStore('user'),
  ]);
  const userMap = new Map(users.map((u) => [u.id, u]));
  const docMap = new Map(documents.filter((d) => !options.userId || d.userId === options.userId).map((d) => [d.id, d]));
  const active = reminders.filter((r) => r.enabled !== false && docMap.has(r.documentId));

  const notifications = [];
  const patches = new Map();
  const checkedAt = new Date().toISOString();

  for (const r of active) {
    const doc = docMap.get(r.documentId);
    if (!doc || !doc.expiryDate) continue;
    const priority = r.priority || doc.priority || 'Medium';
    const rule = PRIORITY_RULES[priority] || PRIORITY_RULES.Medium;
    const schedule = Array.isArray(r.scheduleDays) && r.scheduleDays.length > 0 ? r.scheduleDays : rule.scheduleDays;
    const computed = computeDocumentStatus(doc.expiryDate, priority, options.referenceDate);
    const milestone = determineDueMilestone(computed.daysRemaining, schedule, r.sentMilestones || []);
    if (milestone === null) continue;

    const owner = (doc.userId && userMap.get(doc.userId)) || legacyUser;
    const sentNote = await dispatchExpiryNotification(
      {
        userId: doc.userId || null, documentId: doc.id, reminderId: r.id, documentName: doc.name,
        documentType: doc.documentType, category: doc.category, priority, expiryDate: doc.expiryDate,
        daysRemaining: computed.daysRemaining, status: computed.status, milestone,
      },
      { user: owner, transporter: options.transporter, smsSender: options.smsSender }
    );
    notifications.push(sentNote);
    patches.set(r.id, { sentMilestones: [...(r.sentMilestones || []), milestone], lastNotifiedAt: checkedAt, updatedAt: checkedAt });
  }

  if (patches.size > 0) {
    await updateStore('reminders', (list) => list.map((r) => (patches.has(r.id) ? { ...r, ...patches.get(r.id) } : r)));
  }
  return { checkedAt, totalActiveReminders: active.length, alertsTriggered: notifications.length, notifications };
}

function startReminderScheduler(intervalMs = REMINDER_CHECK_INTERVAL_MS) {
  stopReminderScheduler();
  checkExpiringDocuments().catch((err) => console.error('[DocuAlert Scheduler Startup Error]:', err.message));
  schedulerTimer = setInterval(() => {
    checkExpiringDocuments().catch((err) => console.error('[DocuAlert Scheduler Interval Error]:', err.message));
  }, intervalMs);
  if (typeof schedulerTimer.unref === 'function') schedulerTimer.unref();
  return schedulerTimer;
}

function stopReminderScheduler() {
  if (schedulerTimer) {
    clearInterval(schedulerTimer);
    schedulerTimer = null;
  }
}

const router = express.Router();

router.post('/suggest', requireAuth, asyncHandler(async (req, res) => {
  res.status(200).json({ success: true, data: suggestReminderConfig(req.body) });
}));

router.post('/run-check', requireAuth, asyncHandler(async (req, res) => {
  res.status(200).json({ success: true, data: await checkExpiringDocuments({ userId: req.user.id }) });
}));

router.get('/', requireAuth, asyncHandler(async (req, res) => {
  const [reminders, documents] = await Promise.all([readStore('reminders'), readStore('documents')]);
  const docMap = new Map(documents.filter((d) => d.userId === req.user.id).map((d) => [d.id, d]));

  const list = [];
  for (const r of reminders) {
    const doc = docMap.get(r.documentId);
    if (!doc) continue;
    const computed = computeDocumentStatus(doc.expiryDate, r.priority || doc.priority);
    const rule = PRIORITY_RULES[r.priority] || PRIORITY_RULES.Medium;
    const scheduleDays = r.scheduleDays || [...rule.scheduleDays];
    list.push({
      ...r, documentName: doc.name, documentType: doc.documentType, category: doc.category,
      expiryDate: doc.expiryDate, isSensitive: Boolean(doc.isSensitive),
      status: computed.status, daysRemaining: computed.daysRemaining,
      channels: r.channels || { ...rule.channels }, scheduleDays,
      nextMilestone: computeNextMilestone(computed.daysRemaining, scheduleDays, r.sentMilestones || []),
    });
  }
  res.status(200).json({ success: true, data: sortSoonestExpiringFirst(list) });
}));

router.post('/', requireAuth, asyncHandler(async (req, res) => {
  const payload = req.body || {};
  const documentId = String(payload.documentId || '').trim();
  if (!documentId) throw new AppError(400, 'DOCUMENT_ID_REQUIRED', 'Select a document to attach a reminder.');

  const documents = await readStore('documents');
  const doc = documents.find((d) => d.id === documentId && d.userId === req.user.id);
  if (!doc) throw new AppError(404, 'DOCUMENT_NOT_FOUND', 'Document not found.');
  if (!doc.expiryDate) throw new AppError(400, 'EXPIRY_DATE_REQUIRED', 'This document has no expiry date.');

  const suggestion = suggestReminderConfig({ documentType: doc.documentType, category: doc.category });
  const reqPriority = String(payload.priority || '').trim();
  const priority = PRIORITIES.includes(reqPriority) ? reqPriority : suggestion.priority;
  const rule = PRIORITY_RULES[priority] || PRIORITY_RULES.Medium;
  const enabled = payload.enabled !== undefined ? Boolean(payload.enabled) : true;
  const now = new Date().toISOString();

  let saved = null;
  await updateStore('reminders', (reminders) => {
    const existing = reminders.find((r) => r.documentId === doc.id);
    if (existing) {
      saved = { ...existing, documentName: doc.name, documentType: doc.documentType, category: doc.category, expiryDate: doc.expiryDate, priority, scheduleDays: [...rule.scheduleDays], channels: { ...rule.channels }, enabled, updatedAt: now };
      return reminders.map((r) => (r.documentId === doc.id ? saved : r));
    }
    saved = { id: crypto.randomUUID(), userId: doc.userId || req.user.id, documentId: doc.id, documentName: doc.name, documentType: doc.documentType, category: doc.category, expiryDate: doc.expiryDate, priority, scheduleDays: [...rule.scheduleDays], channels: { ...rule.channels }, enabled, sentMilestones: [], lastNotifiedAt: null, createdAt: now, updatedAt: now };
    return [...reminders, saved];
  });

  await updateStore('documents', (list) => list.map((d) => (d.id === doc.id ? { ...d, reminderNeeded: true, priority, updatedAt: now } : d)));
  const computed = computeDocumentStatus(doc.expiryDate, priority);
  res.status(201).json({ success: true, data: { ...saved, status: computed.status, daysRemaining: computed.daysRemaining, smartRecommendation: suggestion } });
}));

router.put('/:id', requireAuth, asyncHandler(async (req, res) => {
  const payload = req.body || {};
  const reminders = await readStore('reminders');
  const existing = reminders.find((r) => r.id === req.params.id && r.userId === req.user.id);
  if (!existing) throw new AppError(404, 'REMINDER_NOT_FOUND', 'Reminder not found.');

  let priority = existing.priority;
  if (payload.priority !== undefined) {
    priority = String(payload.priority).trim();
    if (!PRIORITIES.includes(priority)) throw new AppError(400, 'INVALID_PRIORITY', `Priority must be one of: ${PRIORITIES.join(', ')}.`);
  }

  const rule = PRIORITY_RULES[priority] || PRIORITY_RULES.Medium;
  const enabled = payload.enabled !== undefined ? Boolean(payload.enabled) : Boolean(existing.enabled);
  const reset = Boolean(payload.resetMilestones);
  const now = new Date().toISOString();
  const updated = { ...existing, priority, scheduleDays: [...rule.scheduleDays], channels: { ...rule.channels }, enabled, sentMilestones: reset ? [] : existing.sentMilestones || [], lastNotifiedAt: reset ? null : existing.lastNotifiedAt || null, updatedAt: now };

  await updateStore('reminders', (list) => list.map((r) => (r.id === req.params.id ? updated : r)));
  await updateStore('documents', (docs) => docs.map((d) => (d.id === existing.documentId ? { ...d, priority, reminderNeeded: enabled, updatedAt: now } : d)));
  const computed = computeDocumentStatus(updated.expiryDate, priority);
  res.status(200).json({ success: true, data: { ...updated, status: computed.status, daysRemaining: computed.daysRemaining } });
}));

router.delete('/:id', requireAuth, asyncHandler(async (req, res) => {
  const reminders = await readStore('reminders');
  const existing = reminders.find((r) => r.id === req.params.id && r.userId === req.user.id);
  if (!existing) throw new AppError(404, 'REMINDER_NOT_FOUND', 'Reminder not found.');

  await updateStore('reminders', (list) => list.filter((r) => r.id !== req.params.id));
  await updateStore('documents', (docs) => docs.map((d) => (d.id === existing.documentId ? { ...d, reminderNeeded: false, updatedAt: new Date().toISOString() } : d)));
  res.status(200).json({ success: true, data: { deleted: true, id: req.params.id } });
}));

Object.assign(router, { checkExpiringDocuments, startReminderScheduler, stopReminderScheduler, suggestReminderConfig });
module.exports = router;
