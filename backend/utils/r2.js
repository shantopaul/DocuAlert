/**
 * Cloudflare R2 Helper
 * Stores, downloads, and deletes AES-256 encrypted file bytes in a private S3-compatible R2 bucket.
 */
'use strict';

const {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} = require('@aws-sdk/client-s3');
const { AppError } = require('../middleware/errorHandler');

const PLACEHOLDER_VALUES = new Set([
  'your_cloudflare_account_id',
  'your_r2_access_key_id',
  'your_r2_secret_access_key',
]);

let cachedClient = null;
let cachedSignature = '';

// Reads R2 credentials from .env and verifies none are missing or placeholder strings.
function getR2Config() {
  const accountId = (process.env.R2_ACCOUNT_ID || '').trim();
  const accessKeyId = (process.env.R2_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = (process.env.R2_SECRET_ACCESS_KEY || '').trim();
  const bucketName = (process.env.R2_BUCKET_NAME || '').trim();

  const invalid =
    !accountId ||
    !accessKeyId ||
    !secretAccessKey ||
    !bucketName ||
    PLACEHOLDER_VALUES.has(accountId) ||
    PLACEHOLDER_VALUES.has(accessKeyId) ||
    PLACEHOLDER_VALUES.has(secretAccessKey);

  if (invalid) {
    throw new AppError(
      503,
      'STORAGE_NOT_CONFIGURED',
      'Cloudflare R2 storage is not configured. Set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, and R2_BUCKET_NAME in .env.'
    );
  }

  return {
    accountId,
    accessKeyId,
    secretAccessKey,
    bucketName,
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
  };
}

// Returns true when all Cloudflare R2 environment variables are filled in.
function isR2Configured() {
  try {
    getR2Config();
    return true;
  } catch (_) {
    return false;
  }
}

// Builds (and caches) an S3 client pointed at Cloudflare R2.
function createR2Client(explicitConfig) {
  const config = explicitConfig || getR2Config();
  const signature = `${config.endpoint}|${config.accessKeyId}|${config.bucketName}`;

  if (!explicitConfig && cachedClient && cachedSignature === signature) {
    return cachedClient;
  }

  const client = new S3Client({
    region: 'auto',
    endpoint: config.endpoint,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
  });

  if (!explicitConfig) {
    cachedClient = client;
    cachedSignature = signature;
  }
  return client;
}

// Shared helper to get both the S3 client and bucket name in one place.
function resolveR2Target(options = {}) {
  const config = options.client ? null : getR2Config();
  return {
    client: options.client || createR2Client(config),
    bucket: options.bucketName || config.bucketName,
  };
}

// Creates a private R2 object key like: vault/<documentId>/<timestamp>.enc
function buildVaultObjectKey(documentId, timestamp = Date.now()) {
  const safeId = String(documentId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safeId) {
    throw new AppError(400, 'INVALID_DOCUMENT_ID', 'Cannot build R2 object key without a valid document ID.');
  }
  return `vault/${safeId}/${timestamp}.enc`;
}

// Converts an S3 GetObject response stream into a Node Buffer.
async function streamBodyToBuffer(body) {
  if (!body) {
    throw new AppError(502, 'STORAGE_EMPTY_BODY', 'Cloudflare R2 returned an empty object body.');
  }
  if (Buffer.isBuffer(body)) return body;
  if (typeof body.transformToByteArray === 'function') {
    return Buffer.from(await body.transformToByteArray());
  }

  const chunks = [];
  for await (const chunk of body) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

// What: Uploads an encrypted Buffer to Cloudflare R2. In: key, encryptedBuffer. Out: { key, bucket, size }.
async function uploadEncryptedFile(key, encryptedBuffer, options = {}) {
  if (!key || typeof key !== 'string') {
    throw new AppError(400, 'INVALID_STORAGE_KEY', 'R2 object key is required.');
  }
  if (!Buffer.isBuffer(encryptedBuffer) || encryptedBuffer.length === 0) {
    throw new AppError(400, 'INVALID_UPLOAD_BUFFER', 'Encrypted file buffer is required for R2 upload.');
  }

  const { client, bucket } = resolveR2Target(options);

  try {
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: encryptedBuffer,
        ContentType: 'application/octet-stream',
        Metadata: { encryption: 'aes-256-gcm' },
      })
    );
    return { key, bucket, size: encryptedBuffer.length };
  } catch (err) {
    if (err instanceof AppError) throw err;
    console.error('[DocuAlert R2 Upload Error]:', err.name || err.message);
    throw new AppError(502, 'STORAGE_UPLOAD_FAILED', 'Failed to store encrypted document in Cloudflare R2.');
  }
}

// What: Downloads an encrypted Buffer from Cloudflare R2 by key.
async function downloadEncryptedFile(key, options = {}) {
  if (!key || typeof key !== 'string') {
    throw new AppError(400, 'INVALID_STORAGE_KEY', 'R2 object key is required.');
  }

  const { client, bucket } = resolveR2Target(options);

  try {
    const response = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    return await streamBodyToBuffer(response.Body);
  } catch (err) {
    if (err instanceof AppError) throw err;
    const status = err && err.$metadata ? err.$metadata.httpStatusCode : null;
    if (err && (err.name === 'NoSuchKey' || status === 404)) {
      throw new AppError(404, 'STORAGE_OBJECT_NOT_FOUND', 'Encrypted document file was not found in Cloudflare R2.');
    }
    console.error('[DocuAlert R2 Download Error]:', err.name || err.message);
    throw new AppError(502, 'STORAGE_DOWNLOAD_FAILED', 'Failed to retrieve encrypted document from Cloudflare R2.');
  }
}

// What: Permanently deletes an encrypted blob from Cloudflare R2 by key.
async function deleteEncryptedFile(key, options = {}) {
  if (!key || typeof key !== 'string') {
    throw new AppError(400, 'INVALID_STORAGE_KEY', 'R2 object key is required.');
  }

  const { client, bucket } = resolveR2Target(options);

  try {
    await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    return { deleted: true, key };
  } catch (err) {
    if (err instanceof AppError) throw err;
    console.error('[DocuAlert R2 Delete Error]:', err.name || err.message);
    throw new AppError(502, 'STORAGE_DELETE_FAILED', 'Failed to delete encrypted document from Cloudflare R2.');
  }
}

module.exports = {
  getR2Config,
  isR2Configured,
  createR2Client,
  buildVaultObjectKey,
  uploadEncryptedFile,
  downloadEncryptedFile,
  deleteEncryptedFile,
};
