/**
 * Notification Routes & Delivery Engine (/api/notifications)
 * Lists alerts, marks read, and dispatches Email (SMTP with timeouts) + High-Priority SMS (Twilio or demo audit).
 */
'use strict';

const crypto = require('crypto');
const express = require('express');
const nodemailer = require('nodemailer');
const { PRIORITY_RULES } = require('../config/constants');
const { readStore, updateStore } = require('../utils/storage');
const { requireAuth } = require('./auth');
const { AppError, asyncHandler } = require('../middleware/errorHandler');

const MAX_STORED = 200;
const NETWORK_TIMEOUT_MS = 8000;

function esc(val) {
  return String(val ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function runWithTimeout(promise, ms, msg) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(msg)), ms);
    promise.then((r) => { clearTimeout(t); resolve(r); }, (e) => { clearTimeout(t); reject(e); });
  });
}

function buildAlertMessages({ documentName, documentType, category, priority, expiryDate, daysRemaining }) {
  const tag = String(priority || 'Medium').toUpperCase();
  if (typeof daysRemaining === 'number' && daysRemaining < 0) {
    const d = Math.abs(daysRemaining);
    return {
      title: `Expired: ${documentName}`,
      message: `Your ${documentType} (${category}) expired on ${expiryDate} (${d} ${d === 1 ? 'day' : 'days'} ago). Please renew it in DocuAlert.`,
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
    message: `Your ${documentType} (${category}) expires on ${expiryDate} (${daysRemaining} ${u} remaining).`,
    smsText: `DocuAlert [${tag}]: Your ${documentName} (${documentType}) expires on ${expiryDate} (${daysRemaining} ${u} left).`,
  };
}

async function sendEmailAlert({ to, title, message, payload, transporter }) {
  if (!to) return { status: 'skipped', to: '', detail: 'No recipient email configured in Settings.' };
  const user = (process.env.EMAIL_USER || '').trim();
  const pass = (process.env.EMAIL_PASS || '').trim();
  if (!transporter && (!user || !pass)) return { status: 'skipped', to, detail: 'Email SMTP not configured in .env.' };

  const opts = { auth: { user, pass }, connectionTimeout: 6000, greetingTimeout: 6000, socketTimeout: NETWORK_TIMEOUT_MS };
  const mailer = transporter || (process.env.SMTP_HOST
    ? nodemailer.createTransport({ host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT) || 587, secure: process.env.SMTP_SECURE === 'true', ...opts })
    : nodemailer.createTransport({ service: 'gmail', ...opts }));

  try {
    const html = `<div style="font-family:Arial,sans-serif;max-width:520px;border:1px solid #E2E8F0;border-radius:10px;padding:18px"><h2 style="margin:0 0 8px;color:#1E40AF">${esc(title)}</h2><p style="margin:0 0 12px;color:#334155">${esc(message)}</p><p style="margin:0;font-size:13px;color:#475569"><strong>Document:</strong> ${esc(payload.documentName)} (${esc(payload.documentType)}) • <strong>Priority:</strong> ${esc(payload.priority)} • <strong>Expiry:</strong> ${esc(payload.expiryDate || 'N/A')}</p></div>`;
    const info = await runWithTimeout(
      mailer.sendMail({ from: `DocuAlert Reminders <${user || 'noreply@docualert.app'}>`, to, subject: `[DocuAlert - ${payload.priority}] ${title}`, text: `${title}\n\n${message}`, html }),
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
      const url = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Messages.json`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { Authorization: `Basic ${Buffer.from(`${accountSid}:${apiKey}`).toString('base64')}`, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ To: to, From: fromNumber, Body: smsText }),
        signal: AbortSignal.timeout(7000),
      });
      if (!res.ok) throw new Error(`Twilio HTTP ${res.status}`);
      const data = await res.json();
      return { status: 'sent', provider: 'twilio', to, payload: smsText, sid: data.sid || null, sentAt: new Date().toISOString(), detail: 'High-priority SMS sent via Twilio.' };
    } catch (err) {
      console.warn('[DocuAlert SMS Warning]:', err.message);
      return { status: 'failed', provider: 'twilio', to, payload: smsText, detail: `Twilio SMS failed: ${err.message}` };
    }
  }

  // Honest simulated audit mode when Twilio carrier credentials are absent
  return {
    status: 'demo_logged', provider: provider || 'demo', to: to || '(mobile not set)', payload: smsText, loggedAt: new Date().toISOString(),
    detail: to ? 'High-priority SMS logged in Demo Audit Mode.' : 'Add your mobile number in Settings for SMS alerts.',
  };
}

async function dispatchExpiryNotification(payload, options = {}) {
  const user = options.user || (await readStore('user'));
  const priority = payload.priority || 'Medium';
  const rule = PRIORITY_RULES[priority] || PRIORITY_RULES.Medium;
  const prefs = user.notifications || {};
  const now = new Date().toISOString();
  const { title, message, smsText } = buildAlertMessages({ documentName: payload.documentName, documentType: payload.documentType || 'Document', category: payload.category || 'Other', priority, expiryDate: payload.expiryDate, daysRemaining: payload.daysRemaining });

  const shouldEmail = Boolean(rule.channels.email) && prefs.email !== false;
  const shouldSms = Boolean(rule.channels.sms) && prefs.sms !== false;
  const shouldDesktop = Boolean(rule.channels.desktop) && prefs.desktop !== false;

  const [emailResult, smsResult] = await Promise.all([
    shouldEmail ? sendEmailAlert({ to: user.email || '', title, message, payload: { ...payload, priority }, transporter: options.transporter })
      : Promise.resolve({ status: 'not_applicable', to: '', detail: `Email enabled for High & Medium priority (current: ${priority}).` }),
    shouldSms ? sendHighPrioritySms({ to: user.mobile || '', smsText, smsSender: options.smsSender })
      : Promise.resolve({ status: 'not_applicable', provider: 'none', to: '', payload: '', detail: `SMS reserved for High-priority (current: ${priority}).` }),
  ]);

  const record = {
    id: crypto.randomUUID(), userId: payload.userId || user.id || null, documentId: payload.documentId || null, reminderId: payload.reminderId || null,
    documentName: payload.documentName, documentType: payload.documentType || 'Other', category: payload.category || 'Other', priority,
    expiryDate: payload.expiryDate || null, daysRemaining: typeof payload.daysRemaining === 'number' ? payload.daysRemaining : null,
    status: payload.status || (payload.daysRemaining < 0 ? 'Expired' : 'Expiring Soon'), milestone: payload.milestone ?? null,
    title: payload.customTitle || title, message: payload.customMessage || message, read: false, desktopPending: shouldDesktop,
    channels: { inApp: { status: 'sent', sentAt: now }, desktop: { status: shouldDesktop ? 'queued' : 'disabled' }, email: emailResult, sms: smsResult }, createdAt: now,
  };
  await updateStore('notifications', (list) => [record, ...list].slice(0, MAX_STORED));
  return record;
}

const router = express.Router();
router.use(requireAuth);

router.get('/', asyncHandler(async (req, res) => {
  const userList = (await readStore('notifications')).filter((n) => n.userId === req.user.id);
  const unreadCount = userList.filter((n) => !n.read).length;
  const smsAuditCount = userList.filter((n) => ['sent', 'demo_logged'].includes(n.channels?.sms?.status)).length;
  const filtered = userList.filter((n) => {
    if ((req.query.unreadOnly === 'true' || req.query.unreadOnly === true) && n.read) return false;
    if (req.query.priority && req.query.priority !== 'All' && String(n.priority || '').toLowerCase() !== String(req.query.priority).toLowerCase()) return false;
    return true;
  });
  res.status(200).json({ success: true, data: { notifications: filtered, unreadCount, smsAuditCount } });
}));

router.patch('/read-all', asyncHandler(async (req, res) => {
  let markedRead = 0;
  await updateStore('notifications', (list) => list.map((n) => (!n.read && n.userId === req.user.id ? ((markedRead += 1), { ...n, read: true }) : n)));
  res.status(200).json({ success: true, data: { markedRead } });
}));

router.patch('/:id/read', asyncHandler(async (req, res) => {
  let updated = null;
  await updateStore('notifications', (list) => list.map((n) => (n.id === req.params.id && n.userId === req.user.id ? (updated = { ...n, read: true }) : n)));
  if (!updated) throw new AppError(404, 'NOTIFICATION_NOT_FOUND', 'Notification not found.');
  res.status(200).json({ success: true, data: updated });
}));

router.post('/test', asyncHandler(async (req, res) => {
  const user = req.authAccount;
  const d = new Date();
  d.setDate(d.getDate() + 7);
  const record = await dispatchExpiryNotification({
    userId: user.id, documentName: 'Test Passport Alert', documentType: 'Passport', category: 'Travel',
    priority: 'High', expiryDate: d.toISOString().slice(0, 10), daysRemaining: 7, status: 'Test', milestone: 'test',
    customTitle: 'DocuAlert Test Notification',
    customMessage: `Notification test for ${user.name || 'Owner'}. In-App, Email (${user.email || 'not set'}), and SMS (${user.mobile || 'not set'}) channels checked.`,
  }, { user });
  res.status(201).json({ success: true, data: record });
}));

router.dispatchExpiryNotification = dispatchExpiryNotification;
module.exports = router;
