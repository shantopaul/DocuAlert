/**
 * Error Handling Middleware
 * AppError creates structured HTTP errors; errorHandler returns clean JSON responses.
 */
'use strict';

const { UPLOAD_LIMITS } = require('../config/constants');

class AppError extends Error {
  constructor(statusCode, code, message) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

function notFoundHandler(req, _res, next) {
  next(new AppError(404, 'ROUTE_NOT_FOUND', `Endpoint ${req.method} ${req.originalUrl} does not exist.`));
}

function errorHandler(err, req, res, _next) {
  let statusCode = 500;
  let code = 'INTERNAL_SERVER_ERROR';
  let message = 'An unexpected server error occurred. Please try again.';

  if (err instanceof AppError) {
    statusCode = err.statusCode;
    code = err.code;
    message = err.message;
  } else if (err && err.name === 'MulterError') {
    statusCode = 400;
    code = err.code === 'LIMIT_FILE_SIZE' ? 'FILE_TOO_LARGE' : 'UPLOAD_ERROR';
    message =
      err.code === 'LIMIT_FILE_SIZE'
        ? `File exceeds the maximum allowed size of ${UPLOAD_LIMITS.MAX_FILE_SIZE_LABEL}.`
        : err.message || 'File upload failed.';
  } else if (err && err.type === 'entity.parse.failed') {
    statusCode = 400;
    code = 'INVALID_JSON';
    message = 'Request body contains invalid JSON.';
  }

  if (statusCode >= 500) console.error(`[DocuAlert Error] ${req.method} ${req.originalUrl}:`, err);
  res.status(statusCode).json({ success: false, error: { code, message } });
}

module.exports = { AppError, asyncHandler, notFoundHandler, errorHandler };
