'use strict';

const express = require('express');
const reminderService = require('../services/reminder');
const { asyncHandler } = require('../middleware/errorHandler');

const router = express.Router();

// POST /api/reminders/suggest — Smart priority & channel suggestion by documentType & category
router.post(
  '/suggest',
  asyncHandler(async (req, res) => {
    const suggestion = reminderService.suggestReminderConfig({
      documentType: req.body?.documentType,
      category: req.body?.category,
    });

    res.status(200).json({
      success: true,
      data: suggestion,
    });
  })
);

// POST /api/reminders/run-check — Manually trigger an immediate expiry check (ideal for live demo)
router.post(
  '/run-check',
  asyncHandler(async (_req, res) => {
    const result = await reminderService.checkExpiringDocuments();
    res.status(200).json({
      success: true,
      data: result,
    });
  })
);

// GET /api/reminders — List all active reminders with computed expiry status
router.get(
  '/',
  asyncHandler(async (_req, res) => {
    const reminders = await reminderService.listReminders();
    res.status(200).json({
      success: true,
      data: reminders,
    });
  })
);

// POST /api/reminders — Create or attach a smart reminder to an existing document
router.post(
  '/',
  asyncHandler(async (req, res) => {
    const created = await reminderService.createReminder(req.body);
    res.status(201).json({
      success: true,
      data: created,
    });
  })
);

// PUT /api/reminders/:id — Update reminder priority, enabled flag, or reset milestones
router.put(
  '/:id',
  asyncHandler(async (req, res) => {
    const updated = await reminderService.updateReminder(
      req.params.id,
      req.body
    );
    res.status(200).json({
      success: true,
      data: updated,
    });
  })
);

// DELETE /api/reminders/:id — Remove reminder from document
router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const deleted = await reminderService.deleteReminder(req.params.id);
    res.status(200).json({
      success: true,
      data: deleted,
    });
  })
);

module.exports = router;
