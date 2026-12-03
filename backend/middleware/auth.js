'use strict';

const crypto = require('crypto');
const { readStore } = require('../utils/storage');
const {
  verifyAuthToken,
  findAccountById,
  toPublicAccount,
} = require('../services/authService');
const { AppError } = require('./errorHandler');

const SCRYPT_KEY_LENGTH = 64;
const DEFAULT_SESSION_TTL_MS = 30 * 60 * 1000; // 30 minutes
const MIN_PIN_LENGTH = 4;
const MAX_PIN_LENGTH = 32;

// In-memory unlocked Vault PIN sessions: Map<token, expiresAtMs>
const activeVaultSessions = new Map();

function pruneExpiredSessions() {
  const now = Date.now();
  for (const [token, expiresAt] of activeVaultSessions.entries()) {
    if (expiresAt <= now) {
      activeVaultSessions.delete(token);
    }
  }
}

/**
 * Hashes an owner Vault PIN/passcode using Node built-in scrypt with a unique random salt.
 */
function hashPin(pin) {
  const normalized = String(pin || '').trim();
  if (
    normalized.length < MIN_PIN_LENGTH ||
    normalized.length > MAX_PIN_LENGTH
  ) {
    throw new AppError(
      400,
      'INVALID_PIN',
      `Vault PIN must be between ${MIN_PIN_LENGTH} and ${MAX_PIN_LENGTH} characters.`
    );
  }

  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto
    .scryptSync(normalized, salt, SCRYPT_KEY_LENGTH)
    .toString('hex');

  return { hash, salt };
}

/**
 * Verifies a candidate Vault PIN against stored scrypt hash & salt using timingSafeEqual.
 */
function verifyPin(pin, storedHash, storedSalt) {
  if (!pin || !storedHash || !storedSalt) {
    return false;
  }

  try {
    const derived = crypto.scryptSync(
      String(pin).trim(),
      String(storedSalt),
      SCRYPT_KEY_LENGTH
    );
    const expected = Buffer.from(String(storedHash), 'hex');
    if (derived.length !== expected.length) {
      return false;
    }
    return crypto.timingSafeEqual(derived, expected);
  } catch (_) {
    return false;
  }
}

function createVaultSession(ttlMs = DEFAULT_SESSION_TTL_MS) {
  pruneExpiredSessions();
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAtMs = Date.now() + ttlMs;
  activeVaultSessions.set(token, expiresAtMs);
  return {
    token,
    expiresAt: new Date(expiresAtMs).toISOString(),
  };
}

function isValidVaultSession(token) {
  if (!token || typeof token !== 'string') {
    return false;
  }
  const expiresAt = activeVaultSessions.get(token);
  if (!expiresAt) {
    return false;
  }
  if (expiresAt <= Date.now()) {
    activeVaultSessions.delete(token);
    return false;
  }
  return true;
}

function revokeVaultSession(token) {
  if (token) {
    activeVaultSessions.delete(token);
  }
}

function clearVaultSessions() {
  activeVaultSessions.clear();
}

function extractBearerToken(req) {
  const header = req.headers && req.headers.authorization;
  if (typeof header !== 'string') return '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : '';
}

/**
 * Express middleware requiring a valid signed user login session token.
 * Attaches req.user (sanitized public account) and req.authAccount (full account record).
 */
async function requireAuth(req, _res, next) {
  try {
    const token = extractBearerToken(req);
    const payload = verifyAuthToken(token);

    if (!payload) {
      return next(
        new AppError(
          401,
          'AUTH_REQUIRED',
          'Please sign in to access your DocuAlert vault.'
        )
      );
    }

    const account = await findAccountById(payload.uid);
    if (!account) {
      return next(
        new AppError(
          401,
          'AUTH_REQUIRED',
          'Your session is no longer valid. Please sign in again.'
        )
      );
    }

    req.authToken = token;
    req.authAccount = account;
    req.user = toPublicAccount(account);
    return next();
  } catch (err) {
    return next(err);
  }
}

/**
 * Express middleware protecting document decryption/view endpoints when Owner Vault Lock is enabled.
 * Accepts:
 *  - X-Vault-Token: <vaultSessionToken>
 *  - Authorization: Bearer <vaultSessionToken> (legacy compatibility)
 *  - X-Vault-Pin: <ownerPin>
 */
async function requireVaultAccess(req, _res, next) {
  try {
    const user = req.authAccount || (await readStore('user'));

    if (!user.vaultLockEnabled || !user.vaultPinHash || !user.vaultPinSalt) {
      return next();
    }

    const vaultHeader = req.headers && req.headers['x-vault-token'];
    if (typeof vaultHeader === 'string' && isValidVaultSession(vaultHeader.trim())) {
      return next();
    }

    const bearer = extractBearerToken(req);
    if (bearer && isValidVaultSession(bearer)) {
      return next();
    }

    const pinHeader = req.headers && req.headers['x-vault-pin'];
    if (
      typeof pinHeader === 'string' &&
      verifyPin(pinHeader, user.vaultPinHash, user.vaultPinSalt)
    ) {
      return next();
    }

    return next(
      new AppError(
        401,
        'VAULT_LOCKED',
        'Owner PIN verification is required to view or decrypt protected documents.'
      )
    );
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  hashPin,
  verifyPin,
  createVaultSession,
  isValidVaultSession,
  revokeVaultSession,
  clearVaultSessions,
  extractBearerToken,
  requireAuth,
  requireVaultAccess,
};
