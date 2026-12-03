'use strict';

const {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  HeadBucketCommand,
} = require('@aws-sdk/client-s3');
const { AppError } = require('../middleware/errorHandler');

const PLACEHOLDER_VALUES = new Set([
  'your_cloudflare_account_id',
  'your_r2_access_key_id',
  'your_r2_secret_access_key',
]);

let cachedClient = null;
let cachedSignature = '';

/**
 * Reads and validates Cloudflare R2 credentials from environment variables.
 * @returns {{ accountId: string, accessKeyId: string, secretAccessKey: string, bucketName: string, endpoint: string }}
 */
function getR2Config() {
  const accountId = (process.env.R2_ACCOUNT_ID || '').trim();
  const accessKeyId = (process.env.R2_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = (process.env.R2_SECRET_ACCESS_KEY || '').trim();
  const bucketName = (process.env.R2_BUCKET_NAME || '').trim();

  const missingOrPlaceholder =
    !accountId ||
    !accessKeyId ||
    !secretAccessKey ||
    !bucketName ||
    PLACEHOLDER_VALUES.has(accountId) ||
    PLACEHOLDER_VALUES.has(accessKeyId) ||
    PLACEHOLDER_VALUES.has(secretAccessKey);

  if (missingOrPlaceholder) {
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

/**
 * Checks whether all required Cloudflare R2 environment variables are populated.
 * @returns {boolean}
 */
function isR2Configured() {
  try {
    getR2Config();
    return true;
  } catch (_) {
    return false;
  }
}

/**
 * Creates or returns a cached S3-compatible client targeting Cloudflare R2.
 * @param {ReturnType<typeof getR2Config>} [explicitConfig]
 * @returns {S3Client}
 */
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

/**
 * Generates a private, opaque R2 object key for an encrypted document blob.
 * Example: vault/550e8400-e29b-41d4-a716-446655440000/1764800000000.enc
 *
 * @param {string} documentId
 * @param {number} [timestamp]
 * @returns {string}
 */
function buildVaultObjectKey(documentId, timestamp = Date.now()) {
  const safeId = String(documentId || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '');

  if (!safeId) {
    throw new AppError(
      400,
      'INVALID_DOCUMENT_ID',
      'Cannot build R2 object key without a valid document ID.'
    );
  }

  return `vault/${safeId}/${timestamp}.enc`;
}

/**
 * Converts an S3 GetObject Body into a Node Buffer safely.
 * @param {*} body
 * @returns {Promise<Buffer>}
 */
async function streamBodyToBuffer(body) {
  if (!body) {
    throw new AppError(
      502,
      'STORAGE_EMPTY_BODY',
      'Cloudflare R2 returned an empty object body.'
    );
  }

  if (Buffer.isBuffer(body)) {
    return body;
  }

  if (typeof body.transformToByteArray === 'function') {
    const bytes = await body.transformToByteArray();
    return Buffer.from(bytes);
  }

  const chunks = [];
  for await (const chunk of body) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

/**
 * Uploads an AES-256 encrypted Buffer to the private Cloudflare R2 bucket.
 *
 * @param {string} key
 * @param {Buffer} encryptedBuffer
 * @param {{ client?: S3Client, bucketName?: string }} [options]
 * @returns {Promise<{ key: string, bucket: string, size: number }>}
 */
async function uploadEncryptedFile(key, encryptedBuffer, options = {}) {
  if (!key || typeof key !== 'string') {
    throw new AppError(400, 'INVALID_STORAGE_KEY', 'R2 object key is required.');
  }
  if (!Buffer.isBuffer(encryptedBuffer) || encryptedBuffer.length === 0) {
    throw new AppError(
      400,
      'INVALID_UPLOAD_BUFFER',
      'Encrypted file buffer is required for R2 upload.'
    );
  }

  const config = options.client ? null : getR2Config();
  const client = options.client || createR2Client(config);
  const bucket = options.bucketName || config.bucketName;

  try {
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: encryptedBuffer,
        ContentType: 'application/octet-stream',
        Metadata: {
          encryption: 'aes-256-gcm',
        },
      })
    );

    return {
      key,
      bucket,
      size: encryptedBuffer.length,
    };
  } catch (err) {
    if (err instanceof AppError) throw err;
    console.error('[DocuAlert R2 Upload Error]:', err.name || err.message);
    throw new AppError(
      502,
      'STORAGE_UPLOAD_FAILED',
      'Failed to store encrypted document in Cloudflare R2.'
    );
  }
}

/**
 * Downloads an AES-256 encrypted blob from the private Cloudflare R2 bucket.
 *
 * @param {string} key
 * @param {{ client?: S3Client, bucketName?: string }} [options]
 * @returns {Promise<Buffer>}
 */
async function downloadEncryptedFile(key, options = {}) {
  if (!key || typeof key !== 'string') {
    throw new AppError(400, 'INVALID_STORAGE_KEY', 'R2 object key is required.');
  }

  const config = options.client ? null : getR2Config();
  const client = options.client || createR2Client(config);
  const bucket = options.bucketName || config.bucketName;

  try {
    const response = await client.send(
      new GetObjectCommand({
        Bucket: bucket,
        Key: key,
      })
    );
    return await streamBodyToBuffer(response.Body);
  } catch (err) {
    if (err instanceof AppError) throw err;

    const status = err && err.$metadata ? err.$metadata.httpStatusCode : null;
    if (err && (err.name === 'NoSuchKey' || status === 404)) {
      throw new AppError(
        404,
        'STORAGE_OBJECT_NOT_FOUND',
        'Encrypted document file was not found in Cloudflare R2.'
      );
    }

    console.error('[DocuAlert R2 Download Error]:', err.name || err.message);
    throw new AppError(
      502,
      'STORAGE_DOWNLOAD_FAILED',
      'Failed to retrieve encrypted document from Cloudflare R2.'
    );
  }
}

/**
 * Permanently deletes an encrypted blob from the private Cloudflare R2 bucket.
 *
 * @param {string} key
 * @param {{ client?: S3Client, bucketName?: string }} [options]
 * @returns {Promise<{ deleted: true, key: string }>}
 */
async function deleteEncryptedFile(key, options = {}) {
  if (!key || typeof key !== 'string') {
    throw new AppError(400, 'INVALID_STORAGE_KEY', 'R2 object key is required.');
  }

  const config = options.client ? null : getR2Config();
  const client = options.client || createR2Client(config);
  const bucket = options.bucketName || config.bucketName;

  try {
    await client.send(
      new DeleteObjectCommand({
        Bucket: bucket,
        Key: key,
      })
    );

    return { deleted: true, key };
  } catch (err) {
    if (err instanceof AppError) throw err;
    console.error('[DocuAlert R2 Delete Error]:', err.name || err.message);
    throw new AppError(
      502,
      'STORAGE_DELETE_FAILED',
      'Failed to delete encrypted document from Cloudflare R2.'
    );
  }
}

/**
 * Lightweight bucket connectivity check (used for diagnostics/health tests).
 * @param {{ client?: S3Client, bucketName?: string }} [options]
 * @returns {Promise<{ connected: boolean, reason?: string }>}
 */
async function checkR2Connection(options = {}) {
  try {
    const config = options.client ? null : getR2Config();
    const client = options.client || createR2Client(config);
    const bucket = options.bucketName || config.bucketName;

    await client.send(new HeadBucketCommand({ Bucket: bucket }));
    return { connected: true };
  } catch (err) {
    return {
      connected: false,
      reason: err && err.code ? err.code : err.name || 'R2_UNREACHABLE',
    };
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
  checkR2Connection,
};
