'use strict';

const crypto = require('crypto');
const { AppError } = require('../middleware/errorHandler');

const ALGORITHM = 'aes-256-gcm';
const KEY_LENGTH_BYTES = 32; // 256 bits
const IV_LENGTH_BYTES = 12; // 96-bit recommended nonce for GCM
const AUTH_TAG_LENGTH_BYTES = 16; // 128-bit GCM authentication tag
const PLACEHOLDER_KEY = 'replace_with_64_char_hex_secret_key';

/**
 * Resolves and validates a 256-bit encryption key from env or explicit override.
 * Accepts:
 *  - A 64-character hex string (exact 32 bytes)
 *  - A UTF-8 secret of at least 32 characters (SHA-256 derived to 32 bytes)
 *
 * @param {string} [overrideKey]
 * @returns {Buffer}
 */
function getEncryptionKey(overrideKey) {
  const raw = String(
    overrideKey !== undefined ? overrideKey : process.env.ENCRYPTION_KEY || ''
  ).trim();

  if (!raw || raw === PLACEHOLDER_KEY) {
    throw new AppError(
      500,
      'ENCRYPTION_KEY_MISSING',
      'ENCRYPTION_KEY is not configured. Set a 64-character hex secret in .env before encrypting or decrypting documents.'
    );
  }

  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    return Buffer.from(raw, 'hex');
  }

  if (Buffer.byteLength(raw, 'utf8') < KEY_LENGTH_BYTES) {
    throw new AppError(
      500,
      'ENCRYPTION_KEY_INVALID',
      'ENCRYPTION_KEY must be a 64-character hex string or at least 32 characters long.'
    );
  }

  return crypto.createHash('sha256').update(raw, 'utf8').digest();
}

/**
 * Checks whether ENCRYPTION_KEY is currently valid without throwing.
 * @param {string} [overrideKey]
 * @returns {boolean}
 */
function isEncryptionConfigured(overrideKey) {
  try {
    getEncryptionKey(overrideKey);
    return true;
  } catch (_) {
    return false;
  }
}

/**
 * Throws immediately if ENCRYPTION_KEY is missing or invalid.
 * Used for fail-fast startup validation.
 */
function assertEncryptionConfig() {
  getEncryptionKey();
}

/**
 * Encrypts a raw file Buffer in memory using AES-256-GCM with a unique random 12-byte IV.
 *
 * @param {Buffer} plainBuffer
 * @param {string} [overrideKey]
 * @returns {{ encryptedBuffer: Buffer, iv: string, authTag: string, algorithm: string }}
 */
function encryptBuffer(plainBuffer, overrideKey) {
  if (!Buffer.isBuffer(plainBuffer) || plainBuffer.length === 0) {
    throw new AppError(
      400,
      'INVALID_ENCRYPTION_INPUT',
      'Cannot encrypt an empty or non-buffer document payload.'
    );
  }

  const key = getEncryptionKey(overrideKey);
  const iv = crypto.randomBytes(IV_LENGTH_BYTES);

  const cipher = crypto.createCipheriv(ALGORITHM, key, iv, {
    authTagLength: AUTH_TAG_LENGTH_BYTES,
  });

  const encryptedBuffer = Buffer.concat([
    cipher.update(plainBuffer),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();

  return {
    encryptedBuffer,
    iv: iv.toString('hex'),
    authTag: authTag.toString('hex'),
    algorithm: ALGORITHM,
  };
}

/**
 * Decrypts an AES-256-GCM encrypted Buffer in memory and verifies its GCM authentication tag.
 *
 * @param {Buffer} encryptedBuffer
 * @param {string} ivHex
 * @param {string} authTagHex
 * @param {string} [overrideKey]
 * @returns {Buffer}
 */
function decryptBuffer(encryptedBuffer, ivHex, authTagHex, overrideKey) {
  if (!Buffer.isBuffer(encryptedBuffer) || encryptedBuffer.length === 0) {
    throw new AppError(
      400,
      'INVALID_DECRYPTION_INPUT',
      'Encrypted document buffer is empty or invalid.'
    );
  }

  if (typeof ivHex !== 'string' || typeof authTagHex !== 'string') {
    throw new AppError(
      500,
      'DECRYPTION_METADATA_INVALID',
      'Missing or malformed encryption IV or authentication tag.'
    );
  }

  const iv = Buffer.from(ivHex, 'hex');
  const authTag = Buffer.from(authTagHex, 'hex');

  if (
    iv.length !== IV_LENGTH_BYTES ||
    authTag.length !== AUTH_TAG_LENGTH_BYTES
  ) {
    throw new AppError(
      500,
      'DECRYPTION_METADATA_INVALID',
      'Encryption IV or authentication tag has invalid length.'
    );
  }

  const key = getEncryptionKey(overrideKey);

  try {
    const decipher = crypto.createDecipheriv(ALGORITHM, key, iv, {
      authTagLength: AUTH_TAG_LENGTH_BYTES,
    });
    decipher.setAuthTag(authTag);

    return Buffer.concat([
      decipher.update(encryptedBuffer),
      decipher.final(),
    ]);
  } catch (_) {
    // Never leak internal crypto diagnostics or key material
    throw new AppError(
      500,
      'DECRYPTION_FAILED',
      'Failed to decrypt document. Encryption key may have changed or ciphertext integrity check failed.'
    );
  }
}

module.exports = {
  ALGORITHM,
  KEY_LENGTH_BYTES,
  IV_LENGTH_BYTES,
  AUTH_TAG_LENGTH_BYTES,
  getEncryptionKey,
  isEncryptionConfigured,
  assertEncryptionConfig,
  encryptBuffer,
  decryptBuffer,
};
