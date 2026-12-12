/**
 * Auth & User Profile Routes (/api/auth & /api/user)
 * Handles signup, login, logout, JWT middleware (requireAuth), and owner profile/notification settings.
 */
'use strict';

const crypto = require('crypto');
const express = require('express');
const { readStore, updateStore } = require('../utils/storage');
const { AppError, asyncHandler } = require('../middleware/errorHandler');

const SCRYPT_LEN = 64;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MOBILE_PATTERN = /^[+]?[0-9\s\-()]{7,20}$/;
const FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');
const revokedTokens = new Map();

function getSessionSecret() {
  const envKey = (process.env.SESSION_SECRET || process.env.ENCRYPTION_KEY || '').trim();
  return envKey && envKey !== 'replace_with_64_char_hex_secret_key'
    ? crypto.createHash('sha256').update(`docualert-auth:${envKey}`).digest()
    : Buffer.from(FALLBACK_SECRET, 'hex');
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  return { hash: crypto.scryptSync(String(password), salt, SCRYPT_LEN).toString('hex'), salt };
}

function verifyPassword(password, storedHash, storedSalt) {
  if (!password || !storedHash || !storedSalt) return false;
  try {
    const derived = crypto.scryptSync(String(password), String(storedSalt), SCRYPT_LEN);
    const expected = Buffer.from(String(storedHash), 'hex');
    return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
  } catch (_) {
    return false;
  }
}

function signAuthToken(user, rememberMe = true) {
  const now = Date.now();
  const payload = { jti: crypto.randomUUID(), uid: user.id, email: user.email, iat: now, exp: now + (rememberMe ? 7 : 1) * 86400000 };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(encoded).digest('base64url');
  return { token: `${encoded}.${sig}`, expiresAt: new Date(payload.exp).toISOString() };
}

function verifyAuthToken(token) {
  if (!token || typeof token !== 'string') return null;
  const [encoded, providedSig] = token.split('.');
  if (!encoded || !providedSig) return null;

  const expectedSig = crypto.createHmac('sha256', getSessionSecret()).update(encoded).digest('base64url');
  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!payload?.uid || !payload.exp || payload.exp <= Date.now()) return null;
    if (payload.jti && revokedTokens.has(payload.jti)) return null;
    return payload;
  } catch (_) {
    return null;
  }
}

function toPublicAccount(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    mobile: user.mobile || '',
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

async function syncLegacyUserProfile(account) {
  await updateStore('user', (existing) => ({
    ...existing, userId: account.id, name: account.name, email: account.email,
    mobile: account.mobile || '', notifications: account.notifications || existing.notifications,
    updatedAt: new Date().toISOString(),
  }));
}

async function requireAuth(req, _res, next) {
  try {
    const header = req.headers?.authorization;
    const match = typeof header === 'string' ? header.match(/^Bearer\s+(.+)$/i) : null;
    const token = match ? match[1].trim() : '';
    const payload = verifyAuthToken(token);
    if (!payload) return next(new AppError(401, 'AUTH_REQUIRED', 'Please sign in to access your DocuAlert vault.'));

    const users = await readStore('users');
    const account = users.find((u) => u.id === payload.uid);
    if (!account) return next(new AppError(401, 'AUTH_REQUIRED', 'Your session is no longer valid. Please sign in again.'));

    req.authToken = token;
    req.authAccount = account;
    req.user = toPublicAccount(account);
    return next();
  } catch (err) {
    return next(err);
  }
}

const router = express.Router();

router.get('/status', asyncHandler(async (_req, res) => {
  const users = await readStore('users');
  res.status(200).json({ success: true, data: { hasUsers: users.length > 0, totalUsers: users.length } });
}));

router.post('/signup', asyncHandler(async (req, res) => {
  const input = req.body || {};
  const name = String(input.name || '').trim().slice(0, 100);
  const email = String(input.email || '').trim().toLowerCase();
  const mobile = String(input.mobile || '').trim();
  const password = String(input.password || '');
  const confirm = input.confirmPassword !== undefined ? String(input.confirmPassword) : password;

  if (!name || name.length < 2) throw new AppError(400, 'INVALID_NAME', 'Full name must be at least 2 characters.');
  if (!email || !EMAIL_PATTERN.test(email)) throw new AppError(400, 'INVALID_EMAIL', 'Please enter a valid email address.');
  if (mobile && !MOBILE_PATTERN.test(mobile)) throw new AppError(400, 'INVALID_MOBILE', 'Please enter a valid mobile number (e.g., +88017XXXXXXXX).');
  if (password.length < 8 || password.length > 128) throw new AppError(400, 'WEAK_PASSWORD', 'Password must be between 8 and 128 characters.');
  if (password !== confirm) throw new AppError(400, 'PASSWORD_MISMATCH', 'Passwords do not match.');

  const now = new Date().toISOString();
  const { hash, salt } = hashPassword(password);
  let created = null;

  await updateStore('users', (users) => {
    if (users.find((u) => u.email === email)) throw new AppError(409, 'EMAIL_ALREADY_EXISTS', 'An account with this email already exists.');
    created = { id: crypto.randomUUID(), name, email, mobile, passwordHash: hash, passwordSalt: salt, notifications: { inApp: true, desktop: true, email: true, sms: true }, createdAt: now, updatedAt: now, lastLoginAt: now };
    return [...users, created];
  });

  await syncLegacyUserProfile(created);
  const session = signAuthToken(created, true);
  res.status(201).json({ success: true, data: { user: toPublicAccount(created), token: session.token, expiresAt: session.expiresAt } });
}));

router.post('/login', asyncHandler(async (req, res) => {
  const input = req.body || {};
  const email = String(input.email || '').trim().toLowerCase();
  const password = String(input.password || '');
  if (!email || !password) throw new AppError(400, 'CREDENTIALS_REQUIRED', 'Please enter both email and password.');

  const users = await readStore('users');
  const account = users.find((u) => u.email === email);
  if (!account || !verifyPassword(password, account.passwordHash, account.passwordSalt)) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
  }

  const now = new Date().toISOString();
  let updated = account;
  await updateStore('users', (list) => list.map((u) => (u.id === account.id ? (updated = { ...u, lastLoginAt: now }) : u)));

  await syncLegacyUserProfile(updated);
  const session = signAuthToken(updated, input.rememberMe !== false);
  res.status(200).json({ success: true, data: { user: toPublicAccount(updated), token: session.token, expiresAt: session.expiresAt } });
}));

router.get('/me', requireAuth, asyncHandler(async (req, res) => res.status(200).json({ success: true, data: req.user })));

router.post('/logout', requireAuth, asyncHandler(async (req, res) => {
  const now = Date.now();
  for (const [jti, exp] of revokedTokens.entries()) if (exp <= now) revokedTokens.delete(jti);
  const payload = verifyAuthToken(req.authToken);
  if (payload?.jti) revokedTokens.set(payload.jti, payload.exp);
  res.status(200).json({ success: true, data: { loggedOut: true } });
}));

// /api/user sub-router (Profile & Notification Channels)
const userRouter = express.Router();
userRouter.use(requireAuth);
userRouter.get('/', asyncHandler(async (req, res) => res.status(200).json({ success: true, data: req.user })));

userRouter.put('/', asyncHandler(async (req, res) => {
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
    if (mobile && !MOBILE_PATTERN.test(mobile)) throw new AppError(400, 'INVALID_MOBILE', 'Please enter a valid mobile number (e.g., +8801XXXXXXXXX).');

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

router.requireAuth = requireAuth;
router.userRouter = userRouter;
module.exports = router;
