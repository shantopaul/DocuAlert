'use strict';

const express = require('express');
const notificationService = require('../services/notification');
const { asyncHandler } = require('../middleware/errorHandler');

const router = express.Router();

// GET /api/notifications — List in-app notifications, unread count & High-priority SMS audit count
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const result = await notificationService.listNotifications({
      unreadOnly: req.query.unreadOnly,
      priority: req.query.priority,
    });

    res.status(200).json({
      success: true,
      data: result,
    });
  })
);

// GET /api/notifications/desktop-pending — Atomic queue fetch for Electron native OS notifications
router.get(
  '/desktop-pending',
  asyncHandler(async (_req, res) => {
    const pending =
      await notificationService.consumeDesktopPendingNotifications();
    res.status(200).json({
      success: true,
      data: pending,
    });
  })
);

// PATCH /api/notifications/read-all — Mark all notifications as read
router.patch(
  '/read-all',
  asyncHandler(async (_req, res) => {
    const result = await notificationService.markAllNotificationsRead();
    res.status(200).json({
      success: true,
      data: result,
    });
  })
);

// PATCH /api/notifications/:id/read — Mark a single notification as read
router.patch(
  '/:id/read',
  asyncHandler(async (req, res) => {
    const updated = await notificationService.markNotificationRead(
      req.params.id
    );
    res.status(200).json({
      success: true,
      data: updated,
    });
  })
);

// POST /api/notifications/test — Send a test High-Priority multi-channel alert
router.post(
  '/test',
  asyncHandler(async (_req, res) => {
    const record = await notificationService.sendTestNotification();
    res.status(201).json({
      success: true,
      data: record,
    });
  })
);

module.exports = router;
