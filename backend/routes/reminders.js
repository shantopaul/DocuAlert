'use strict';

const express = require('express');
const reminderService = require('../services/reminder');
const { requireAuth } = require('../middleware/auth');
const { asyncHandler } = require('../middleware/errorHandler');

const router = express.Router();

// POST /api/reminders/suggest — Smart priority & channel suggestion by documentType & category
router.post(
  '/suggest',
  requireAuth,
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

// POST /api/reminders/run-check — Manually trigger an immediate expiry check
router.post(
  '/run-check',
  requireAuth,
  asyncHandler(async (req, res) => {
    const result = await reminderService.checkExpiringDocuments({
      userId: req.user.id,
    });
    res.status(200).json({
      success: true,
      data: result,
    });
  })
);

// GET /api/reminders — List all active reminders for signed-in user
router.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const reminders = await reminderService.listReminders(
      undefined,
      req.user.id
    );
    res.status(200).json({
      success: true,
      data: reminders,
    });
  })
);

// POST /api/reminders — Create or attach a smart reminder to an existing document
router.post(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const created = await reminderService.createReminder(req.body, req.user.id);
    res.status(201).json({
      success: true,
      data: created,
    });
  })
);

// PUT /api/reminders/:id — Update reminder priority, enabled flag, or reset milestones
router.put(
  '/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const updated = await reminderService.updateReminder(
      req.params.id,
      req.body,
      req.user.id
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
  requireAuth,
  asyncHandler(async (req, res) => {
    const deleted = await reminderService.deleteReminder(
      req.params.id,
      req.user.id
    );
    res.status(200).json({
      success: true,
      data: deleted,
    });
  })
);

module.exports = router;
