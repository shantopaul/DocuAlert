/**
 * Notification Routes & Delivery Engine (/api/notifications)
 * Lists alerts, marks read, serves Electron desktop polling, and dispatches
 * Email (SMTP with timeouts) + High-Priority SMS (Twilio or demo audit log).
 */
'use strict';

const crypto = require('crypto');
const express = require('express');
const nodemailer = require('nodemailer');
const { PRIORITY_RULES } = require('../config/constants');
const { readStore, updateStore } = require('../utils/storage');
const { requireAuth } = require('./auth');
const { AppError, asyncHandler } = require('../middleware/errorHandler');

const MAX_STORED_NOTIFICATIONS = 200;
const NETWORK_TIMEOUT_MS = 8000;

function escapeHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function runWithTimeout(promise, ms, msg) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(msg)), ms);
    promise.then(
      (res) => { clearTimeout(timer); resolve(res); },
      (err) => { clearTimeout(timer); reject(err); }
    );
  });
}

function buildAlertMessages({ documentName, documentType, category, priority, expiryDate, daysRemaining }) {
  const tag = String(priority || 'Medium').toUpperCase();
  if (typeof daysRemaining === 'number' && daysRemaining < 0) {
    const d = Math.abs(daysRemaining);
    return {
      title: `Expired: ${documentName}`,
      message: `Your ${documentType} (${category}) expired on ${expiryDate} (${d} ${d === 1 ? 'day' : 'days'} ago). Please renew and update your expiry date in DocuAlert.`,
      smsText: `DocuAlert [${tag} - EXPIRED]: Your ${documentName} (${documentType}) expired on ${expiryDate}. Please renew immediately.`,
    };
  }
  if (daysRemaining === 0) {
    return {
      title: `Expires Today: ${documentName}`,
      message: `Your ${documentType} (${category}) expires today (${expiryDate}). Take renewal action now.`,
      smsText: `DocuAlert [${tag}]: Your ${documentName} (${documentType}) expires TODAY (${expiryDate}). Renew immediately.`,
    };
  }
  const u = daysRemaining === 1 ? 'day' : 'days';
  return {
    title: `Expiring in ${daysRemaining} ${u}: ${documentName}`,
    message: `Your ${documentType} (${category}) will expire on ${expiryDate} (${daysRemaining} ${u} remaining). Plan your renewal early.`,
    smsText: `DocuAlert [${tag}]: Your ${documentName} (${documentType}) expires on ${expiryDate} (${daysRemaining} ${u} left). Please renew soon.`,
  };
}

function createEmailTransporter() {
  const user = (process.env.EMAIL_USER || '').trim();
  const pass = (process.env.EMAIL_PASS || '').trim();
  if (!user || !pass) return null;

  const opts = { auth: { user, pass }, connectionTimeout: 6000, greetingTimeout: 6000, socketTimeout: NETWORK_TIMEOUT_MS };
  return process.env.SMTP_HOST
    ? nodemailer.createTransport({ host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT) || 587, secure: process.env.SMTP_SECURE === 'true', ...opts })
    : nodemailer.createTransport({ service: 'gmail', ...opts });
}

function buildEmailHtml(title, message, p) {
  const color = p.daysRemaining < 0 ? '#B91C1C' : p.priority === 'High' ? '#DC2626' : '#B45309';
  return `<div style="font-family:Segoe UI,Arial,sans-serif;max-width:560px;margin:0 auto;border:1px solid #E2E8F0;border-radius:12px;overflow:hidden;color:#0F172A">
    <div style="background:#1E40AF;color:#FFF;padding:16px 22px"><h2 style="margin:0;font-size:18px">DocuAlert — Document Expiry Reminder</h2></div>
    <div style="padding:20px 22px;background:#FFF">
      <span style="display:inline-block;padding:4px 10px;border-radius:999px;font-size:12px;font-weight:600;background:#FEF2F2;color:${color}">${escapeHtml(p.priority)} Priority Alert</span>
      <h3 style="margin:12px 0 8px">${escapeHtml(title)}</h3>
      <p style="margin:0 0 14px;color:#475569;line-height:1.5">${escapeHtml(message)}</p>
      <p style="margin:0;padding:10px 12px;background:#F8FAFC;border-radius:8px;font-size:14px"><strong>Document:</strong> ${escapeHtml(p.documentName)} (${escapeHtml(p.documentType)} • ${escapeHtml(p.category)})<br/><strong>Expiry Date:</strong> ${escapeHtml(p.expiryDate || 'N/A')}</p>
    </div>
  </div>`;
}

async function sendEmailAlert({ to, title, message, payload, transporter }) {
  if (!to) return { status: 'skipped', to: '', detail: 'No recipient email configured in Settings.' };
  const mailer = transporter || createEmailTransporter();
  if (!mailer) return { status: 'skipped', to, detail: 'Email SMTP not configured (set EMAIL_USER and EMAIL_PASS in .env).' };

  const from = (process.env.EMAIL_USER || 'noreply@docualert.app').trim();
  try {
    const info = await runWithTimeout(
      mailer.sendMail({
        from: `DocuAlert Reminders <${from}>`,
        to,
        subject: `[DocuAlert - ${payload.priority}] ${title}`,
        text: `${title}\n\n${message}\n\nExpiry Date: ${payload.expiryDate || 'N/A'}\nPriority: ${payload.priority}`,
        html: buildEmailHtml(title, message, payload),
      }),
      NETWORK_TIMEOUT_MS,
      'Email SMTP connection timed out.'
    );
    return { status: 'sent', to, messageId: info?.messageId || null, sentAt: new Date().toISOString(), detail: 'Email reminder dispatched.' };
  } catch (err) {
    console.warn('[DocuAlert Email Warning]:', err.message);
    return { status: 'failed', to, detail: `Email dispatch failed: ${err.message}` };
  }
}

async function sendHighPrioritySms({ to, smsText, smsSender }) {
  const provider = (process.env.SMS_PROVIDER || 'demo').trim().toLowerCase();
  const apiKey = (process.env.SMS_API_KEY || '').trim();
  const accountSid = (process.env.SMS_ACCOUNT_SID || '').trim();
  const fromNumber = (process.env.SMS_FROM_NUMBER || '').trim();

  if (typeof smsSender === 'function') {
    try {
      const res = await smsSender({ to, smsText });
      return { status: 'sent', provider: 'custom-injected', to: to || '', payload: smsText, sentAt: new Date().toISOString(), detail: res?.detail || 'SMS dispatched.' };
    } catch (err) {
      return { status: 'failed', provider: 'custom-injected', to: to || '', payload: smsText, detail: `SMS dispatch failed: ${err.message}` };
    }
  }

  if (provider === 'twilio' && accountSid && apiKey && fromNumber && to) {
    try {
      const endpoint = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Messages.json`;
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${Buffer.from(`${accountSid}:${apiKey}`).toString('base64')}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({ To: to, From: fromNumber, Body: smsText }),
        signal: AbortSignal.timeout(7000),
      });
      if (!response.ok) throw new Error(`Twilio HTTP ${response.status}`);
      const data = await response.json();
      return { status: 'sent', provider: 'twilio', to, payload: smsText, sid: data.sid || null, sentAt: new Date().toISOString(), detail: 'High-priority SMS sent via Twilio.' };
    } catch (err) {
      console.warn('[DocuAlert SMS Warning]:', err.message);
      return { status: 'failed', provider: 'twilio', to, payload: smsText, detail: `Twilio SMS failed: ${err.message}` };
    }
  }

  // Honest simulated audit mode when Twilio credentials are not set
  return {
    status: 'demo_logged',
    provider: provider || 'demo',
    to: to || '(mobile number not configured)',
    payload: smsText,
    loggedAt: new Date().toISOString(),
    detail: to ? 'High-priority SMS logged in Demo Audit Mode (add SMS_API_KEY + SMS_PROVIDER=twilio for live SMS).' : 'Add your mobile number in Settings for SMS alerts.',
  };
}

async function dispatchExpiryNotification(payload, options = {}) {
  const user = options.user || (await readStore('user'));
  const priority = payload.priority || 'Medium';
  const rule = PRIORITY_RULES[priority] || PRIORITY_RULES.Medium;
  const prefs = user.notifications || {};
  const now = new Date().toISOString();

  const { title, message, smsText } = buildAlertMessages({
    documentName: payload.documentName,
    documentType: payload.documentType || 'Document',
    category: payload.category || 'Other',
    priority,
    expiryDate: payload.expiryDate,
    daysRemaining: payload.daysRemaining,
  });

  const shouldEmail = Boolean(rule.channels.email) && prefs.email !== false;
  const shouldSms = Boolean(rule.channels.sms) && prefs.sms !== false;
  const shouldDesktop = Boolean(rule.channels.desktop) && prefs.desktop !== false;

  const [emailResult, smsResult] = await Promise.all([
    shouldEmail
      ? sendEmailAlert({ to: user.email || '', title, message, payload: { ...payload, priority }, transporter: options.transporter })
      : Promise.resolve({ status: 'not_applicable', to: '', detail: `Email enabled for High & Medium priority (current: ${priority}).` }),
    shouldSms
      ? sendHighPrioritySms({ to: user.mobile || '', smsText, smsSender: options.smsSender })
      : Promise.resolve({ status: 'not_applicable', provider: 'none', to: '', payload: '', detail: `SMS reserved for High-priority (current: ${priority}).` }),
  ]);

  const record = {
    id: crypto.randomUUID(),
    userId: payload.userId || user.id || null,
    documentId: payload.documentId || null,
    reminderId: payload.reminderId || null,
    documentName: payload.documentName,
    documentType: payload.documentType || 'Other',
    category: payload.category || 'Other',
    priority,
    expiryDate: payload.expiryDate || null,
    daysRemaining: typeof payload.daysRemaining === 'number' ? payload.daysRemaining : null,
    status: payload.status || (payload.daysRemaining < 0 ? 'Expired' : 'Expiring Soon'),
    milestone: payload.milestone !== undefined ? payload.milestone : null,
    title: payload.customTitle || title,
    message: payload.customMessage || message,
    read: false,
    desktopPending: shouldDesktop,
    channels: { inApp: { status: 'sent', sentAt: now }, desktop: { status: shouldDesktop ? 'queued' : 'disabled' }, email: emailResult, sms: smsResult },
    createdAt: now,
  };

  await updateStore('notifications', (list) => [record, ...list].slice(0, MAX_STORED_NOTIFICATIONS));
  return record;
}

const router = express.Router();

router.get('/desktop-pending', asyncHandler(async (_req, res) => {
  const pending = [];
  const now = new Date().toISOString();
  await updateStore('notifications', (list) =>
    list.map((n) => {
      if (!n.desktopPending) return n;
      pending.push({ id: n.id, documentId: n.documentId, title: n.title, message: n.message, priority: n.priority, expiryDate: n.expiryDate, createdAt: n.createdAt });
      return { ...n, desktopPending: false, channels: { ...n.channels, desktop: { status: 'delivered', deliveredAt: now } } };
    })
  );
  res.status(200).json({ success: true, data: pending });
}));

router.use(requireAuth);

router.get('/', asyncHandler(async (req, res) => {
  const rawAll = await readStore('notifications');
  const userList = rawAll.filter((n) => n.userId === req.user.id);
  const unreadCount = userList.filter((n) => !n.read).length;
  const smsAuditCount = userList.filter((n) => ['sent', 'demo_logged'].includes(n.channels?.sms?.status)).length;

  const filtered = userList.filter((n) => {
    if ((req.query.unreadOnly === 'true' || req.query.unreadOnly === true) && n.read) return false;
    if (req.query.priority && req.query.priority !== 'All' && String(n.priority || '').toLowerCase() !== String(req.query.priority).toLowerCase()) {
      return false;
    }
    return true;
  });
  res.status(200).json({ success: true, data: { notifications: filtered, unreadCount, smsAuditCount } });
}));

router.patch('/read-all', asyncHandler(async (req, res) => {
  let markedRead = 0;
  await updateStore('notifications', (list) =>
    list.map((n) => (!n.read && n.userId === req.user.id ? ((markedRead += 1), { ...n, read: true }) : n))
  );
  res.status(200).json({ success: true, data: { markedRead } });
}));

router.patch('/:id/read', asyncHandler(async (req, res) => {
  let updated = null;
  await updateStore('notifications', (list) =>
    list.map((n) => (n.id === req.params.id && n.userId === req.user.id ? (updated = { ...n, read: true }) : n))
  );
  if (!updated) throw new AppError(404, 'NOTIFICATION_NOT_FOUND', 'Notification not found.');
  res.status(200).json({ success: true, data: updated });
}));

router.post('/test', asyncHandler(async (req, res) => {
  const user = req.authAccount;
  const testDate = new Date();
  testDate.setDate(testDate.getDate() + 7);
  const record = await dispatchExpiryNotification(
    {
      userId: user.id, documentName: 'Test Passport Alert', documentType: 'Passport', category: 'Travel',
      priority: 'High', expiryDate: testDate.toISOString().slice(0, 10), daysRemaining: 7, status: 'Test', milestone: 'test',
      customTitle: 'DocuAlert Test Notification',
      customMessage: `Notification test for ${user.name || 'Owner'}. In-App, Desktop, Email (${user.email || 'not set'}), and High-Priority SMS (${user.mobile || 'not set'}) channels checked.`,
    },
    { user }
  );
  res.status(201).json({ success: true, data: record });
}));

router.dispatchExpiryNotification = dispatchExpiryNotification;
module.exports = router;
