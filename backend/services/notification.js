/**
 * Notification Service
 * Builds alert text, sends Email (Nodemailer), logs/sends High-Priority SMS,
 * and saves In-App + Desktop alert history.
 */
'use strict';

const crypto = require('crypto');
const nodemailer = require('nodemailer');
const { PRIORITY_RULES } = require('../config/constants');
const { readStore, updateStore } = require('../utils/storage');
const { AppError } = require('../middleware/errorHandler');

const MAX_STORED_NOTIFICATIONS = 200;
const NETWORK_TIMEOUT_MS = 8000;

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Guards async network calls so slow/blocked SMTP never hangs an HTTP request forever.
function runWithTimeout(promise, ms, timeoutMessage) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(timeoutMessage));
    }, ms);

    promise.then(
      (result) => {
        clearTimeout(timer);
        resolve(result);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

// What: Builds plain-text title, email message, and short SMS text from an expiry event.
// In: { documentName, documentType, category, priority, expiryDate, daysRemaining }
// Out: { title, message, smsText }
function buildAlertMessages({
  documentName,
  documentType,
  category,
  priority,
  expiryDate,
  daysRemaining,
}) {
  const tag = String(priority || 'Medium').toUpperCase();

  if (typeof daysRemaining === 'number' && daysRemaining < 0) {
    const overdue = Math.abs(daysRemaining);
    const unit = overdue === 1 ? 'day' : 'days';
    return {
      title: `Expired: ${documentName}`,
      message: `Your ${documentType} (${category}) expired on ${expiryDate} (${overdue} ${unit} ago). Please renew and update your expiry date in DocuAlert.`,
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

  const unit = daysRemaining === 1 ? 'day' : 'days';
  return {
    title: `Expiring in ${daysRemaining} ${unit}: ${documentName}`,
    message: `Your ${documentType} (${category}) will expire on ${expiryDate} (${daysRemaining} ${unit} remaining). Plan your renewal early.`,
    smsText: `DocuAlert [${tag}]: Your ${documentName} (${documentType}) expires on ${expiryDate} (${daysRemaining} ${unit} left). Please renew soon.`,
  };
}

// Creates a Nodemailer transport with explicit timeouts so blocked SMTP fails quickly instead of hanging.
function createEmailTransporter() {
  const user = (process.env.EMAIL_USER || '').trim();
  const pass = (process.env.EMAIL_PASS || '').trim();
  if (!user || !pass) return null;

  const timeoutOptions = {
    connectionTimeout: 6000,
    greetingTimeout: 6000,
    socketTimeout: NETWORK_TIMEOUT_MS,
  };

  if (process.env.SMTP_HOST) {
    return nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT) || 587,
      secure: process.env.SMTP_SECURE === 'true',
      auth: { user, pass },
      ...timeoutOptions,
    });
  }

  return nodemailer.createTransport({
    service: 'gmail',
    auth: { user, pass },
    ...timeoutOptions,
  });
}

// Builds simple HTML email body for expiry alerts.
function buildEmailHtml(title, message, payload) {
  let statusColor = '#B45309';
  if (payload.daysRemaining < 0) statusColor = '#B91C1C';
  else if (payload.priority === 'High') statusColor = '#DC2626';

  return `
    <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 560px; margin: 0 auto; color: #0F172A; border: 1px solid #E2E8F0; border-radius: 12px; overflow: hidden;">
      <div style="background: #1E40AF; color: #FFFFFF; padding: 18px 24px;">
        <h2 style="margin: 0; font-size: 18px;">DocuAlert — Document Expiry Reminder</h2>
      </div>
      <div style="padding: 24px; background: #FFFFFF;">
        <span style="display: inline-block; padding: 4px 10px; border-radius: 999px; font-size: 12px; font-weight: 600; background: #FEF2F2; color: ${statusColor};">
          ${escapeHtml(payload.priority)} Priority Alert
        </span>
        <h3 style="margin: 14px 0 8px; font-size: 20px;">${escapeHtml(title)}</h3>
        <p style="margin: 0 0 18px; color: #475569; line-height: 1.55;">${escapeHtml(message)}</p>
        <table style="width: 100%; border-collapse: collapse; font-size: 14px; background: #F8FAFC; border-radius: 8px;">
          <tr><td style="padding: 8px 12px; color: #64748B;">Document</td><td style="padding: 8px 12px; font-weight: 600;">${escapeHtml(payload.documentName)}</td></tr>
          <tr><td style="padding: 8px 12px; color: #64748B;">Type / Category</td><td style="padding: 8px 12px;">${escapeHtml(payload.documentType)} • ${escapeHtml(payload.category)}</td></tr>
          <tr><td style="padding: 8px 12px; color: #64748B;">Expiry Date</td><td style="padding: 8px 12px; font-weight: 600;">${escapeHtml(payload.expiryDate || 'N/A')}</td></tr>
        </table>
      </div>
      <div style="padding: 14px 24px; background: #F8FAFC; font-size: 12px; color: #64748B;">
        Sent automatically by DocuAlert. Renew your document and update its expiry date in your vault.
      </div>
    </div>
  `;
}

// What: Sends alert email via Nodemailer. Never throws so other alert channels still save.
async function sendEmailAlert({ to, title, message, payload, transporter }) {
  if (!to) {
    return { status: 'skipped', to: '', detail: 'No recipient email configured in Settings.' };
  }

  const mailer = transporter || createEmailTransporter();
  if (!mailer) {
    return {
      status: 'skipped',
      to,
      detail: 'Email SMTP not configured (set EMAIL_USER and EMAIL_PASS in .env).',
    };
  }

  const fromAddress = (process.env.EMAIL_USER || 'noreply@docualert.app').trim();

  try {
    const mailPromise = mailer.sendMail({
      from: `DocuAlert Reminders <${fromAddress}>`,
      to,
      subject: `[DocuAlert - ${payload.priority}] ${title}`,
      text: `${title}\n\n${message}\n\nExpiry Date: ${payload.expiryDate || 'N/A'}\nPriority: ${payload.priority}`,
      html: buildEmailHtml(title, message, payload),
    });

    const info = await runWithTimeout(
      mailPromise,
      NETWORK_TIMEOUT_MS,
      'Email SMTP connection timed out.'
    );

    return {
      status: 'sent',
      to,
      messageId: info && info.messageId ? info.messageId : null,
      sentAt: new Date().toISOString(),
      detail: 'Email reminder dispatched.',
    };
  } catch (err) {
    console.warn('[DocuAlert Email Warning]:', err.message);
    return { status: 'failed', to, detail: `Email dispatch failed: ${err.message}` };
  }
}

// What: Sends High-Priority SMS via Twilio when configured, or logs honestly in Demo Audit Mode.
async function sendHighPrioritySms({ to, smsText, smsSender }) {
  const provider = (process.env.SMS_PROVIDER || 'demo').trim().toLowerCase();
  const apiKey = (process.env.SMS_API_KEY || '').trim();
  const accountSid = (process.env.SMS_ACCOUNT_SID || '').trim();
  const fromNumber = (process.env.SMS_FROM_NUMBER || '').trim();

  if (typeof smsSender === 'function') {
    try {
      const customResult = await smsSender({ to, smsText });
      return {
        status: 'sent',
        provider: 'custom-injected',
        to: to || '',
        payload: smsText,
        sentAt: new Date().toISOString(),
        detail: customResult?.detail || 'SMS dispatched.',
      };
    } catch (err) {
      return {
        status: 'failed',
        provider: 'custom-injected',
        to: to || '',
        payload: smsText,
        detail: `SMS dispatch failed: ${err.message}`,
      };
    }
  }

  // Live Twilio delivery only runs when real Twilio credentials are set in .env
  if (provider === 'twilio' && accountSid && apiKey && fromNumber && to) {
    try {
      const endpoint = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Messages.json`;
      const authHeader = Buffer.from(`${accountSid}:${apiKey}`).toString('base64');

      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${authHeader}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({ To: to, From: fromNumber, Body: smsText }),
        signal: AbortSignal.timeout(7000),
      });

      if (!response.ok) {
        const errText = await response.text();
        throw new Error(`Twilio HTTP ${response.status}: ${errText.slice(0, 120)}`);
      }

      const data = await response.json();
      return {
        status: 'sent',
        provider: 'twilio',
        to,
        payload: smsText,
        sid: data.sid || null,
        sentAt: new Date().toISOString(),
        detail: 'High-priority SMS sent via Twilio.',
      };
    } catch (err) {
      console.warn('[DocuAlert SMS Warning]:', err.message);
      return { status: 'failed', provider: 'twilio', to, payload: smsText, detail: `Twilio SMS failed: ${err.message}` };
    }
  }

  // Honest simulated/audit mode when Twilio API credentials are absent
  return {
    status: 'demo_logged',
    provider: provider || 'demo',
    to: to || '(mobile number not configured)',
    payload: smsText,
    loggedAt: new Date().toISOString(),
    detail: to
      ? 'High-priority SMS queued & recorded in Demo Audit Log (add SMS_API_KEY + SMS_PROVIDER=twilio for live carrier delivery).'
      : 'High-priority SMS ready — add your mobile number in Settings and SMS_API_KEY in .env for live carrier delivery.',
  };
}

// What: Runs all enabled channels (In-App, Desktop queue, Email, SMS) for an alert and saves it.
async function dispatchExpiryNotification(payload, options = {}) {
  const user = options.user || (await readStore('user'));
  const priority = payload.priority || 'Medium';
  const rule = PRIORITY_RULES[priority] || PRIORITY_RULES.Medium;
  const userPrefs = user.notifications || {};
  const now = new Date().toISOString();

  const { title, message, smsText } = buildAlertMessages({
    documentName: payload.documentName,
    documentType: payload.documentType || 'Document',
    category: payload.category || 'Other',
    priority,
    expiryDate: payload.expiryDate,
    daysRemaining: payload.daysRemaining,
  });

  const shouldEmail = Boolean(rule.channels.email) && userPrefs.email !== false;
  const shouldSms = Boolean(rule.channels.sms) && userPrefs.sms !== false;
  const shouldDesktop = Boolean(rule.channels.desktop) && userPrefs.desktop !== false;

  const emailPromise = shouldEmail
    ? sendEmailAlert({
        to: user.email || '',
        title,
        message,
        payload: { ...payload, priority },
        transporter: options.transporter,
      })
    : Promise.resolve({
        status: 'not_applicable',
        to: '',
        detail: `Email alerts are enabled for High & Medium priority (current: ${priority}).`,
      });

  const smsPromise = shouldSms
    ? sendHighPrioritySms({ to: user.mobile || '', smsText, smsSender: options.smsSender })
    : Promise.resolve({
        status: 'not_applicable',
        provider: 'none',
        to: '',
        payload: '',
        detail: `SMS alerts are reserved for High-priority documents (current: ${priority}).`,
      });

  // Run Email and SMS in parallel so total wait time never doubles
  const [emailResult, smsResult] = await Promise.all([emailPromise, smsPromise]);

  const record = {
    id: crypto.randomUUID(),
    userId: payload.userId || (user && user.id) || null,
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
    channels: {
      inApp: { status: 'sent', sentAt: now },
      desktop: { status: shouldDesktop ? 'queued' : 'disabled' },
      email: emailResult,
      sms: smsResult,
    },
    createdAt: now,
  };

  await updateStore('notifications', (list) => [record, ...list].slice(0, MAX_STORED_NOTIFICATIONS));
  return record;
}

// What: Lists notifications filtered by user, unread flag, or priority + unread/SMS counts.
async function listNotifications(filters = {}) {
  const rawAll = await readStore('notifications');
  const userList = [];
  let unreadCount = 0;
  let smsAuditCount = 0;

  for (const item of rawAll) {
    if (filters.userId && item.userId !== filters.userId) continue;
    userList.push(item);
    if (!item.read) unreadCount += 1;
    if (item.channels && item.channels.sms && (item.channels.sms.status === 'sent' || item.channels.sms.status === 'demo_logged')) {
      smsAuditCount += 1;
    }
  }

  const filtered = [];
  for (const item of userList) {
    if ((filters.unreadOnly === true || filters.unreadOnly === 'true') && item.read) continue;
    if (filters.priority && filters.priority !== 'All') {
      if (String(item.priority || '').toLowerCase() !== String(filters.priority).toLowerCase()) {
        continue;
      }
    }
    filtered.push(item);
  }

  return { notifications: filtered, unreadCount, smsAuditCount };
}

// What: Marks one notification as read for the signed-in user.
async function markNotificationRead(id, userId) {
  let updatedItem = null;

  await updateStore('notifications', (list) =>
    list.map((item) => {
      if (item.id === id && (!userId || item.userId === userId)) {
        updatedItem = { ...item, read: true };
        return updatedItem;
      }
      return item;
    })
  );

  if (!updatedItem) {
    throw new AppError(404, 'NOTIFICATION_NOT_FOUND', 'Notification not found.');
  }
  return updatedItem;
}

// What: Marks all unread notifications as read for the signed-in user.
async function markAllNotificationsRead(userId) {
  let markedRead = 0;

  await updateStore('notifications', (list) =>
    list.map((item) => {
      if (!item.read && (!userId || item.userId === userId)) {
        markedRead += 1;
        return { ...item, read: true };
      }
      return item;
    })
  );

  return { markedRead };
}

// What: Returns notifications queued for native Electron OS popups and marks them delivered.
async function consumeDesktopPendingNotifications() {
  const pending = [];
  const now = new Date().toISOString();

  await updateStore('notifications', (list) =>
    list.map((item) => {
      if (!item.desktopPending) return item;

      pending.push({
        id: item.id,
        documentId: item.documentId,
        title: item.title,
        message: item.message,
        priority: item.priority,
        expiryDate: item.expiryDate,
        createdAt: item.createdAt,
      });

      return {
        ...item,
        desktopPending: false,
        channels: {
          ...item.channels,
          desktop: { status: 'delivered', deliveredAt: now },
        },
      };
    })
  );

  return pending;
}

// What: Sends a sample High-Priority notification so the owner can test Email, SMS, In-App, and Desktop alerts.
async function sendTestNotification(options = {}) {
  const user = options.user || (await readStore('user'));
  const testDate = new Date();
  testDate.setDate(testDate.getDate() + 7);
  const expiryDate = testDate.toISOString().slice(0, 10);

  return dispatchExpiryNotification(
    {
      userId: user.id || null,
      documentId: null,
      reminderId: null,
      documentName: 'Test Passport Alert',
      documentType: 'Passport',
      category: 'Travel',
      priority: 'High',
      expiryDate,
      daysRemaining: 7,
      status: 'Test',
      milestone: 'test',
      customTitle: 'DocuAlert Test Notification',
      customMessage: `Notification test for ${user.name || 'Owner'}. In-App, Desktop, Email (${user.email || 'not set'}), and High-Priority SMS (${user.mobile || 'not set'}) channels checked.`,
    },
    { user, transporter: options.transporter, smsSender: options.smsSender }
  );
}

module.exports = {
  buildAlertMessages,
  dispatchExpiryNotification,
  listNotifications,
  markNotificationRead,
  markAllNotificationsRead,
  consumeDesktopPendingNotifications,
  sendTestNotification,
};
