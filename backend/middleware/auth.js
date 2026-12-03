'use strict';

const crypto = require('crypto');
const { readStore } = require('../utils/storage');
const { AppError } = require('./errorHandler');

const SCRYPT_KEY_LENGTH = 64;
const DEFAULT_SESSION_TTL_MS = 30 * 60 * 1000; // 30 minutes
const MIN_PIN_LENGTH = 4;
const MAX_PIN_LENGTH = 32;

// In-memory unlocked vault sessions: Map<token, expiresAtMs>
const activeSessions = new Map();

function pruneExpiredSessions() {
  const now = Date.now();
  for (const [token, expiresAt] of activeSessions.entries()) {
    if (expiresAt <= now) {
      activeSessions.delete(token);
    }
  }
}

/**
 * Hashes an owner Vault PIN/passcode using Node built-in scrypt with a unique random salt.
 * @param {string} pin
 * @returns {{ hash: string, salt: string }}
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
 * @param {string} pin
 * @param {string} storedHash
 * @param {string} storedSalt
 * @returns {boolean}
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

/**
 * Creates a temporary unlocked vault session token for the verified owner.
 * @param {number} [ttlMs]
 * @returns {{ token: string, expiresAt: string }}
 */
function createVaultSession(ttlMs = DEFAULT_SESSION_TTL_MS) {
  pruneExpiredSessions();
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAtMs = Date.now() + ttlMs;
  activeSessions.set(token, expiresAtMs);
  return {
    token,
    expiresAt: new Date(expiresAtMs).toISOString(),
  };
}

/**
 * Validates whether a bearer session token is active and unexpired.
 * @param {string} token
 * @returns {boolean}
 */
function isValidVaultSession(token) {
  if (!token || typeof token !== 'string') {
    return false;
  }
  const expiresAt = activeSessions.get(token);
  if (!expiresAt) {
    return false;
  }
  if (expiresAt <= Date.now()) {
    activeSessions.delete(token);
    return false;
  }
  return true;
}

function revokeVaultSession(token) {
  if (token) {
    activeSessions.delete(token);
  }
}

function clearVaultSessions() {
  activeSessions.clear();
}

function extractBearerToken(req) {
  const header = req.headers && req.headers.authorization;
  if (typeof header !== 'string') return '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : '';
}

/**
 * Express middleware protecting document decryption/view endpoints when Owner Vault Lock is enabled.
 * Accepts either:
 *  - Authorization: Bearer <vaultSessionToken>
 *  - X-Vault-Pin: <ownerPin>
 */
async function requireVaultAccess(req, _res, next) {
  try {
    const user = await readStore('user');

    if (!user.vaultLockEnabled || !user.vaultPinHash || !user.vaultPinSalt) {
      return next();
    }

    const token = extractBearerToken(req);
    if (token && isValidVaultSession(token)) {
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
  requireVaultAccess,
};
