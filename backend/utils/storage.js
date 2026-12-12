/**
 * Cloudflare D1 SQLite Storage Module
 * Reads and updates app data tables (users, documents, reminders, notifications, app_settings)
 * directly over the Cloudflare D1 HTTP API.
 */
'use strict';

const { AppError } = require('../middleware/errorHandler');

const PLACEHOLDERS = new Set(['your_cloudflare_d1_api_token', 'your_d1_database_id']);
const DEFAULT_PREFS = { inApp: true, desktop: true, email: true, sms: true };
let schemaInitializedFor = '';

function getD1Config() {
  const accountId = (process.env.CLOUDFLARE_ACCOUNT_ID || process.env.R2_ACCOUNT_ID || '').trim();
  const databaseId = (process.env.D1_DATABASE_ID || '').trim();
  const apiToken = (process.env.CLOUDFLARE_API_TOKEN || '').trim();
  if (!accountId || !databaseId || !apiToken || PLACEHOLDERS.has(databaseId) || PLACEHOLDERS.has(apiToken)) {
    return null;
  }
  return {
    sig: `${accountId}:${databaseId}`,
    apiToken,
    endpoint: `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/d1/database/${encodeURIComponent(databaseId)}/query`,
  };
}

function isD1Configured() {
  return Boolean(getD1Config());
}

async function executeQuery(sql, params = []) {
  const cfg = getD1Config();
  if (!cfg) throw new AppError(503, 'D1_NOT_CONFIGURED', 'Cloudflare D1 credentials are required in .env.');

  const res = await fetch(cfg.endpoint, {
    method: 'POST',
    headers: { Authorization: `Bearer ${cfg.apiToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ sql, params }),
  });
  const payload = await res.json().catch(() => null);
  if (!res.ok || !payload || payload.success === false) {
    const errMsg = payload?.errors?.[0]?.message || `Cloudflare D1 HTTP ${res.status}`;
    throw new AppError(502, 'DATABASE_QUERY_FAILED', `Cloudflare D1 query failed: ${errMsg}`);
  }
  const first = Array.isArray(payload.result) ? payload.result[0] : null;
  return { results: first?.results || [], meta: first?.meta || {} };
}

async function ensureDataStore() {
  const cfg = getD1Config();
  if (!cfg || schemaInitializedFor === cfg.sig) return Boolean(cfg);

  const tables = [
    `CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, mobile TEXT DEFAULT '', password_hash TEXT NOT NULL, password_salt TEXT NOT NULL, notifications_json TEXT NOT NULL, created_at TEXT, updated_at TEXT, last_login_at TEXT)`,
    `CREATE TABLE IF NOT EXISTS documents (id TEXT PRIMARY KEY, user_id TEXT, name TEXT NOT NULL, document_type TEXT NOT NULL, category TEXT NOT NULL, is_sensitive INTEGER DEFAULT 0, issue_date TEXT, expiry_date TEXT, reminder_needed INTEGER DEFAULT 1, priority TEXT NOT NULL, r2_key TEXT, original_file_name TEXT, mime_type TEXT, file_size INTEGER, encryption_iv TEXT, encryption_auth_tag TEXT, encryption_algorithm TEXT, connection_note TEXT DEFAULT '', created_at TEXT, updated_at TEXT, last_renewed_at TEXT)`,
    `CREATE TABLE IF NOT EXISTS reminders (id TEXT PRIMARY KEY, user_id TEXT, document_id TEXT NOT NULL, document_name TEXT, document_type TEXT, category TEXT, priority TEXT NOT NULL, expiry_date TEXT, schedule_days_json TEXT NOT NULL, channels_json TEXT NOT NULL, enabled INTEGER DEFAULT 1, sent_milestones_json TEXT NOT NULL, last_notified_at TEXT, created_at TEXT, updated_at TEXT)`,
    `CREATE TABLE IF NOT EXISTS notifications (id TEXT PRIMARY KEY, user_id TEXT, document_id TEXT, reminder_id TEXT, document_name TEXT, document_type TEXT, category TEXT, priority TEXT, expiry_date TEXT, days_remaining INTEGER, status TEXT, milestone TEXT, title TEXT NOT NULL, message TEXT NOT NULL, is_read INTEGER DEFAULT 0, desktop_pending INTEGER DEFAULT 0, channels_json TEXT NOT NULL, created_at TEXT)`,
    `CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value_json TEXT NOT NULL, updated_at TEXT)`,
  ];
  for (const sql of tables) await executeQuery(sql);
  schemaInitializedFor = cfg.sig;
  return true;
}

function parseJson(str, fallback) {
  try { return str ? JSON.parse(str) : fallback; } catch (_) { return fallback; }
}

const TABLES = {
  users: {
    orderBy: 'created_at ASC',
    columns: ['id', 'name', 'email', 'mobile', 'password_hash', 'password_salt', 'notifications_json', 'created_at', 'updated_at', 'last_login_at'],
    fromRow: (r) => ({
      id: r.id, name: r.name, email: r.email, mobile: r.mobile || '', passwordHash: r.password_hash, passwordSalt: r.password_salt,
      notifications: parseJson(r.notifications_json, DEFAULT_PREFS), createdAt: r.created_at || null, updatedAt: r.updated_at || null, lastLoginAt: r.last_login_at || null,
    }),
    toParams: (u) => [u.id, u.name, u.email, u.mobile || '', u.passwordHash, u.passwordSalt, JSON.stringify(u.notifications || DEFAULT_PREFS), u.createdAt || null, u.updatedAt || null, u.lastLoginAt || null],
  },
  documents: {
    orderBy: 'created_at ASC',
    columns: ['id', 'user_id', 'name', 'document_type', 'category', 'is_sensitive', 'issue_date', 'expiry_date', 'reminder_needed', 'priority', 'r2_key', 'original_file_name', 'mime_type', 'file_size', 'encryption_iv', 'encryption_auth_tag', 'encryption_algorithm', 'connection_note', 'created_at', 'updated_at', 'last_renewed_at'],
    fromRow: (r) => ({
      id: r.id, userId: r.user_id || null, name: r.name, documentType: r.document_type, category: r.category,
      isSensitive: Boolean(r.is_sensitive), issueDate: r.issue_date || null, expiryDate: r.expiry_date || null,
      reminderNeeded: Boolean(r.reminder_needed), priority: r.priority, r2Key: r.r2_key || null,
      originalFileName: r.original_file_name || null, mimeType: r.mime_type || null,
      fileSize: r.file_size !== null ? Number(r.file_size) : null, encryptionIv: r.encryption_iv || null,
      encryptionAuthTag: r.encryption_auth_tag || null, encryptionAlgorithm: r.encryption_algorithm || 'aes-256-gcm',
      connectionNote: r.connection_note || '', createdAt: r.created_at || null, updatedAt: r.updated_at || null, lastRenewedAt: r.last_renewed_at || null,
    }),
    toParams: (d) => [
      d.id, d.userId || null, d.name, d.documentType, d.category, d.isSensitive ? 1 : 0, d.issueDate || null,
      d.expiryDate || null, d.reminderNeeded ? 1 : 0, d.priority, d.r2Key || null, d.originalFileName || null,
      d.mimeType || null, d.fileSize ?? null, d.encryptionIv || null, d.encryptionAuthTag || null,
      d.encryptionAlgorithm || 'aes-256-gcm', d.connectionNote || '', d.createdAt || null, d.updatedAt || null, d.lastRenewedAt || null,
    ],
  },
  reminders: {
    orderBy: 'created_at ASC',
    columns: ['id', 'user_id', 'document_id', 'document_name', 'document_type', 'category', 'priority', 'expiry_date', 'schedule_days_json', 'channels_json', 'enabled', 'sent_milestones_json', 'last_notified_at', 'created_at', 'updated_at'],
    fromRow: (r) => ({
      id: r.id, userId: r.user_id || null, documentId: r.document_id, documentName: r.document_name || '',
      documentType: r.document_type || 'Other', category: r.category || 'Other', priority: r.priority,
      expiryDate: r.expiry_date || null, scheduleDays: parseJson(r.schedule_days_json, []),
      channels: parseJson(r.channels_json, {}), enabled: Boolean(r.enabled),
      sentMilestones: parseJson(r.sent_milestones_json, []), lastNotifiedAt: r.last_notified_at || null,
      createdAt: r.created_at || null, updatedAt: r.updated_at || null,
    }),
    toParams: (r) => [
      r.id, r.userId || null, r.documentId, r.documentName || '', r.documentType || 'Other', r.category || 'Other',
      r.priority, r.expiryDate || null, JSON.stringify(r.scheduleDays || []), JSON.stringify(r.channels || {}),
      r.enabled === false ? 0 : 1, JSON.stringify(r.sentMilestones || []), r.lastNotifiedAt || null, r.createdAt || null, r.updatedAt || null,
    ],
  },
  notifications: {
    orderBy: 'created_at DESC',
    columns: ['id', 'user_id', 'document_id', 'reminder_id', 'document_name', 'document_type', 'category', 'priority', 'expiry_date', 'days_remaining', 'status', 'milestone', 'title', 'message', 'is_read', 'desktop_pending', 'channels_json', 'created_at'],
    fromRow: (r) => {
      const n = Number(r.milestone);
      const milestone = r.milestone == null || r.milestone === '' ? null : Number.isFinite(n) && String(n) === String(r.milestone) ? n : r.milestone;
      return {
        id: r.id, userId: r.user_id || null, documentId: r.document_id || null, reminderId: r.reminder_id || null,
        documentName: r.document_name || '', documentType: r.document_type || 'Other', category: r.category || 'Other',
        priority: r.priority || 'Medium', expiryDate: r.expiry_date || null,
        daysRemaining: r.days_remaining != null ? Number(r.days_remaining) : null, status: r.status || 'Expiring Soon',
        milestone, title: r.title, message: r.message, read: Boolean(r.is_read), desktopPending: Boolean(r.desktop_pending),
        channels: parseJson(r.channels_json, {}), createdAt: r.created_at || null,
      };
    },
    toParams: (n) => [
      n.id, n.userId || null, n.documentId || null, n.reminderId || null, n.documentName || '', n.documentType || 'Other',
      n.category || 'Other', n.priority || 'Medium', n.expiryDate || null, typeof n.daysRemaining === 'number' ? n.daysRemaining : null,
      n.status || 'Expiring Soon', n.milestone != null ? String(n.milestone) : null, n.title || '', n.message || '',
      n.read ? 1 : 0, n.desktopPending ? 1 : 0, JSON.stringify(n.channels || {}), n.createdAt || null,
    ],
  },
};

const defaultOwner = () => ({ name: 'DocuAlert Owner', email: '', mobile: '', notifications: { ...DEFAULT_PREFS }, updatedAt: null });

async function readStore(storeName) {
  await ensureDataStore();
  if (storeName === 'user') {
    const { results } = await executeQuery('SELECT value_json FROM app_settings WHERE key = ?', ['owner_profile']);
    return results.length > 0 ? parseJson(results[0].value_json, defaultOwner()) : defaultOwner();
  }
  const cfg = TABLES[storeName];
  if (!cfg) throw new Error(`Unknown store: ${storeName}`);
  const { results } = await executeQuery(`SELECT * FROM ${storeName} ORDER BY ${cfg.orderBy}`);
  return results.map(cfg.fromRow);
}

const writeQueues = new Map();

async function updateStore(storeName, updaterFn) {
  const prev = writeQueues.get(storeName) || Promise.resolve();
  const next = prev.then(async () => {
    const current = await readStore(storeName);
    const updated = await updaterFn(current);
    await ensureDataStore();

    if (storeName === 'user') {
      await executeQuery('INSERT OR REPLACE INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?)', ['owner_profile', JSON.stringify(updated || {}), new Date().toISOString()]);
      return updated;
    }

    const cfg = TABLES[storeName];
    const rows = Array.isArray(updated) ? updated : [];
    const sql = `INSERT OR REPLACE INTO ${storeName} (${cfg.columns.join(', ')}) VALUES (${cfg.columns.map(() => '?').join(', ')})`;
    for (const item of rows) await executeQuery(sql, cfg.toParams(item));

    const keep = new Set(rows.map((r) => r.id));
    const { results } = await executeQuery(`SELECT id FROM ${storeName}`);
    for (const row of results) {
      if (!keep.has(row.id)) await executeQuery(`DELETE FROM ${storeName} WHERE id = ?`, [row.id]);
    }
    return rows;
  });
  writeQueues.set(storeName, next.catch(() => {}));
  return next;
}

module.exports = { isD1Configured, ensureDataStore, readStore, updateStore };
