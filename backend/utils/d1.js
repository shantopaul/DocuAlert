'use strict';

const { AppError } = require('../middleware/errorHandler');

const PLACEHOLDER_TOKENS = new Set([
  'your_cloudflare_d1_api_token',
  'your_d1_database_id',
]);

let schemaInitializedFor = '';

function getD1Config() {
  const accountId = (
    process.env.CLOUDFLARE_ACCOUNT_ID ||
    process.env.R2_ACCOUNT_ID ||
    ''
  ).trim();
  const databaseId = (process.env.D1_DATABASE_ID || '').trim();
  const apiToken = (process.env.CLOUDFLARE_API_TOKEN || '').trim();

  if (
    !accountId ||
    !databaseId ||
    !apiToken ||
    PLACEHOLDER_TOKENS.has(databaseId) ||
    PLACEHOLDER_TOKENS.has(apiToken)
  ) {
    return null;
  }

  return {
    accountId,
    databaseId,
    apiToken,
    endpoint: `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/d1/database/${encodeURIComponent(databaseId)}/query`,
  };
}

/**
 * Returns true when Cloudflare D1 SQLite credentials are configured and
 * no local test override directory (DOCUALERT_DATA_DIR) is forcing local JSON.
 */
function isD1Configured() {
  if (process.env.DOCUALERT_DATA_DIR) {
    return false;
  }
  return Boolean(getD1Config());
}

/**
 * Executes a parameterized SQL statement against Cloudflare D1 via official HTTP API.
 * @param {string} sql
 * @param {Array<any>} [params]
 */
async function executeQuery(sql, params = []) {
  const cfg = getD1Config();
  if (!cfg) {
    throw new AppError(
      503,
      'D1_NOT_CONFIGURED',
      'Cloudflare D1 database is not configured.'
    );
  }

  const response = await fetch(cfg.endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.apiToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ sql, params }),
  });

  let payload = null;
  try {
    payload = await response.json();
  } catch (_) {
    payload = null;
  }

  if (!response.ok || !payload || payload.success === false) {
    const errMsg =
      payload?.errors?.[0]?.message ||
      `Cloudflare D1 HTTP ${response.status}`;
    console.error('[DocuAlert D1 Error]:', errMsg);
    throw new AppError(
      502,
      'DATABASE_QUERY_FAILED',
      `Cloudflare D1 query failed: ${errMsg}`
    );
  }

  const firstResult = Array.isArray(payload.result) ? payload.result[0] : null;
  return {
    results: firstResult?.results || [],
    meta: firstResult?.meta || {},
  };
}

/**
 * Creates all 5 relational SQLite tables in Cloudflare D1 idempotently on startup.
 */
async function ensureD1Schema() {
  const cfg = getD1Config();
  if (!cfg) return false;

  const sig = `${cfg.accountId}:${cfg.databaseId}`;
  if (schemaInitializedFor === sig) return true;

  const statements = [
    `CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      mobile TEXT DEFAULT '',
      password_hash TEXT NOT NULL,
      password_salt TEXT NOT NULL,
      vault_lock_enabled INTEGER DEFAULT 0,
      vault_pin_hash TEXT,
      vault_pin_salt TEXT,
      notifications_json TEXT NOT NULL,
      created_at TEXT,
      updated_at TEXT,
      last_login_at TEXT
    )`,
    `CREATE TABLE IF NOT EXISTS documents (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      name TEXT NOT NULL,
      document_type TEXT NOT NULL,
      category TEXT NOT NULL,
      is_sensitive INTEGER DEFAULT 0,
      issue_date TEXT,
      expiry_date TEXT,
      reminder_needed INTEGER DEFAULT 1,
      priority TEXT NOT NULL,
      r2_key TEXT,
      original_file_name TEXT,
      mime_type TEXT,
      file_size INTEGER,
      encryption_iv TEXT,
      encryption_auth_tag TEXT,
      encryption_algorithm TEXT,
      connection_note TEXT DEFAULT '',
      created_at TEXT,
      updated_at TEXT,
      last_renewed_at TEXT
    )`,
    `CREATE TABLE IF NOT EXISTS reminders (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      document_id TEXT NOT NULL,
      document_name TEXT,
      document_type TEXT,
      category TEXT,
      priority TEXT NOT NULL,
      expiry_date TEXT,
      schedule_days_json TEXT NOT NULL,
      channels_json TEXT NOT NULL,
      enabled INTEGER DEFAULT 1,
      sent_milestones_json TEXT NOT NULL,
      last_notified_at TEXT,
      created_at TEXT,
      updated_at TEXT
    )`,
    `CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      document_id TEXT,
      reminder_id TEXT,
      document_name TEXT,
      document_type TEXT,
      category TEXT,
      priority TEXT,
      expiry_date TEXT,
      days_remaining INTEGER,
      status TEXT,
      milestone TEXT,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      is_read INTEGER DEFAULT 0,
      desktop_pending INTEGER DEFAULT 0,
      channels_json TEXT NOT NULL,
      created_at TEXT
    )`,
    `CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT
    )`,
  ];

  for (const sql of statements) {
    await executeQuery(sql);
  }

  schemaInitializedFor = sig;
  return true;
}

function safeParseJson(str, fallback) {
  if (!str) return fallback;
  try {
    return JSON.parse(str);
  } catch (_) {
    return fallback;
  }
}

function parseMilestone(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  const num = Number(raw);
  return Number.isFinite(num) && String(num) === String(raw) ? num : raw;
}

/**
 * Reads an entire logical store from its real Cloudflare D1 SQLite table.
 */
async function readD1Store(storeName, defaultFactory) {
  await ensureD1Schema();

  if (storeName === 'users') {
    const { results } = await executeQuery(
      'SELECT * FROM users ORDER BY created_at ASC'
    );
    return results.map((r) => ({
      id: r.id,
      name: r.name,
      email: r.email,
      mobile: r.mobile || '',
      passwordHash: r.password_hash,
      passwordSalt: r.password_salt,
      vaultLockEnabled: Boolean(r.vault_lock_enabled),
      vaultPinHash: r.vault_pin_hash || null,
      vaultPinSalt: r.vault_pin_salt || null,
      notifications: safeParseJson(r.notifications_json, {
        inApp: true,
        desktop: true,
        email: true,
        sms: true,
      }),
      createdAt: r.created_at || null,
      updatedAt: r.updated_at || null,
      lastLoginAt: r.last_login_at || null,
    }));
  }

  if (storeName === 'documents') {
    const { results } = await executeQuery(
      'SELECT * FROM documents ORDER BY created_at ASC'
    );
    return results.map((r) => ({
      id: r.id,
      userId: r.user_id || null,
      name: r.name,
      documentType: r.document_type,
      category: r.category,
      isSensitive: Boolean(r.is_sensitive),
      issueDate: r.issue_date || null,
      expiryDate: r.expiry_date || null,
      reminderNeeded: Boolean(r.reminder_needed),
      priority: r.priority,
      r2Key: r.r2_key || null,
      originalFileName: r.original_file_name || null,
      mimeType: r.mime_type || null,
      fileSize: r.file_size !== null ? Number(r.file_size) : null,
      encryptionIv: r.encryption_iv || null,
      encryptionAuthTag: r.encryption_auth_tag || null,
      encryptionAlgorithm: r.encryption_algorithm || 'aes-256-gcm',
      connectionNote: r.connection_note || '',
      createdAt: r.created_at || null,
      updatedAt: r.updated_at || null,
      lastRenewedAt: r.last_renewed_at || null,
    }));
  }

  if (storeName === 'reminders') {
    const { results } = await executeQuery(
      'SELECT * FROM reminders ORDER BY created_at ASC'
    );
    return results.map((r) => ({
      id: r.id,
      userId: r.user_id || null,
      documentId: r.document_id,
      documentName: r.document_name || '',
      documentType: r.document_type || 'Other',
      category: r.category || 'Other',
      priority: r.priority,
      expiryDate: r.expiry_date || null,
      scheduleDays: safeParseJson(r.schedule_days_json, []),
      channels: safeParseJson(r.channels_json, {}),
      enabled: Boolean(r.enabled),
      sentMilestones: safeParseJson(r.sent_milestones_json, []),
      lastNotifiedAt: r.last_notified_at || null,
      createdAt: r.created_at || null,
      updatedAt: r.updated_at || null,
    }));
  }

  if (storeName === 'notifications') {
    const { results } = await executeQuery(
      'SELECT * FROM notifications ORDER BY created_at DESC'
    );
    return results.map((r) => ({
      id: r.id,
      userId: r.user_id || null,
      documentId: r.document_id || null,
      reminderId: r.reminder_id || null,
      documentName: r.document_name || '',
      documentType: r.document_type || 'Other',
      category: r.category || 'Other',
      priority: r.priority || 'Medium',
      expiryDate: r.expiry_date || null,
      daysRemaining:
        r.days_remaining !== null && r.days_remaining !== undefined
          ? Number(r.days_remaining)
          : null,
      status: r.status || 'Expiring Soon',
      milestone: parseMilestone(r.milestone),
      title: r.title,
      message: r.message,
      read: Boolean(r.is_read),
      desktopPending: Boolean(r.desktop_pending),
      channels: safeParseJson(r.channels_json, {}),
      createdAt: r.created_at || null,
    }));
  }

  if (storeName === 'user') {
    const { results } = await executeQuery(
      'SELECT value_json FROM app_settings WHERE key = ?',
      ['owner_profile']
    );
    if (results.length > 0 && results[0].value_json) {
      return safeParseJson(results[0].value_json, defaultFactory());
    }
    const fallback = defaultFactory();
    await writeD1Store('user', fallback);
    return fallback;
  }

  throw new Error(`Unsupported D1 store: ${storeName}`);
}

async function deleteRemovedIds(tableName, incomingRows) {
  const { results } = await executeQuery(`SELECT id FROM ${tableName}`);
  const keepIds = new Set(incomingRows.map((r) => r.id));
  for (const row of results) {
    if (!keepIds.has(row.id)) {
      await executeQuery(`DELETE FROM ${tableName} WHERE id = ?`, [row.id]);
    }
  }
}

/**
 * Persists a logical store into its Cloudflare D1 SQLite table using parameterized upserts/deletes.
 */
async function writeD1Store(storeName, data) {
  await ensureD1Schema();

  if (storeName === 'user') {
    await executeQuery(
      `INSERT OR REPLACE INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?)`,
      ['owner_profile', JSON.stringify(data || {}), new Date().toISOString()]
    );
    return data;
  }

  const rows = Array.isArray(data) ? data : [];

  if (storeName === 'users') {
    for (const u of rows) {
      await executeQuery(
        `INSERT OR REPLACE INTO users (
          id, name, email, mobile, password_hash, password_salt,
          vault_lock_enabled, vault_pin_hash, vault_pin_salt,
          notifications_json, created_at, updated_at, last_login_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          u.id,
          u.name,
          u.email,
          u.mobile || '',
          u.passwordHash,
          u.passwordSalt,
          u.vaultLockEnabled ? 1 : 0,
          u.vaultPinHash || null,
          u.vaultPinSalt || null,
          JSON.stringify(u.notifications || {}),
          u.createdAt || null,
          u.updatedAt || null,
          u.lastLoginAt || null,
        ]
      );
    }
    await deleteRemovedIds('users', rows);
    return rows;
  }

  if (storeName === 'documents') {
    for (const d of rows) {
      await executeQuery(
        `INSERT OR REPLACE INTO documents (
          id, user_id, name, document_type, category, is_sensitive,
          issue_date, expiry_date, reminder_needed, priority,
          r2_key, original_file_name, mime_type, file_size,
          encryption_iv, encryption_auth_tag, encryption_algorithm,
          connection_note, created_at, updated_at, last_renewed_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          d.id,
          d.userId || null,
          d.name,
          d.documentType,
          d.category,
          d.isSensitive ? 1 : 0,
          d.issueDate || null,
          d.expiryDate || null,
          d.reminderNeeded ? 1 : 0,
          d.priority,
          d.r2Key || null,
          d.originalFileName || null,
          d.mimeType || null,
          d.fileSize ?? null,
          d.encryptionIv || null,
          d.encryptionAuthTag || null,
          d.encryptionAlgorithm || 'aes-256-gcm',
          d.connectionNote || '',
          d.createdAt || null,
          d.updatedAt || null,
          d.lastRenewedAt || null,
        ]
      );
    }
    await deleteRemovedIds('documents', rows);
    return rows;
  }

  if (storeName === 'reminders') {
    for (const r of rows) {
      await executeQuery(
        `INSERT OR REPLACE INTO reminders (
          id, user_id, document_id, document_name, document_type, category,
          priority, expiry_date, schedule_days_json, channels_json,
          enabled, sent_milestones_json, last_notified_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          r.id,
          r.userId || null,
          r.documentId,
          r.documentName || '',
          r.documentType || 'Other',
          r.category || 'Other',
          r.priority,
          r.expiryDate || null,
          JSON.stringify(r.scheduleDays || []),
          JSON.stringify(r.channels || {}),
          r.enabled === false ? 0 : 1,
          JSON.stringify(r.sentMilestones || []),
          r.lastNotifiedAt || null,
          r.createdAt || null,
          r.updatedAt || null,
        ]
      );
    }
    await deleteRemovedIds('reminders', rows);
    return rows;
  }

  if (storeName === 'notifications') {
    for (const n of rows) {
      await executeQuery(
        `INSERT OR REPLACE INTO notifications (
          id, user_id, document_id, reminder_id, document_name, document_type,
          category, priority, expiry_date, days_remaining, status, milestone,
          title, message, is_read, desktop_pending, channels_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          n.id,
          n.userId || null,
          n.documentId || null,
          n.reminderId || null,
          n.documentName || '',
          n.documentType || 'Other',
          n.category || 'Other',
          n.priority || 'Medium',
          n.expiryDate || null,
          typeof n.daysRemaining === 'number' ? n.daysRemaining : null,
          n.status || 'Expiring Soon',
          n.milestone !== null && n.milestone !== undefined
            ? String(n.milestone)
            : null,
          n.title || '',
          n.message || '',
          n.read ? 1 : 0,
          n.desktopPending ? 1 : 0,
          JSON.stringify(n.channels || {}),
          n.createdAt || null,
        ]
      );
    }
    await deleteRemovedIds('notifications', rows);
    return rows;
  }

  throw new Error(`Unsupported D1 store: ${storeName}`);
}

module.exports = {
  getD1Config,
  isD1Configured,
  executeQuery,
  ensureD1Schema,
  readD1Store,
  writeD1Store,
};
