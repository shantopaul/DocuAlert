'use strict';

const { UPLOAD_LIMITS } = require('../config/constants');

/**
 * Structured operational error for predictable JSON API responses.
 */
class AppError extends Error {
  /**
   * @param {number} statusCode HTTP status code
   * @param {string} code Machine-readable error code (e.g. INVALID_INPUT)
   * @param {string} message Safe user-facing error message
   */
  constructor(statusCode, code, message) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.isOperational = true;
    Error.captureStackTrace(this, this.constructor);
  }
}

/**
 * Wraps async Express route handlers and forwards rejections to errorHandler.
 * @param {Function} fn
 */
function asyncHandler(fn) {
  return function wrappedHandler(req, res, next) {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

/**
 * Handles unmatched /api/* endpoints with a consistent 404 JSON payload.
 */
function notFoundHandler(req, res, next) {
  next(
    new AppError(
      404,
      'ROUTE_NOT_FOUND',
      `Endpoint ${req.method} ${req.originalUrl} does not exist.`
    )
  );
}

/**
 * Centralized Express error middleware.
 * Never exposes stack traces or secret environment values in API responses.
 */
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
    if (err.code === 'LIMIT_FILE_SIZE') {
      code = 'FILE_TOO_LARGE';
      message = `File exceeds the maximum allowed size of ${UPLOAD_LIMITS.MAX_FILE_SIZE_LABEL}.`;
    } else {
      code = 'UPLOAD_ERROR';
      message = err.message || 'File upload failed.';
    }
  } else if (err && err.type === 'entity.parse.failed') {
    statusCode = 400;
    code = 'INVALID_JSON';
    message = 'Request body contains invalid JSON.';
  }

  // Log full diagnostic error server-side without leaking secrets to client
  if (statusCode >= 500) {
    console.error(`[DocuAlert Error] ${req.method} ${req.originalUrl}:`, err);
  }

  return res.status(statusCode).json({
    success: false,
    error: {
      code,
      message,
    },
  });
}

module.exports = {
  AppError,
  asyncHandler,
  notFoundHandler,
  errorHandler,
};
