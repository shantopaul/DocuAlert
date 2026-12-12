/**
 * Error Handling Middleware
 * Provides AppError for predictable HTTP error responses and a single Express error formatter.
 */
'use strict';

const { UPLOAD_LIMITS } = require('../config/constants');

class AppError extends Error {
  constructor(statusCode, code, message) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

// Wraps async route functions so rejected promises go straight to errorHandler.
function asyncHandler(fn) {
  return function wrappedHandler(req, res, next) {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

// Returns 404 JSON when an unknown /api/* path is requested.
function notFoundHandler(req, res, next) {
  next(
    new AppError(
      404,
      'ROUTE_NOT_FOUND',
      `Endpoint ${req.method} ${req.originalUrl} does not exist.`
    )
  );
}

// Formats all operational and unexpected errors into a consistent JSON response.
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

  if (statusCode >= 500) {
    console.error(`[DocuAlert Error] ${req.method} ${req.originalUrl}:`, err);
  }

  return res.status(statusCode).json({
    success: false,
    error: { code, message },
  });
}

module.exports = {
  AppError,
  asyncHandler,
  notFoundHandler,
  errorHandler,
};
