'use strict';

const express = require('express');
const { updateStore } = require('../utils/storage');
const {
  toPublicAccount,
  syncLegacyUserProfile,
} = require('../services/authService');
const {
  hashPin,
  verifyPin,
  createVaultSession,
  revokeVaultSession,
  clearVaultSessions,
  requireAuth,
} = require('../middleware/auth');
const { AppError, asyncHandler } = require('../middleware/errorHandler');

const router = express.Router();

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MOBILE_PATTERN = /^[+]?[0-9\s\-()]{7,20}$/;

router.use(requireAuth);

// GET /api/user — Fetch authenticated owner profile & notification preferences
router.get(
  '/',
  asyncHandler(async (req, res) => {
    res.status(200).json({
      success: true,
      data: req.user,
    });
  })
);

// PUT /api/user — Update authenticated owner profile, alert contacts, or Vault PIN
router.put(
  '/',
  asyncHandler(async (req, res) => {
    const body = req.body || {};
    const userId = req.authAccount.id;
    let updatedAccount = null;

    await updateStore('users', (users) => {
      const existing = users.find((u) => u.id === userId);
      if (!existing) {
        throw new AppError(404, 'USER_NOT_FOUND', 'Account not found.');
      }

      const name =
        body.name !== undefined
          ? String(body.name).trim().slice(0, 100)
          : existing.name;

      if (!name) {
        throw new AppError(400, 'INVALID_NAME', 'Owner name cannot be empty.');
      }

      const email =
        body.email !== undefined
          ? String(body.email).trim().toLowerCase()
          : existing.email;

      if (!email || !EMAIL_PATTERN.test(email)) {
        throw new AppError(
          400,
          'INVALID_EMAIL',
          'Please enter a valid email address.'
        );
      }

      if (
        email !== existing.email &&
        users.some((u) => u.id !== userId && u.email === email)
      ) {
        throw new AppError(
          409,
          'EMAIL_ALREADY_EXISTS',
          'That email address is already registered to another account.'
        );
      }

      const mobile =
        body.mobile !== undefined
          ? String(body.mobile).trim()
          : existing.mobile || '';
      if (mobile && !MOBILE_PATTERN.test(mobile)) {
        throw new AppError(
          400,
          'INVALID_MOBILE',
          'Please enter a valid mobile number (e.g., +8801XXXXXXXXX) for High-priority SMS alerts.'
        );
      }

      let vaultPinHash = existing.vaultPinHash || null;
      let vaultPinSalt = existing.vaultPinSalt || null;
      let vaultLockEnabled =
        body.vaultLockEnabled !== undefined
          ? Boolean(body.vaultLockEnabled)
          : Boolean(existing.vaultLockEnabled);

      const newPin =
        body.vaultPin !== undefined ? String(body.vaultPin).trim() : '';

      if (newPin) {
        const hashed = hashPin(newPin);
        vaultPinHash = hashed.hash;
        vaultPinSalt = hashed.salt;
        clearVaultSessions();
      }

      if (vaultLockEnabled && (!vaultPinHash || !vaultPinSalt)) {
        throw new AppError(
          400,
          'VAULT_PIN_REQUIRED',
          'Set a Vault PIN (4–32 characters) before enabling Vault Lock.'
        );
      }

      if (!vaultLockEnabled && existing.vaultLockEnabled) {
        clearVaultSessions();
      }

      const incomingPrefs =
        body.notifications && typeof body.notifications === 'object'
          ? body.notifications
          : {};

      const notifications = {
        inApp:
          incomingPrefs.inApp !== undefined
            ? Boolean(incomingPrefs.inApp)
            : existing.notifications?.inApp !== false,
        desktop:
          incomingPrefs.desktop !== undefined
            ? Boolean(incomingPrefs.desktop)
            : existing.notifications?.desktop !== false,
        email:
          incomingPrefs.email !== undefined
            ? Boolean(incomingPrefs.email)
            : existing.notifications?.email !== false,
        sms:
          incomingPrefs.sms !== undefined
            ? Boolean(incomingPrefs.sms)
            : existing.notifications?.sms !== false,
      };

      updatedAccount = {
        ...existing,
        name,
        email,
        mobile,
        vaultLockEnabled,
        vaultPinHash,
        vaultPinSalt,
        notifications,
        updatedAt: new Date().toISOString(),
      };

      return users.map((u) => (u.id === userId ? updatedAccount : u));
    });

    await syncLegacyUserProfile(updatedAccount);

    res.status(200).json({
      success: true,
      data: toPublicAccount(updatedAccount),
    });
  })
);

// POST /api/user/auth — Verify Owner Vault PIN and issue temporary vault unlock token
router.post(
  '/auth',
  asyncHandler(async (req, res) => {
    const user = req.authAccount;

    if (!user.vaultLockEnabled || !user.vaultPinHash || !user.vaultPinSalt) {
      return res.status(200).json({
        success: true,
        data: {
          unlocked: true,
          vaultLockEnabled: false,
          vaultToken: null,
          token: null,
          expiresAt: null,
        },
      });
    }

    const pin = String((req.body && req.body.pin) || '').trim();
    if (!verifyPin(pin, user.vaultPinHash, user.vaultPinSalt)) {
      throw new AppError(
        401,
        'INVALID_PIN',
        'Incorrect Vault PIN. Please try again.'
      );
    }

    const session = createVaultSession();
    return res.status(200).json({
      success: true,
      data: {
        unlocked: true,
        vaultLockEnabled: true,
        vaultToken: session.token,
        token: session.token,
        expiresAt: session.expiresAt,
      },
    });
  })
);

// POST /api/user/lock — Revoke active Vault PIN session token
router.post(
  '/lock',
  asyncHandler(async (req, res) => {
    const vaultToken = req.headers['x-vault-token'];
    if (typeof vaultToken === 'string' && vaultToken.trim()) {
      revokeVaultSession(vaultToken.trim());
    }

    res.status(200).json({
      success: true,
      data: { locked: true },
    });
  })
);

module.exports = router;
