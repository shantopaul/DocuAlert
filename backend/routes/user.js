'use strict';

const express = require('express');
const { readStore, updateStore } = require('../utils/storage');
const {
  hashPin,
  verifyPin,
  createVaultSession,
  revokeVaultSession,
  clearVaultSessions,
} = require('../middleware/auth');
const { AppError, asyncHandler } = require('../middleware/errorHandler');

const router = express.Router();

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MOBILE_PATTERN = /^[+]?[0-9\s\-()]{7,20}$/;

/**
 * Strips sensitive PIN hash/salt fields before returning user profile to client.
 * @param {Object} user
 */
function toPublicUser(user) {
  return {
    name: user.name || 'DocuAlert Owner',
    email: user.email || '',
    mobile: user.mobile || '',
    vaultLockEnabled: Boolean(user.vaultLockEnabled),
    hasPinConfigured: Boolean(user.vaultPinHash && user.vaultPinSalt),
    notifications: {
      inApp: user.notifications?.inApp !== false,
      desktop: user.notifications?.desktop !== false,
      email: user.notifications?.email !== false,
      sms: user.notifications?.sms !== false,
    },
    updatedAt: user.updatedAt || null,
  };
}

// GET /api/user — Fetch owner profile & notification preferences
router.get(
  '/',
  asyncHandler(async (_req, res) => {
    const user = await readStore('user');
    res.status(200).json({
      success: true,
      data: toPublicUser(user),
    });
  })
);

// PUT /api/user — Update owner name, email, mobile number, notification prefs, or Vault PIN
router.put(
  '/',
  asyncHandler(async (req, res) => {
    const body = req.body || {};

    const updated = await updateStore('user', (existing) => {
      const name =
        body.name !== undefined
          ? String(body.name).trim().slice(0, 100)
          : existing.name || 'DocuAlert Owner';

      if (!name) {
        throw new AppError(400, 'INVALID_NAME', 'Owner name cannot be empty.');
      }

      const email =
        body.email !== undefined
          ? String(body.email).trim()
          : existing.email || '';
      if (email && !EMAIL_PATTERN.test(email)) {
        throw new AppError(
          400,
          'INVALID_EMAIL',
          'Please enter a valid email address for expiry notifications.'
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

      return {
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
    });

    res.status(200).json({
      success: true,
      data: toPublicUser(updated),
    });
  })
);

// POST /api/user/auth — Verify Owner Vault PIN and issue temporary unlock session token
router.post(
  '/auth',
  asyncHandler(async (req, res) => {
    const user = await readStore('user');

    if (!user.vaultLockEnabled || !user.vaultPinHash || !user.vaultPinSalt) {
      return res.status(200).json({
        success: true,
        data: {
          unlocked: true,
          vaultLockEnabled: false,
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
        token: session.token,
        expiresAt: session.expiresAt,
      },
    });
  })
);

// POST /api/user/lock — Revoke active bearer vault session token
router.post(
  '/lock',
  asyncHandler(async (req, res) => {
    const header = req.headers.authorization || '';
    const match = header.match(/^Bearer\s+(.+)$/i);
    if (match) {
      revokeVaultSession(match[1].trim());
    }

    res.status(200).json({
      success: true,
      data: { locked: true },
    });
  })
);

module.exports = router;
