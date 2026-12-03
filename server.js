'use strict';

require('dotenv').config();

const path = require('path');
const express = require('express');
const cors = require('cors');
const pkg = require('./package.json');
const { ensureDataStore } = require('./backend/utils/storage');
const {
  isEncryptionConfigured,
  assertEncryptionConfig,
} = require('./backend/utils/encryption');
const { isR2Configured } = require('./backend/utils/r2');
const { isD1Configured } = require('./backend/utils/d1');
const authRouter = require('./backend/routes/auth');
const userRouter = require('./backend/routes/user');
const documentsRouter = require('./backend/routes/documents');
const remindersRouter = require('./backend/routes/reminders');
const notificationsRouter = require('./backend/routes/notifications');
const {
  startReminderScheduler,
  stopReminderScheduler,
} = require('./backend/services/reminder');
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
      allowedHeaders: [
        'Content-Type',
        'Authorization',
        'X-Vault-Pin',
        'X-Vault-Token',
      ],
    })
  );
}

// Serve static frontend files from frontend/
const frontendDir = path.join(__dirname, 'frontend');
app.use(express.static(frontendDir));

/**
 * Evaluates service configuration flags safely without exposing any secret values.
 */
function getServiceHealthFlags() {
  const emailConfigured = Boolean(
    process.env.EMAIL_USER && process.env.EMAIL_PASS
  );

  const smsProvider = (process.env.SMS_PROVIDER || 'demo').trim().toLowerCase();
  const smsConfigured = Boolean(process.env.SMS_API_KEY);

  const d1Configured = isD1Configured();

  return {
    encryptionKeyConfigured: isEncryptionConfigured(),
    r2Configured: isR2Configured(),
    d1Configured,
    databaseProvider: d1Configured ? 'cloudflare-d1-sqlite' : 'local-json',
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

// API routes
app.use('/api/auth', authRouter);
app.use('/api/user', userRouter);
app.use('/api/documents', documentsRouter);
app.use('/api/reminders', remindersRouter);
app.use('/api/notifications', notificationsRouter);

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
async function startServer(customPort, options = {}) {
  if ((process.env.NODE_ENV || 'development') === 'production') {
    assertEncryptionConfig();
  } else {
    if (!isEncryptionConfigured()) {
      console.warn(
        '[DocuAlert Warning] ENCRYPTION_KEY is not configured. Document uploads will be blocked until set in .env.'
      );
    }
    if (!isR2Configured()) {
      console.warn(
        '[DocuAlert Warning] Cloudflare R2 credentials are not configured. Encrypted vault storage requires R2_* env vars.'
      );
    }
  }

  await ensureDataStore();

  const port =
    customPort !== undefined ? customPort : Number(process.env.PORT) || 3000;

  return new Promise((resolve, reject) => {
    const server = app.listen(port, () => {
      const address = server.address();
      const activePort =
        address && typeof address === 'object' ? address.port : port;
      console.log(`DocuAlert server running on http://localhost:${activePort}`);

      if (!options.skipScheduler) {
        startReminderScheduler();
      }
      resolve(server);
    });

    server.on('close', () => {
      stopReminderScheduler();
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
