/**
 * User Profile & Notification Preferences Routes (/api/user)
 * Reads and updates the signed-in owner's contact details and alert channel switches.
 */
'use strict';

const express = require('express');
const { updateStore } = require('../utils/storage');
const {
  requireAuth,
  toPublicAccount,
  syncLegacyUserProfile,
  EMAIL_PATTERN,
  MOBILE_PATTERN,
} = require('./auth');
const { AppError, asyncHandler } = require('../middleware/errorHandler');

const router = express.Router();
router.use(requireAuth);

router.get('/', asyncHandler(async (req, res) => {
  res.status(200).json({ success: true, data: req.user });
}));

router.put('/', asyncHandler(async (req, res) => {
  const body = req.body || {};
  const userId = req.authAccount.id;
  let updatedAccount = null;

  await updateStore('users', (users) => {
    const existing = users.find((u) => u.id === userId);
    if (!existing) throw new AppError(404, 'USER_NOT_FOUND', 'Account not found.');

    const name = body.name !== undefined ? String(body.name).trim().slice(0, 100) : existing.name;
    if (!name) throw new AppError(400, 'INVALID_NAME', 'Owner name cannot be empty.');

    const email = body.email !== undefined ? String(body.email).trim().toLowerCase() : existing.email;
    if (!email || !EMAIL_PATTERN.test(email)) throw new AppError(400, 'INVALID_EMAIL', 'Please enter a valid email address.');
    if (email !== existing.email && users.some((u) => u.id !== userId && u.email === email)) {
      throw new AppError(409, 'EMAIL_ALREADY_EXISTS', 'That email address is already registered to another account.');
    }

    const mobile = body.mobile !== undefined ? String(body.mobile).trim() : existing.mobile || '';
    if (mobile && !MOBILE_PATTERN.test(mobile)) {
      throw new AppError(400, 'INVALID_MOBILE', 'Please enter a valid mobile number (e.g., +8801XXXXXXXXX).');
    }

    const incoming = body.notifications && typeof body.notifications === 'object' ? body.notifications : {};
    const prev = existing.notifications || {};
    const notifications = {
      inApp: incoming.inApp !== undefined ? Boolean(incoming.inApp) : prev.inApp !== false,
      desktop: incoming.desktop !== undefined ? Boolean(incoming.desktop) : prev.desktop !== false,
      email: incoming.email !== undefined ? Boolean(incoming.email) : prev.email !== false,
      sms: incoming.sms !== undefined ? Boolean(incoming.sms) : prev.sms !== false,
    };

    updatedAccount = { ...existing, name, email, mobile, notifications, updatedAt: new Date().toISOString() };
    return users.map((u) => (u.id === userId ? updatedAccount : u));
  });

  await syncLegacyUserProfile(updatedAccount);
  res.status(200).json({ success: true, data: toPublicAccount(updatedAccount) });
}));

module.exports = router;
