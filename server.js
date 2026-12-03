'use strict';

require('dotenv').config();

const path = require('path');
const express = require('express');
const cors = require('cors');
const pkg = require('./package.json');
const { ensureDataStore } = require('./backend/utils/storage');
const {
  asyncHandler,
  notFoundHandler,
  errorHandler,
} = require('./backend/middleware/errorHandler');

const app = express();

// Trust proxy headers when deployed behind Render / reverse proxy
app.set('trust proxy', 1);

// Core request parsers
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

// Optional CORS when Frontend & Backend run on separate origins
if (process.env.CORS_ORIGIN) {
  const allowedOrigins = process.env.CORS_ORIGIN.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  app.use(
    cors({
      origin: allowedOrigins,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Vault-Pin'],
    })
  );
}

// Serve static frontend files from public/
const publicDir = path.join(__dirname, 'public');
app.use(express.static(publicDir));

/**
 * Evaluates service configuration flags safely without exposing any secret values.
 */
function getServiceHealthFlags() {
  const encryptionKey = (process.env.ENCRYPTION_KEY || '').trim();
  const hasValidKey =
    Boolean(encryptionKey) &&
    encryptionKey !== 'replace_with_64_char_hex_secret_key';

  const r2Configured = Boolean(
    process.env.R2_ACCOUNT_ID &&
      process.env.R2_ACCESS_KEY_ID &&
      process.env.R2_SECRET_ACCESS_KEY &&
      process.env.R2_BUCKET_NAME &&
      process.env.R2_ACCOUNT_ID !== 'your_cloudflare_account_id'
  );

  const emailConfigured = Boolean(
    process.env.EMAIL_USER && process.env.EMAIL_PASS
  );

  const smsProvider = (process.env.SMS_PROVIDER || 'demo').trim().toLowerCase();
  const smsConfigured = Boolean(process.env.SMS_API_KEY);

  return {
    encryptionKeyConfigured: hasValidKey,
    r2Configured,
    emailConfigured,
    smsConfigured,
    smsProvider,
  };
}

// Health check endpoint (readiness + zero leaked secrets)
app.get(
  '/api/health',
  asyncHandler(async (_req, res) => {
    await ensureDataStore();

    res.status(200).json({
      success: true,
      data: {
        status: 'ok',
        app: 'DocuAlert',
        version: pkg.version,
        environment: process.env.NODE_ENV || 'development',
        timestamp: new Date().toISOString(),
        services: getServiceHealthFlags(),
      },
    });
  })
);

// Future API route mounts (Phases 3–4):
// app.use('/api/user', ...);
// app.use('/api/documents', ...);
// app.use('/api/reminders', ...);
// app.use('/api/notifications', ...);

// Structured 404 for unknown API endpoints
app.use('/api', notFoundHandler);

// Centralized JSON error handler
app.use(errorHandler);

/**
 * Initializes the metadata store and starts the HTTP server.
 * Exported so tests and Electron main.js can start/stop the server cleanly.
 * @param {number} [customPort]
 * @returns {Promise<import('http').Server>}
 */
async function startServer(customPort) {
  await ensureDataStore();

  const port =
    customPort !== undefined ? customPort : Number(process.env.PORT) || 3000;

  return new Promise((resolve, reject) => {
    const server = app.listen(port, () => {
      const address = server.address();
      const activePort =
        address && typeof address === 'object' ? address.port : port;
      console.log(`DocuAlert server running on http://localhost:${activePort}`);
      resolve(server);
    });

    server.on('error', reject);
  });
}

if (require.main === module) {
  startServer().catch((err) => {
    console.error('[DocuAlert Fatal] Failed to start server:', err);
    process.exit(1);
  });
}

module.exports = {
  app,
  startServer,
  getServiceHealthFlags,
};
