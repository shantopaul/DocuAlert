/**
 * Cloudflare R2 Helper
 * Uploads, downloads, and deletes encrypted file bytes in a private S3-compatible R2 bucket.
 */
'use strict';

const { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3');
const { AppError } = require('../middleware/errorHandler');

const PLACEHOLDERS = new Set(['your_cloudflare_account_id', 'your_r2_access_key_id', 'your_r2_secret_access_key']);
let cachedClient = null;
let cachedSig = '';

function getR2Config() {
  const accountId = (process.env.R2_ACCOUNT_ID || '').trim();
  const accessKeyId = (process.env.R2_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = (process.env.R2_SECRET_ACCESS_KEY || '').trim();
  const bucketName = (process.env.R2_BUCKET_NAME || '').trim();

  if (!accountId || !accessKeyId || !secretAccessKey || !bucketName ||
      PLACEHOLDERS.has(accountId) || PLACEHOLDERS.has(accessKeyId) || PLACEHOLDERS.has(secretAccessKey)) {
    throw new AppError(503, 'STORAGE_NOT_CONFIGURED', 'Cloudflare R2 storage is not configured in .env.');
  }

  return {
    accountId,
    accessKeyId,
    secretAccessKey,
    bucketName,
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
  };
}

function isR2Configured() {
  try {
    getR2Config();
    return true;
  } catch (_) {
    return false;
  }
}

function resolveR2Target(options = {}) {
  if (options.client && options.bucketName) return { client: options.client, bucket: options.bucketName };
  const cfg = getR2Config();
  const sig = `${cfg.endpoint}|${cfg.accessKeyId}|${cfg.bucketName}`;
  if (!cachedClient || cachedSig !== sig) {
    cachedClient = new S3Client({
      region: 'auto',
      endpoint: cfg.endpoint,
      credentials: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey },
    });
    cachedSig = sig;
  }
  return { client: options.client || cachedClient, bucket: options.bucketName || cfg.bucketName };
}

function buildVaultObjectKey(documentId, timestamp = Date.now()) {
  const safeId = String(documentId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safeId) throw new AppError(400, 'INVALID_DOCUMENT_ID', 'Invalid document ID for R2 object key.');
  return `vault/${safeId}/${timestamp}.enc`;
}

async function streamBodyToBuffer(body) {
  if (!body) throw new AppError(502, 'STORAGE_EMPTY_BODY', 'Cloudflare R2 returned an empty object body.');
  if (Buffer.isBuffer(body)) return body;
  if (typeof body.transformToByteArray === 'function') return Buffer.from(await body.transformToByteArray());
  const chunks = [];
  for await (const chunk of body) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  return Buffer.concat(chunks);
}

async function uploadEncryptedFile(key, encryptedBuffer, options = {}) {
  if (!key || !Buffer.isBuffer(encryptedBuffer) || encryptedBuffer.length === 0) {
    throw new AppError(400, 'INVALID_UPLOAD_BUFFER', 'Valid key and encrypted buffer are required.');
  }
  const { client, bucket } = resolveR2Target(options);
  try {
    await client.send(new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: encryptedBuffer,
      ContentType: 'application/octet-stream',
      Metadata: { encryption: 'aes-256-gcm' },
    }));
    return { key, bucket, size: encryptedBuffer.length };
  } catch (err) {
    if (err instanceof AppError) throw err;
    console.error('[DocuAlert R2 Upload Error]:', err.name || err.message);
    throw new AppError(502, 'STORAGE_UPLOAD_FAILED', 'Failed to store encrypted document in Cloudflare R2.');
  }
}

async function downloadEncryptedFile(key, options = {}) {
  if (!key) throw new AppError(400, 'INVALID_STORAGE_KEY', 'R2 object key is required.');
  const { client, bucket } = resolveR2Target(options);
  try {
    const res = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    return await streamBodyToBuffer(res.Body);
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

async function deleteEncryptedFile(key, options = {}) {
  if (!key) throw new AppError(400, 'INVALID_STORAGE_KEY', 'R2 object key is required.');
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
  buildVaultObjectKey,
  uploadEncryptedFile,
  downloadEncryptedFile,
  deleteEncryptedFile,
};
