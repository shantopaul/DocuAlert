'use strict';

const multer = require('multer');
const { UPLOAD_LIMITS } = require('../config/constants');
const { AppError } = require('./errorHandler');

/**
 * Strictly use in-memory storage so raw unencrypted document files
 * NEVER touch the server's local filesystem.
 */
const storage = multer.memoryStorage();

function fileFilter(_req, file, cb) {
  if (!UPLOAD_LIMITS.ALLOWED_MIME_TYPES.includes(file.mimetype)) {
    return cb(
      new AppError(
        400,
        'INVALID_FILE_TYPE',
        `Only JPG, PNG, WebP, and PDF files up to ${UPLOAD_LIMITS.MAX_FILE_SIZE_LABEL} are allowed.`
      )
    );
  }
  return cb(null, true);
}

const multerInstance = multer({
  storage,
  limits: {
    fileSize: UPLOAD_LIMITS.MAX_FILE_SIZE_BYTES,
    files: 1,
  },
  fileFilter,
});

/**
 * Verifies magic-byte file signatures to prevent spoofed MIME headers.
 * @param {Buffer} buffer
 * @param {string} mimeType
 * @returns {boolean}
 */
function hasValidFileSignature(buffer, mimeType) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) {
    return false;
  }

  switch (mimeType) {
    case 'image/jpeg':
      // FF D8 FF
      return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;

    case 'image/png':
      // 89 50 4E 47 0D 0A 1A 0A
      return (
        buffer.length >= 8 &&
        buffer[0] === 0x89 &&
        buffer[1] === 0x50 &&
        buffer[2] === 0x4e &&
        buffer[3] === 0x47 &&
        buffer[4] === 0x0d &&
        buffer[5] === 0x0a &&
        buffer[6] === 0x1a &&
        buffer[7] === 0x0a
      );

    case 'image/webp':
      // "RIFF" .... "WEBP"
      return (
        buffer.length >= 12 &&
        buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buffer.subarray(8, 12).toString('ascii') === 'WEBP'
      );

    case 'application/pdf':
      // "%PDF-"
      return (
        buffer.length >= 5 &&
        buffer.subarray(0, 5).toString('ascii') === '%PDF-'
      );

    default:
      return false;
  }
}

/**
 * Sanitizes original filename for safe metadata storage.
 * @param {string} originalName
 * @returns {string}
 */
function sanitizeOriginalFileName(originalName) {
  const base = String(originalName || 'document')
    .replace(/[\\/]/g, '_')
    .replace(/[^\w.\-\s()]/g, '')
    .trim();
  return base.slice(0, 120) || 'document';
}

/**
 * Express middleware factory for single-document multipart uploads (`field = "file"`).
 * @param {{ required?: boolean }} [options]
 */
function uploadDocumentFile(options = {}) {
  const { required = false } = options;
  const singleParser = multerInstance.single('file');

  return function documentUploadMiddleware(req, res, next) {
    singleParser(req, res, (err) => {
      if (err) {
        return next(err);
      }

      if (!req.file) {
        if (required) {
          return next(
            new AppError(
              400,
              'FILE_REQUIRED',
              'Please attach a document image or PDF file to upload.'
            )
          );
        }
        return next();
      }

      if (!req.file.buffer || req.file.buffer.length === 0) {
        return next(
          new AppError(400, 'EMPTY_FILE', 'Uploaded document file is empty.')
        );
      }

      if (!hasValidFileSignature(req.file.buffer, req.file.mimetype)) {
        return next(
          new AppError(
            400,
            'INVALID_FILE_SIGNATURE',
            'File content does not match its declared JPG, PNG, WebP, or PDF format.'
          )
        );
      }

      req.file.safeOriginalName = sanitizeOriginalFileName(
        req.file.originalname
      );
      return next();
    });
  };
}

module.exports = {
  uploadDocumentFile,
  hasValidFileSignature,
  sanitizeOriginalFileName,
};
