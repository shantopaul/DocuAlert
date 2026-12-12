/**
 * Reminder Routes (/api/reminders)
 * Smart priority suggestion, manual expiry check trigger, and reminder CRUD.
 */
'use strict';

const express = require('express');
const reminderService = require('../services/reminder');
const { requireAuth } = require('../middleware/auth');
const { asyncHandler } = require('../middleware/errorHandler');

const router = express.Router();

router.post('/suggest', requireAuth, asyncHandler(async (req, res) => {
  const suggestion = reminderService.suggestReminderConfig({
    documentType: req.body?.documentType,
    category: req.body?.category,
  });
  res.status(200).json({ success: true, data: suggestion });
}));

router.post('/run-check', requireAuth, asyncHandler(async (req, res) => {
  const result = await reminderService.checkExpiringDocuments({ userId: req.user.id });
  res.status(200).json({ success: true, data: result });
}));

router.get('/', requireAuth, asyncHandler(async (req, res) => {
  const reminders = await reminderService.listReminders(undefined, req.user.id);
  res.status(200).json({ success: true, data: reminders });
}));

router.post('/', requireAuth, asyncHandler(async (req, res) => {
  const created = await reminderService.createReminder(req.body, req.user.id);
  res.status(201).json({ success: true, data: created });
}));

router.put('/:id', requireAuth, asyncHandler(async (req, res) => {
  const updated = await reminderService.updateReminder(req.params.id, req.body, req.user.id);
  res.status(200).json({ success: true, data: updated });
}));

router.delete('/:id', requireAuth, asyncHandler(async (req, res) => {
  const deleted = await reminderService.deleteReminder(req.params.id, req.user.id);
  res.status(200).json({ success: true, data: deleted });
}));

module.exports = router;
