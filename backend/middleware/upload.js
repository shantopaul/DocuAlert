/**
 * In-Memory File Upload Middleware (Multer)
 * Reads up to 20 MB in RAM and checks file magic bytes (JPG, PNG, WebP, PDF).
 */
'use strict';

const multer = require('multer');
const { UPLOAD_LIMITS } = require('../config/constants');
const { AppError } = require('./errorHandler');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: UPLOAD_LIMITS.MAX_FILE_SIZE_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (UPLOAD_LIMITS.ALLOWED_MIME_TYPES.includes(file.mimetype)) return cb(null, true);
    cb(new AppError(400, 'INVALID_FILE_TYPE', `Only JPG, PNG, WebP, and PDF files up to ${UPLOAD_LIMITS.MAX_FILE_SIZE_LABEL} are allowed.`));
  },
});

function hasValidFileSignature(buf, mimeType) {
  if (!Buffer.isBuffer(buf) || buf.length < 4) return false;
  if (mimeType === 'image/jpeg') return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  if (mimeType === 'image/png') {
    return buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  }
  if (mimeType === 'image/webp') {
    return buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP';
  }
  if (mimeType === 'application/pdf') return buf.length >= 5 && buf.subarray(0, 5).toString('ascii') === '%PDF-';
  return false;
}

function sanitizeOriginalFileName(name) {
  return String(name || 'document').replace(/[\\/]/g, '_').replace(/[^\w.\-\s()]/g, '').trim().slice(0, 120) || 'document';
}

function uploadDocumentFile(options = {}) {
  const parser = upload.single('file');
  return (req, res, next) => {
    parser(req, res, (err) => {
      if (err) return next(err);
      if (!req.file) {
        return options.required
          ? next(new AppError(400, 'FILE_REQUIRED', 'Please attach a document image or PDF file to upload.'))
          : next();
      }
      if (!req.file.buffer || req.file.buffer.length === 0) {
        return next(new AppError(400, 'EMPTY_FILE', 'Uploaded document file is empty.'));
      }
      if (!hasValidFileSignature(req.file.buffer, req.file.mimetype)) {
        return next(new AppError(400, 'INVALID_FILE_SIGNATURE', 'File content does not match its declared JPG, PNG, WebP, or PDF format.'));
      }
      req.file.safeOriginalName = sanitizeOriginalFileName(req.file.originalname);
      return next();
    });
  };
}

module.exports = { uploadDocumentFile, hasValidFileSignature, sanitizeOriginalFileName };
