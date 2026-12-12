/**
 * DocuAlert Main Server (Express + Node.js)
 * Serves frontend HTML/CSS/JS, checks D1/R2/Email/SMS health at /api/health,
 * mounts /api/* routes, and runs the hourly expiry reminder scheduler.
 */
'use strict';

require('dotenv').config();

const path = require('path');
const express = require('express');
const cors = require('cors');
const pkg = require('./package.json');
const { ensureDataStore } = require('./backend/utils/storage');
const { isEncryptionConfigured, assertEncryptionConfig } = require('./backend/utils/encryption');
const { isR2Configured } = require('./backend/utils/r2');
const { isD1Configured } = require('./backend/utils/d1');
const authRouter = require('./backend/routes/auth');
const userRouter = require('./backend/routes/user');
const documentsRouter = require('./backend/routes/documents');
const remindersRouter = require('./backend/routes/reminders');
const notificationsRouter = require('./backend/routes/notifications');
const { asyncHandler, notFoundHandler, errorHandler } = require('./backend/middleware/errorHandler');

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

if (process.env.CORS_ORIGIN) {
  const allowedOrigins = process.env.CORS_ORIGIN.split(',').map((o) => o.trim()).filter(Boolean);
  app.use(cors({ origin: allowedOrigins, methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'], allowedHeaders: ['Content-Type', 'Authorization'] }));
}

app.use(express.static(path.join(__dirname, 'frontend')));

function getServiceHealthFlags() {
  const d1Configured = isD1Configured();
  return {
    encryptionKeyConfigured: isEncryptionConfigured(),
    r2Configured: isR2Configured(),
    d1Configured,
    databaseProvider: d1Configured ? 'cloudflare-d1-sqlite' : 'local-json',
    emailConfigured: Boolean(process.env.EMAIL_USER && process.env.EMAIL_PASS),
    smsConfigured: Boolean(process.env.SMS_API_KEY),
    smsProvider: (process.env.SMS_PROVIDER || 'demo').trim().toLowerCase(),
  };
}

app.get('/api/health', asyncHandler(async (_req, res) => {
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
}));

app.use('/api/auth', authRouter);
app.use('/api/user', userRouter);
app.use('/api/documents', documentsRouter);
app.use('/api/reminders', remindersRouter);
app.use('/api/notifications', notificationsRouter);

app.use('/api', notFoundHandler);
app.use(errorHandler);

async function startServer(customPort, options = {}) {
  if ((process.env.NODE_ENV || 'development') === 'production') {
    assertEncryptionConfig();
  } else {
    if (!isEncryptionConfigured()) console.warn('[DocuAlert Warning] ENCRYPTION_KEY is missing in .env.');
    if (!isR2Configured()) console.warn('[DocuAlert Warning] Cloudflare R2 credentials are missing in .env.');
  }

  await ensureDataStore();
  const port = customPort !== undefined ? customPort : Number(process.env.PORT) || 3000;

  return new Promise((resolve, reject) => {
    const server = app.listen(port, () => {
      const addr = server.address();
      const activePort = addr && typeof addr === 'object' ? addr.port : port;
      console.log(`DocuAlert server running on http://localhost:${activePort}`);
      if (!options.skipScheduler) remindersRouter.startReminderScheduler();
      resolve(server);
    });
    server.on('close', () => remindersRouter.stopReminderScheduler());
    server.on('error', reject);
  });
}

if (require.main === module) {
  startServer().catch((err) => {
    console.error('[DocuAlert Fatal] Failed to start server:', err);
    process.exit(1);
  });
}

module.exports = { app, startServer, getServiceHealthFlags };
