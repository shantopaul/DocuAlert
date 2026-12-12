/**
 * Storage Router (Cloudflare D1 SQLite OR Local JSON Files)
 * All backend services read and update data through readStore() and updateStore()
 * without worrying whether D1 or local JSON is active.
 */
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
    notifications: { inApp: true, desktop: true, email: true, sms: true },
    updatedAt: null,
  }),
};

// One promise queue per store so simultaneous requests never overwrite each other.
const writeQueues = new Map();

function getDataDir() {
  return process.env.DOCUALERT_DATA_DIR ? path.resolve(process.env.DOCUALERT_DATA_DIR) : DEFAULT_DATA_DIR;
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
  writeQueues.set(storeName, next.catch(() => {}));
  return next;
}

// Writes JSON cleanly to a temporary file first and swaps it in so partial crashes cannot corrupt JSON.
async function atomicWriteJson(filePath, data) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const serialized = `${JSON.stringify(data, null, 2)}\n`;
  const tempPath = `${filePath}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;

  try {
    await fs.writeFile(tempPath, serialized, 'utf8');
    await fs.rename(tempPath, filePath);
  } catch (err) {
    try {
      await fs.unlink(tempPath);
    } catch (_) {
      // Ignore cleanup error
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

// Initializes D1 tables or local JSON files on startup.
async function ensureDataStore() {
  if (d1.isD1Configured()) {
    await d1.ensureD1Schema();
    return;
  }
  await fs.mkdir(getDataDir(), { recursive: true });
  for (const name of Object.keys(STORE_DEFAULTS)) {
    await enqueue(name, () => ensureStoreFile(name));
  }
}

// What: Reads an entire collection from Cloudflare D1 or local JSON.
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

// What: Safely runs updaterFn(currentData) and saves the updated collection atomically.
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
  updateStore,
};
