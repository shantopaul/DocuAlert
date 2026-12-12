/**
 * Unified Storage Helper (Cloudflare D1 SQLite OR Local JSON Files)
 * All backend routes call readStore() and updateStore() without caring where data lives.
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
    notifications: { inApp: true, desktop: true, email: true, sms: true },
    updatedAt: null,
  }),
};

const writeQueues = new Map();

function getDataDir() {
  return process.env.DOCUALERT_DATA_DIR ? path.resolve(process.env.DOCUALERT_DATA_DIR) : DEFAULT_DATA_DIR;
}

function enqueue(storeName, task) {
  const prev = writeQueues.get(storeName) || Promise.resolve();
  const next = prev.then(task, task);
  writeQueues.set(storeName, next.catch(() => {}));
  return next;
}

async function atomicWriteJson(filePath, data) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  try {
    await fs.writeFile(tempPath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
    await fs.rename(tempPath, filePath);
  } catch (err) {
    await fs.unlink(tempPath).catch(() => {});
    throw err;
  }
}

async function ensureStoreFile(storeName) {
  const filePath = path.join(getDataDir(), `${storeName}.json`);
  try {
    await fs.access(filePath);
  } catch (err) {
    if (err && err.code === 'ENOENT') await atomicWriteJson(filePath, STORE_DEFAULTS[storeName]());
    else throw err;
  }
  return filePath;
}

async function ensureDataStore() {
  if (d1.isD1Configured()) return d1.ensureD1Schema();
  await fs.mkdir(getDataDir(), { recursive: true });
  for (const name of Object.keys(STORE_DEFAULTS)) {
    await enqueue(name, () => ensureStoreFile(name));
  }
}

async function readStore(storeName) {
  if (!STORE_DEFAULTS[storeName]) throw new Error(`Unknown metadata store: "${storeName}"`);
  if (d1.isD1Configured()) return d1.readD1Store(storeName, STORE_DEFAULTS[storeName]);

  const filePath = await ensureStoreFile(storeName);
  const raw = await fs.readFile(filePath, 'utf8');
  if (raw.trim()) return JSON.parse(raw);
  const fallback = STORE_DEFAULTS[storeName]();
  await atomicWriteJson(filePath, fallback);
  return fallback;
}

async function updateStore(storeName, updaterFn) {
  if (!STORE_DEFAULTS[storeName]) throw new Error(`Unknown metadata store: "${storeName}"`);
  return enqueue(storeName, async () => {
    if (d1.isD1Configured()) {
      const updated = await updaterFn(await d1.readD1Store(storeName, STORE_DEFAULTS[storeName]));
      return d1.writeD1Store(storeName, updated);
    }
    const filePath = await ensureStoreFile(storeName);
    const raw = await fs.readFile(filePath, 'utf8');
    const updated = await updaterFn(raw.trim() ? JSON.parse(raw) : STORE_DEFAULTS[storeName]());
    await atomicWriteJson(filePath, updated);
    return updated;
  });
}

module.exports = { getDataDir, ensureDataStore, readStore, updateStore };
