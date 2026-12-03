'use strict';

const crypto = require('crypto');
const { readStore, updateStore } = require('../utils/storage');
const { AppError } = require('../middleware/errorHandler');

const SCRYPT_KEY_LENGTH = 64;
const DEFAULT_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const SHORT_TOKEN_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MOBILE_PATTERN = /^[+]?[0-9\s\-()]{7,20}$/;

// Ephemeral fallback secret for local dev when ENCRYPTION_KEY is not yet set
const FALLBACK_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

// Revoked token IDs (jti) for explicit logout invalidation
const revokedTokenIds = new Map();

function getSessionSecret() {
  const envKey = (process.env.SESSION_SECRET || process.env.ENCRYPTION_KEY || '').trim();
  if (envKey && envKey !== 'replace_with_64_char_hex_secret_key') {
    return crypto.createHash('sha256').update(`docualert-auth:${envKey}`).digest();
  }
  return Buffer.from(FALLBACK_SESSION_SECRET, 'hex');
}

function pruneRevokedTokens() {
  const now = Date.now();
  for (const [jti, exp] of revokedTokenIds.entries()) {
    if (exp <= now) {
      revokedTokenIds.delete(jti);
    }
  }
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto
    .scryptSync(String(password), salt, SCRYPT_KEY_LENGTH)
    .toString('hex');
  return { hash, salt };
}

function verifyPassword(password, storedHash, storedSalt) {
  if (!password || !storedHash || !storedSalt) return false;
  try {
    const derived = crypto.scryptSync(
      String(password),
      String(storedSalt),
      SCRYPT_KEY_LENGTH
    );
    const expected = Buffer.from(String(storedHash), 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch (_) {
    return false;
  }
}

function signAuthToken(user, rememberMe = true) {
  const now = Date.now();
  const ttl = rememberMe ? DEFAULT_TOKEN_TTL_MS : SHORT_TOKEN_TTL_MS;
  const payload = {
    jti: crypto.randomUUID(),
    uid: user.id,
    email: user.email,
    iat: now,
    exp: now + ttl,
  };

  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');

  return {
    token: `${encoded}.${signature}`,
    expiresAt: new Date(payload.exp).toISOString(),
  };
}

function verifyAuthToken(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;

  const [encoded, providedSig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');

  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!payload || !payload.uid || !payload.exp || payload.exp <= Date.now()) {
      return null;
    }
    if (payload.jti && revokedTokenIds.has(payload.jti)) {
      return null;
    }
    return payload;
  } catch (_) {
    return null;
  }
}

function revokeAuthToken(token) {
  pruneRevokedTokens();
  const payload = verifyAuthToken(token);
  if (payload && payload.jti) {
    revokedTokenIds.set(payload.jti, payload.exp);
  }
}

function toPublicAccount(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    mobile: user.mobile || '',
    vaultLockEnabled: Boolean(user.vaultLockEnabled),
    hasPinConfigured: Boolean(user.vaultPinHash && user.vaultPinSalt),
    notifications: {
      inApp: user.notifications?.inApp !== false,
      desktop: user.notifications?.desktop !== false,
      email: user.notifications?.email !== false,
      sms: user.notifications?.sms !== false,
    },
    createdAt: user.createdAt || null,
    updatedAt: user.updatedAt || null,
    lastLoginAt: user.lastLoginAt || null,
  };
}

/**
 * Keeps legacy user.json in sync with the active account so background
 * reminder checks always have current alert contact info.
 */
async function syncLegacyUserProfile(account) {
  await updateStore('user', (existing) => ({
    ...existing,
    userId: account.id,
    name: account.name,
    email: account.email,
    mobile: account.mobile || '',
    vaultLockEnabled: Boolean(account.vaultLockEnabled),
    vaultPinHash: account.vaultPinHash || null,
    vaultPinSalt: account.vaultPinSalt || null,
    notifications: account.notifications || existing.notifications,
    updatedAt: new Date().toISOString(),
  }));
}

async function signupUser(input = {}) {
  const name = String(input.name || '').trim().slice(0, 100);
  const email = String(input.email || '').trim().toLowerCase();
  const mobile = String(input.mobile || '').trim();
  const password = String(input.password || '');
  const confirmPassword =
    input.confirmPassword !== undefined ? String(input.confirmPassword) : password;

  if (!name || name.length < 2) {
    throw new AppError(
      400,
      'INVALID_NAME',
      'Full name must be at least 2 characters.'
    );
  }

  if (!email || !EMAIL_PATTERN.test(email)) {
    throw new AppError(
      400,
      'INVALID_EMAIL',
      'Please enter a valid email address.'
    );
  }

  if (mobile && !MOBILE_PATTERN.test(mobile)) {
    throw new AppError(
      400,
      'INVALID_MOBILE',
      'Please enter a valid mobile number (e.g., +88017XXXXXXXX).'
    );
  }

  if (password.length < 8 || password.length > 128) {
    throw new AppError(
      400,
      'WEAK_PASSWORD',
      'Password must be between 8 and 128 characters.'
    );
  }

  if (password !== confirmPassword) {
    throw new AppError(
      400,
      'PASSWORD_MISMATCH',
      'Passwords do not match.'
    );
  }

  const now = new Date().toISOString();
  const { hash, salt } = hashPassword(password);

  let createdAccount = null;

  await updateStore('users', (users) => {
    const duplicate = users.find((u) => u.email === email);
    if (duplicate) {
      throw new AppError(
        409,
        'EMAIL_ALREADY_EXISTS',
        'An account with this email already exists. Please sign in instead.'
      );
    }

    createdAccount = {
      id: crypto.randomUUID(),
      name,
      email,
      mobile,
      passwordHash: hash,
      passwordSalt: salt,
      vaultLockEnabled: false,
      vaultPinHash: null,
      vaultPinSalt: null,
      notifications: {
        inApp: true,
        desktop: true,
        email: true,
        sms: true,
      },
      createdAt: now,
      updatedAt: now,
      lastLoginAt: now,
    };

    return [...users, createdAccount];
  });

  await syncLegacyUserProfile(createdAccount);
  const session = signAuthToken(createdAccount, true);

  return {
    user: toPublicAccount(createdAccount),
    token: session.token,
    expiresAt: session.expiresAt,
  };
}

async function loginUser(input = {}) {
  const email = String(input.email || '').trim().toLowerCase();
  const password = String(input.password || '');
  const rememberMe = input.rememberMe !== false;

  if (!email || !password) {
    throw new AppError(
      400,
      'CREDENTIALS_REQUIRED',
      'Please enter both email and password.'
    );
  }

  const users = await readStore('users');
  const account = users.find((u) => u.email === email);

  if (!account || !verifyPassword(password, account.passwordHash, account.passwordSalt)) {
    throw new AppError(
      401,
      'INVALID_CREDENTIALS',
      'Invalid email or password. Please try again.'
    );
  }

  const now = new Date().toISOString();
  let updatedAccount = account;

  await updateStore('users', (list) =>
    list.map((u) => {
      if (u.id === account.id) {
        updatedAccount = { ...u, lastLoginAt: now };
        return updatedAccount;
      }
      return u;
    })
  );

  await syncLegacyUserProfile(updatedAccount);
  const session = signAuthToken(updatedAccount, rememberMe);

  return {
    user: toPublicAccount(updatedAccount),
    token: session.token,
    expiresAt: session.expiresAt,
  };
}

async function findAccountById(userId) {
  if (!userId) return null;
  const users = await readStore('users');
  return users.find((u) => u.id === userId) || null;
}

async function getAuthStatus() {
  const users = await readStore('users');
  return {
    hasUsers: users.length > 0,
    totalUsers: users.length,
  };
}

module.exports = {
  hashPassword,
  verifyPassword,
  signAuthToken,
  verifyAuthToken,
  revokeAuthToken,
  toPublicAccount,
  syncLegacyUserProfile,
  signupUser,
  loginUser,
  findAccountById,
  getAuthStatus,
};
