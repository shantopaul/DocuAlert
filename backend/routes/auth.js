/**
 * Auth & User Profile Routes (/api/auth & /api/user)
 * Handles signup, login, logout, JWT middleware (requireAuth), and owner notification settings.
 */
'use strict';

const crypto = require('crypto');
const express = require('express');
const { readStore, updateStore } = require('../utils/storage');
const { AppError, asyncHandler } = require('../middleware/errorHandler');

const SCRYPT_LEN = 64;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MOBILE_RE = /^[+]?[0-9\s\-()]{7,20}$/;
const FALLBACK_KEY = crypto.randomBytes(32);
const revokedJtis = new Set();

function sessionSecret() {
  const envKey = (process.env.SESSION_SECRET || process.env.ENCRYPTION_KEY || '').trim();
  return envKey && envKey !== 'replace_with_64_char_hex_secret_key'
    ? crypto.createHash('sha256').update(`docualert-auth:${envKey}`).digest()
    : FALLBACK_KEY;
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  return { hash: crypto.scryptSync(String(password), salt, SCRYPT_LEN).toString('hex'), salt };
}

function verifyPassword(password, hash, salt) {
  if (!password || !hash || !salt) return false;
  try {
    const a = crypto.scryptSync(String(password), String(salt), SCRYPT_LEN);
    const b = Buffer.from(String(hash), 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch (_) {
    return false;
  }
}

function signAuthToken(user, rememberMe = true) {
  const now = Date.now();
  const payload = { jti: crypto.randomUUID(), uid: user.id, email: user.email, iat: now, exp: now + (rememberMe ? 7 : 1) * 86400000 };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', sessionSecret()).update(encoded).digest('base64url');
  return { token: `${encoded}.${sig}`, expiresAt: new Date(payload.exp).toISOString() };
}

function verifyAuthToken(token) {
  if (!token || typeof token !== 'string') return null;
  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) return null;
  const expected = crypto.createHmac('sha256', sessionSecret()).update(encoded).digest('base64url');
  const a = Buffer.from(sig, 'utf8'), b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const p = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    return p?.uid && p.exp > Date.now() && !revokedJtis.has(p.jti) ? p : null;
  } catch (_) {
    return null;
  }
}

function validateContact(nameRaw, emailRaw, mobileRaw) {
  const name = String(nameRaw || '').trim().slice(0, 100);
  const email = String(emailRaw || '').trim().toLowerCase();
  const mobile = String(mobileRaw || '').trim();
  if (name.length < 2) throw new AppError(400, 'INVALID_NAME', 'Full name must be at least 2 characters.');
  if (!EMAIL_RE.test(email)) throw new AppError(400, 'INVALID_EMAIL', 'Please enter a valid email address.');
  if (mobile && !MOBILE_RE.test(mobile)) throw new AppError(400, 'INVALID_MOBILE', 'Please enter a valid mobile number (e.g., +88017XXXXXXXX).');
  return { name, email, mobile };
}

function toPublicAccount(u) {
  return {
    id: u.id, name: u.name, email: u.email, mobile: u.mobile || '',
    notifications: {
      inApp: u.notifications?.inApp !== false, desktop: u.notifications?.desktop !== false,
      email: u.notifications?.email !== false, sms: u.notifications?.sms !== false,
    },
    createdAt: u.createdAt || null, updatedAt: u.updatedAt || null, lastLoginAt: u.lastLoginAt || null,
  };
}

async function syncOwnerProfile(u) {
  await updateStore('user', (prev) => ({
    ...prev, userId: u.id, name: u.name, email: u.email, mobile: u.mobile || '',
    notifications: u.notifications || prev.notifications, updatedAt: new Date().toISOString(),
  }));
}

async function requireAuth(req, _res, next) {
  try {
    const m = typeof req.headers?.authorization === 'string' ? req.headers.authorization.match(/^Bearer\s+(.+)$/i) : null;
    const token = m ? m[1].trim() : '';
    const payload = verifyAuthToken(token);
    if (!payload) return next(new AppError(401, 'AUTH_REQUIRED', 'Please sign in to access your DocuAlert vault.'));
    const account = (await readStore('users')).find((u) => u.id === payload.uid);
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
  const { name, email, mobile } = validateContact(input.name, input.email, input.mobile);
  const password = String(input.password || '');
  const confirm = input.confirmPassword !== undefined ? String(input.confirmPassword) : password;
  if (password.length < 8 || password.length > 128) throw new AppError(400, 'WEAK_PASSWORD', 'Password must be 8–128 characters.');
  if (password !== confirm) throw new AppError(400, 'PASSWORD_MISMATCH', 'Passwords do not match.');

  const now = new Date().toISOString();
  const { hash, salt } = hashPassword(password);
  let created = null;
  await updateStore('users', (users) => {
    if (users.some((u) => u.email === email)) throw new AppError(409, 'EMAIL_ALREADY_EXISTS', 'An account with this email already exists.');
    created = { id: crypto.randomUUID(), name, email, mobile, passwordHash: hash, passwordSalt: salt, notifications: { inApp: true, desktop: true, email: true, sms: true }, createdAt: now, updatedAt: now, lastLoginAt: now };
    return [...users, created];
  });

  await syncOwnerProfile(created);
  const session = signAuthToken(created, true);
  res.status(201).json({ success: true, data: { user: toPublicAccount(created), token: session.token, expiresAt: session.expiresAt } });
}));

router.post('/login', asyncHandler(async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  if (!email || !password) throw new AppError(400, 'CREDENTIALS_REQUIRED', 'Please enter both email and password.');

  const account = (await readStore('users')).find((u) => u.email === email);
  if (!account || !verifyPassword(password, account.passwordHash, account.passwordSalt)) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
  }

  let updated = account;
  await updateStore('users', (list) => list.map((u) => (u.id === account.id ? (updated = { ...u, lastLoginAt: new Date().toISOString() }) : u)));
  await syncOwnerProfile(updated);
  const session = signAuthToken(updated, req.body?.rememberMe !== false);
  res.status(200).json({ success: true, data: { user: toPublicAccount(updated), token: session.token, expiresAt: session.expiresAt } });
}));

router.get('/me', requireAuth, asyncHandler(async (req, res) => res.status(200).json({ success: true, data: req.user })));

router.post('/logout', requireAuth, asyncHandler(async (req, res) => {
  const payload = verifyAuthToken(req.authToken);
  if (payload?.jti) {
    if (revokedJtis.size > 500) revokedJtis.clear();
    revokedJtis.add(payload.jti);
  }
  res.status(200).json({ success: true, data: { loggedOut: true } });
}));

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
    const { name, email, mobile } = validateContact(body.name ?? existing.name, body.email ?? existing.email, body.mobile ?? existing.mobile);
    if (email !== existing.email && users.some((u) => u.id !== userId && u.email === email)) {
      throw new AppError(409, 'EMAIL_ALREADY_EXISTS', 'That email address is already registered.');
    }
    const inc = body.notifications || {}, prev = existing.notifications || {};
    const notifications = {
      inApp: inc.inApp !== undefined ? Boolean(inc.inApp) : prev.inApp !== false,
      desktop: inc.desktop !== undefined ? Boolean(inc.desktop) : prev.desktop !== false,
      email: inc.email !== undefined ? Boolean(inc.email) : prev.email !== false,
      sms: inc.sms !== undefined ? Boolean(inc.sms) : prev.sms !== false,
    };
    updatedAccount = { ...existing, name, email, mobile, notifications, updatedAt: new Date().toISOString() };
    return users.map((u) => (u.id === userId ? updatedAccount : u));
  });

  await syncOwnerProfile(updatedAccount);
  res.status(200).json({ success: true, data: toPublicAccount(updatedAccount) });
}));

router.requireAuth = requireAuth;
router.userRouter = userRouter;
module.exports = router;
