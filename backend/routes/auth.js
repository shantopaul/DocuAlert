'use strict';

const express = require('express');
const authService = require('../services/authService');
const { requireAuth } = require('../middleware/auth');
const { asyncHandler } = require('../middleware/errorHandler');

const router = express.Router();

// GET /api/auth/status — Public check indicating whether any accounts exist
router.get(
  '/status',
  asyncHandler(async (_req, res) => {
    const status = await authService.getAuthStatus();
    res.status(200).json({
      success: true,
      data: status,
    });
  })
);

// POST /api/auth/signup — Register a new DocuAlert account
router.post(
  '/signup',
  asyncHandler(async (req, res) => {
    const result = await authService.signupUser(req.body);
    res.status(201).json({
      success: true,
      data: result,
    });
  })
);

// POST /api/auth/login — Authenticate existing user with email & password
router.post(
  '/login',
  asyncHandler(async (req, res) => {
    const result = await authService.loginUser(req.body);
    res.status(200).json({
      success: true,
      data: result,
    });
  })
);

// GET /api/auth/me — Verify session & return current signed-in user profile
router.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    res.status(200).json({
      success: true,
      data: req.user,
    });
  })
);

// POST /api/auth/logout — Invalidate active session token
router.post(
  '/logout',
  requireAuth,
  asyncHandler(async (req, res) => {
    authService.revokeAuthToken(req.authToken);
    res.status(200).json({
      success: true,
      data: { loggedOut: true },
    });
  })
);

module.exports = router;
