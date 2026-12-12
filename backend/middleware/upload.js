/**
 * In-Memory File Upload Middleware (Multer)
 * Accepts one uploaded file up to 20 MB in RAM (never writes unencrypted files to disk)
 * and checks file magic bytes (JPG, PNG, WebP, PDF) so fake extensions are rejected.
 */
'use strict';

const multer = require('multer');
const { UPLOAD_LIMITS } = require('../config/constants');
const { AppError } = require('./errorHandler');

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
  limits: { fileSize: UPLOAD_LIMITS.MAX_FILE_SIZE_BYTES, files: 1 },
  fileFilter,
});

// Checks starting magic bytes of the Buffer so renamed files cannot spoof MIME types.
function hasValidFileSignature(buffer, mimeType) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) return false;

  if (mimeType === 'image/jpeg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mimeType === 'image/png') {
    return (
      buffer.length >= 8 &&
      buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47 &&
      buffer[4] === 0x0d && buffer[5] === 0x0a && buffer[6] === 0x1a && buffer[7] === 0x0a
    );
  }
  if (mimeType === 'image/webp') {
    return (
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  if (mimeType === 'application/pdf') {
    return buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-';
  }
  return false;
}

function sanitizeOriginalFileName(originalName) {
  const cleaned = String(originalName || 'document')
    .replace(/[\\/]/g, '_')
    .replace(/[^\w.\-\s()]/g, '')
    .trim();
  return cleaned.slice(0, 120) || 'document';
}

// Middleware factory for field "file". Set { required: true } on new document creation.
function uploadDocumentFile(options = {}) {
  const { required = false } = options;
  const singleParser = multerInstance.single('file');

  return function documentUploadMiddleware(req, res, next) {
    singleParser(req, res, (err) => {
      if (err) return next(err);

      if (!req.file) {
        if (required) {
          return next(new AppError(400, 'FILE_REQUIRED', 'Please attach a document image or PDF file to upload.'));
        }
        return next();
      }

      if (!req.file.buffer || req.file.buffer.length === 0) {
        return next(new AppError(400, 'EMPTY_FILE', 'Uploaded document file is empty.'));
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

      req.file.safeOriginalName = sanitizeOriginalFileName(req.file.originalname);
      return next();
    });
  };
}

module.exports = {
  uploadDocumentFile,
  hasValidFileSignature,
  sanitizeOriginalFileName,
};
