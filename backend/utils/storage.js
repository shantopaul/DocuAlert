'use strict';

const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const d1 = require('./d1');

const DEFAULT_DATA_DIR = path.join(__dirname, '..', 'data');

const STORE_DEFAULTS = {
  users: () => [],
  documents: () => [],
  reminders: () => [],
  notifications: () => [],
  user: () => ({
    name: 'DocuAlert Owner',
    email: '',
    mobile: '',
    vaultLockEnabled: false,
    vaultPinHash: null,
    vaultPinSalt: null,
    notifications: {
      inApp: true,
      desktop: true,
      email: true,
      sms: true,
    },
    updatedAt: null,
  }),
};

// Per-store promise chain to serialize concurrent writes safely within the Node process.
const writeQueues = new Map();

function getDataDir() {
  return process.env.DOCUALERT_DATA_DIR
    ? path.resolve(process.env.DOCUALERT_DATA_DIR)
    : DEFAULT_DATA_DIR;
}

function resolveStorePath(storeName) {
  if (!Object.prototype.hasOwnProperty.call(STORE_DEFAULTS, storeName)) {
    throw new Error(`Unknown metadata store: "${storeName}"`);
  }
  return path.join(getDataDir(), `${storeName}.json`);
}

function enqueue(storeName, task) {
  const previous = writeQueues.get(storeName) || Promise.resolve();
  const next = previous.then(task, task);
  writeQueues.set(
    storeName,
    next.catch(() => {})
  );
  return next;
}

async function atomicWriteJson(filePath, data) {
  const dir = path.dirname(filePath);
  await fs.mkdir(dir, { recursive: true });

  const serialized = `${JSON.stringify(data, null, 2)}\n`;
  const tempPath = `${filePath}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;

  try {
    await fs.writeFile(tempPath, serialized, 'utf8');
    await fs.rename(tempPath, filePath);
  } catch (err) {
    // Clean up orphaned temp file if write or rename fails
    try {
      await fs.unlink(tempPath);
    } catch (_) {
      // Ignore cleanup errors
    }
    throw err;
  }
}

async function ensureStoreFile(storeName) {
  const filePath = resolveStorePath(storeName);
  try {
    await fs.access(filePath);
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      await atomicWriteJson(filePath, STORE_DEFAULTS[storeName]());
      return filePath;
    }
    throw err;
  }
  return filePath;
}

/**
 * Ensures Cloudflare D1 SQLite tables (when configured) or local backend/data/ JSON files exist.
 */
async function ensureDataStore() {
  if (d1.isD1Configured()) {
    await d1.ensureD1Schema();
    return;
  }

  await fs.mkdir(getDataDir(), { recursive: true });
  const storeNames = Object.keys(STORE_DEFAULTS);
  for (const name of storeNames) {
    await enqueue(name, () => ensureStoreFile(name));
  }
}

/**
 * Reads and parses a named store from Cloudflare D1 SQLite (if configured) or local JSON.
 * @param {'users'|'documents'|'reminders'|'notifications'|'user'} storeName
 */
async function readStore(storeName) {
  if (!Object.prototype.hasOwnProperty.call(STORE_DEFAULTS, storeName)) {
    throw new Error(`Unknown metadata store: "${storeName}"`);
  }

  if (d1.isD1Configured()) {
    return d1.readD1Store(storeName, STORE_DEFAULTS[storeName]);
  }

  const filePath = await ensureStoreFile(storeName);
  const raw = await fs.readFile(filePath, 'utf8');
  if (!raw.trim()) {
    const fallback = STORE_DEFAULTS[storeName]();
    await atomicWriteJson(filePath, fallback);
    return fallback;
  }
  return JSON.parse(raw);
}

/**
 * Atomically overwrites a named store in Cloudflare D1 SQLite (if configured) or local JSON.
 * @param {'users'|'documents'|'reminders'|'notifications'|'user'} storeName
 * @param {*} data
 */
async function writeStore(storeName, data) {
  if (!Object.prototype.hasOwnProperty.call(STORE_DEFAULTS, storeName)) {
    throw new Error(`Unknown metadata store: "${storeName}"`);
  }

  return enqueue(storeName, async () => {
    if (d1.isD1Configured()) {
      return d1.writeD1Store(storeName, data);
    }

    const filePath = resolveStorePath(storeName);
    await atomicWriteJson(filePath, data);
    return data;
  });
}

/**
 * Serialized atomic read-modify-write helper across Cloudflare D1 SQLite or local JSON.
 * @param {'users'|'documents'|'reminders'|'notifications'|'user'} storeName
 * @param {(current: any) => any | Promise<any>} updaterFn
 */
async function updateStore(storeName, updaterFn) {
  if (!Object.prototype.hasOwnProperty.call(STORE_DEFAULTS, storeName)) {
    throw new Error(`Unknown metadata store: "${storeName}"`);
  }

  return enqueue(storeName, async () => {
    if (d1.isD1Configured()) {
      const current = await d1.readD1Store(storeName, STORE_DEFAULTS[storeName]);
      const updated = await updaterFn(current);
      await d1.writeD1Store(storeName, updated);
      return updated;
    }

    const filePath = await ensureStoreFile(storeName);
    const raw = await fs.readFile(filePath, 'utf8');
    const current = raw.trim() ? JSON.parse(raw) : STORE_DEFAULTS[storeName]();
    const updated = await updaterFn(current);
    await atomicWriteJson(filePath, updated);
    return updated;
  });
}

module.exports = {
  getDataDir,
  ensureDataStore,
  readStore,
  writeStore,
  updateStore,
};
