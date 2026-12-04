'use strict';

const express = require('express');
const documentService = require('../services/documentService');
const { uploadDocumentFile } = require('../middleware/upload');
const { requireAuth, requireVaultAccess } = require('../middleware/auth');
const { asyncHandler } = require('../middleware/errorHandler');

/**
 * Builds the /api/documents Express router.
 * Keeps HTTP parsing/responses separate from encryption and Cloudflare R2 logic.
 *
 * @param {{ r2Options?: Object, encryptionKey?: string, skipAuth?: boolean }} [runtimeOptions]
 */
function createDocumentsRouter(runtimeOptions = {}) {
  const router = express.Router();

  if (!runtimeOptions.skipAuth) {
    router.use(requireAuth);
  }

  // GET /api/documents/dashboard — Aggregated expiry KPIs & priority lists
  router.get(
    '/dashboard',
    asyncHandler(async (req, res) => {
      const summary = await documentService.getDashboardSummary(req.user?.id);
      res.status(200).json({
        success: true,
        data: summary,
      });
    })
  );

  // GET /api/documents/storage — Vault storage quota summary (200 MB limit)
  router.get(
    '/storage',
    asyncHandler(async (req, res) => {
      const storage = await documentService.getStorageSummary(req.user?.id);
      res.status(200).json({
        success: true,
        data: storage,
      });
    })
  );

  // GET /api/documents — List & filter documents (sorted soonest-expiring first)
  router.get(
    '/',
    asyncHandler(async (req, res) => {
      const documents = await documentService.listDocuments({
        userId: req.user?.id,
        status: req.query.status,
        category: req.query.category,
        priority: req.query.priority,
        sensitive: req.query.sensitive,
        q: req.query.q,
      });

      res.status(200).json({
        success: true,
        data: documents,
      });
    })
  );

  // POST /api/documents — Guided upload + AES-256-GCM encryption + Cloudflare R2 storage
  router.post(
    '/',
    uploadDocumentFile({ required: true }),
    asyncHandler(async (req, res) => {
      const created = await documentService.createDocument(
        req.body,
        req.file,
        { ...runtimeOptions, userId: req.user?.id }
      );

      res.status(201).json({
        success: true,
        data: created,
      });
    })
  );

  // GET /api/documents/:id/file — Fetch ciphertext from R2, decrypt in RAM, stream to owner
  router.get(
    '/:id/file',
    requireVaultAccess,
    asyncHandler(async (req, res) => {
      const { buffer, mimeType, fileName } =
        await documentService.getDecryptedDocumentFile(
          req.params.id,
          { ...runtimeOptions, userId: req.user?.id }
        );

      const disposition =
        req.query.download === '1' || req.query.download === 'true'
          ? 'attachment'
          : 'inline';

      const safeFileName = String(fileName || 'document').replace(/"/g, '');

      res.setHeader('Content-Type', mimeType);
      res.setHeader(
        'Content-Disposition',
        `${disposition}; filename="${safeFileName}"`
      );
      res.setHeader(
        'Cache-Control',
        'no-store, no-cache, must-revalidate, private'
      );
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('X-Content-Type-Options', 'nosniff');

      res.status(200).send(buffer);
    })
  );

  // GET /api/documents/:id — Single document metadata with live computed expiry status
  router.get(
    '/:id',
    asyncHandler(async (req, res) => {
      const doc = await documentService.getDocumentById(
        req.params.id,
        req.user?.id
      );
      res.status(200).json({
        success: true,
        data: doc,
      });
    })
  );

  // PUT /api/documents/:id — Update metadata and optionally replace encrypted file in R2
  router.put(
    '/:id',
    uploadDocumentFile({ required: false }),
    asyncHandler(async (req, res) => {
      const updated = await documentService.updateDocument(
        req.params.id,
        req.body,
        req.file,
        { ...runtimeOptions, userId: req.user?.id }
      );

      res.status(200).json({
        success: true,
        data: updated,
      });
    })
  );

  // POST /api/documents/:id/renew — Renew expired/expiring document & reset reminders
  router.post(
    '/:id/renew',
    uploadDocumentFile({ required: false }),
    asyncHandler(async (req, res) => {
      const renewed = await documentService.renewDocument(
        req.params.id,
        req.body,
        req.file,
        { ...runtimeOptions, userId: req.user?.id }
      );

      res.status(200).json({
        success: true,
        data: renewed,
      });
    })
  );

  // DELETE /api/documents/:id — Permanently delete R2 object + metadata + linked reminders
  router.delete(
    '/:id',
    asyncHandler(async (req, res) => {
      const result = await documentService.deleteDocument(
        req.params.id,
        { ...runtimeOptions, userId: req.user?.id }
      );

      res.status(200).json({
        success: true,
        data: result,
      });
    })
  );

  return router;
}

const defaultRouter = createDocumentsRouter();
defaultRouter.createDocumentsRouter = createDocumentsRouter;

module.exports = defaultRouter;
