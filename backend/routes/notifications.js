/**
 * Notification Routes (/api/notifications)
 * Lists alert history, marks notifications read, runs test alerts, and serves Desktop OS popup queue.
 */
'use strict';

const express = require('express');
const notificationService = require('../services/notification');
const { requireAuth } = require('../middleware/auth');
const { asyncHandler } = require('../middleware/errorHandler');

const router = express.Router();

// GET /api/notifications/desktop-pending — Electron tray background poll endpoint
router.get('/desktop-pending', asyncHandler(async (_req, res) => {
  const pending = await notificationService.consumeDesktopPendingNotifications();
  res.status(200).json({ success: true, data: pending });
}));

router.use(requireAuth);

router.get('/', asyncHandler(async (req, res) => {
  const result = await notificationService.listNotifications({
    userId: req.user.id,
    unreadOnly: req.query.unreadOnly,
    priority: req.query.priority,
  });
  res.status(200).json({ success: true, data: result });
}));

router.patch('/read-all', asyncHandler(async (req, res) => {
  const result = await notificationService.markAllNotificationsRead(req.user.id);
  res.status(200).json({ success: true, data: result });
}));

router.patch('/:id/read', asyncHandler(async (req, res) => {
  const updated = await notificationService.markNotificationRead(req.params.id, req.user.id);
  res.status(200).json({ success: true, data: updated });
}));

router.post('/test', asyncHandler(async (req, res) => {
  const record = await notificationService.sendTestNotification({ user: req.authAccount });
  res.status(201).json({ success: true, data: record });
}));

module.exports = router;
