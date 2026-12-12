/**
 * DocuAlert Electron Desktop Main Process
 * Launches a desktop window (in Cloud or embedded Local Server mode), keeps a System Tray icon,
 * and polls for pending native Windows OS expiry notifications.
 */
'use strict';

const path = require('path');
const fs = require('fs');
const { app, BrowserWindow, Tray, Menu, Notification, nativeImage, ipcMain, shell } = require('electron');

const APP_ID = 'com.docualert.app';
const LIVE_CLOUD_URL = 'https://docualert.shantopaul.com';
const POLL_INTERVAL_MS = 30 * 1000;

function resolveDesktopAsset(filename) {
  const unpacked = path.join(process.resourcesPath || '', 'app.asar.unpacked', 'desktop', 'assets', filename);
  return app.isPackaged && fs.existsSync(unpacked) ? unpacked : path.join(__dirname, 'assets', filename);
}

const ICON_PATH = resolveDesktopAsset('icon.png');
const WINDOW_ICON_PATH = resolveDesktopAsset(process.platform === 'win32' ? 'icon.ico' : 'icon.png');

let mainWindow = null;
let tray = null;
let embeddedServer = null;
let activeBaseUrl = '';
let activeMode = 'local';
let sessionToken = '';
let pollTimer = null;
let isQuitting = false;
let shownTrayHint = false;

if (process.platform === 'win32') app.setAppUserModelId(APP_ID);

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => showAndFocusWindow());
}

function getPrefsPath() {
  return path.join(app.getPath('userData'), 'desktop-prefs.json');
}

function readDesktopPrefs() {
  try {
    const p = getPrefsPath();
    return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) || {} : {};
  } catch (_) {
    return {};
  }
}

function writeDesktopPrefs(nextPrefs) {
  try {
    const p = getPrefsPath();
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, JSON.stringify(nextPrefs, null, 2), 'utf8');
  } catch (_) {
    // Non-blocking prefs persistence error
  }
}

function configureRuntimeEnvironment() {
  const dotenv = require('dotenv');
  if (app.isPackaged) {
    const userDataDir = app.getPath('userData');
    const userEnv = path.join(userDataDir, '.env');
    if (fs.existsSync(userEnv)) dotenv.config({ path: userEnv });
    if (!process.env.DOCUALERT_DATA_DIR) process.env.DOCUALERT_DATA_DIR = path.join(userDataDir, 'data');
  } else {
    const rootEnv = path.join(__dirname, '..', '.env');
    if (fs.existsSync(rootEnv)) dotenv.config({ path: rootEnv });
  }
}

function resolveDesiredMode() {
  if ((process.env.DOCUALERT_REMOTE_URL || '').trim()) return 'custom-remote';
  if (process.env.DOCUALERT_ELECTRON_SMOKE === '1') {
    return process.env.DOCUALERT_SMOKE_MODE === 'cloud' ? 'cloud' : 'local';
  }
  const prefs = readDesktopPrefs();
  if (prefs.mode === 'cloud' || prefs.mode === 'local') return prefs.mode;
  const hasLocalEnv = Boolean((process.env.ENCRYPTION_KEY || '').trim() && (process.env.R2_BUCKET_NAME || '').trim());
  return app.isPackaged && !hasLocalEnv ? 'cloud' : 'local';
}

function stopEmbeddedServer() {
  if (!embeddedServer) return;
  try {
    embeddedServer.close();
  } catch (_) {}
  embeddedServer = null;
}

async function waitForBackendHealth(baseUrl, retries = 15, delayMs = 200) {
  for (let i = 0; i < retries; i += 1) {
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) return true;
    } catch (_) {}
    await new Promise((r) => setTimeout(r, delayMs));
  }
  throw new Error(`DocuAlert server at ${baseUrl} did not respond to /api/health.`);
}

async function startOrConnectBackend(requestedMode) {
  activeMode = requestedMode || resolveDesiredMode();

  if (activeMode === 'custom-remote') {
    stopEmbeddedServer();
    activeBaseUrl = process.env.DOCUALERT_REMOTE_URL.trim().replace(/\/+$/, '');
    await waitForBackendHealth(activeBaseUrl, 12, 500);
    return activeBaseUrl;
  }
  if (activeMode === 'cloud') {
    stopEmbeddedServer();
    activeBaseUrl = LIVE_CLOUD_URL;
    await waitForBackendHealth(activeBaseUrl, process.env.DOCUALERT_ELECTRON_SMOKE === '1' ? 6 : 24, 1500);
    return activeBaseUrl;
  }

  if (!embeddedServer) {
    const { startServer } = require('../server');
    embeddedServer = await startServer(0);
  }
  const addr = embeddedServer.address();
  activeBaseUrl = `http://127.0.0.1:${addr && typeof addr === 'object' ? addr.port : 3000}`;
  await waitForBackendHealth(activeBaseUrl, 20, 150);
  return activeBaseUrl;
}

function buildStatusPageDataUrl({ heading, subtext, showActions = false }) {
  let logoSrc = '';
  try {
    if (fs.existsSync(ICON_PATH)) logoSrc = `data:image/png;base64,${fs.readFileSync(ICON_PATH).toString('base64')}`;
  } catch (_) {}

  const h = String(heading || '').replace(/</g, '&lt;');
  const s = String(subtext || '').replace(/</g, '&lt;');
  const actions = showActions
    ? `<div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap"><button style="height:38px;padding:0 16px;border-radius:10px;border:none;font-weight:600;cursor:pointer;background:#10b981;color:#042016" onclick="window.docuAlertDesktop?.retryConnect()">Retry Connection</button><button style="height:38px;padding:0 16px;border-radius:10px;border:1px solid rgba(255,255,255,.25);font-weight:600;cursor:pointer;background:rgba(255,255,255,.08);color:#f8fafc" onclick="window.docuAlertDesktop?.switchMode('local')">Use Local Offline Vault</button></div>`
    : '';

  const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>DocuAlert Desktop</title></head>
  <body style="margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;font-family:'Segoe UI',sans-serif;color:#f8fafc;background:linear-gradient(135deg,#071929,#0f3d5e 55%,#0b4f52)">
    <div style="width:min(420px,100%);padding:28px;border-radius:16px;text-align:center;background:rgba(16,27,45,.9);border:1px solid rgba(56,189,248,.25)">
      ${logoSrc ? `<img src="${logoSrc}" alt="DocuAlert Logo" style="width:60px;height:60px;border-radius:14px;margin-bottom:14px" />` : ''}
      <h1 style="font-size:1.2rem;margin:0 0 8px">${h}</h1>
      <p style="font-size:.9rem;color:#cbd5e1;line-height:1.5;margin:0 0 18px">${s}</p>${actions}
    </div></body></html>`;
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
}

function showAndFocusWindow(targetPage) {
  if (!mainWindow || mainWindow.isDestroyed()) createMainWindow();
  if (targetPage && activeBaseUrl) mainWindow.loadURL(`${activeBaseUrl}/${targetPage}`);
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function showNativeNotification({ title, body, targetPage }) {
  if (!Notification.isSupported()) return;
  const n = new Notification({
    title: title || 'DocuAlert Reminder',
    body: body || '',
    icon: fs.existsSync(ICON_PATH) ? ICON_PATH : undefined,
  });
  n.on('click', () => showAndFocusWindow(targetPage));
  n.show();
}

async function pollDesktopNotifications() {
  if (!activeBaseUrl || !sessionToken) return;
  try {
    const res = await fetch(`${activeBaseUrl}/api/notifications/desktop-pending`, {
      headers: { Authorization: `Bearer ${sessionToken}` },
    });
    if (!res.ok) return;
    const payload = await res.json();
    for (const item of payload?.data || []) {
      showNativeNotification({ title: `[${item.priority || 'Alert'}] ${item.title}`, body: item.message, targetPage: 'reminders.html' });
    }
  } catch (_) {}
}

async function triggerManualReminderCheck() {
  if (!activeBaseUrl) return null;
  if (!sessionToken) {
    showNativeNotification({ title: 'DocuAlert — Sign In Required', body: 'Open DocuAlert and sign in to run expiry checks.', targetPage: 'login.html' });
    return null;
  }
  try {
    const res = await fetch(`${activeBaseUrl}/api/reminders/run-check`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${sessionToken}` },
    });
    const payload = await res.json();
    await pollDesktopNotifications();
    return payload?.data || null;
  } catch (err) {
    console.error('[DocuAlert Desktop] Reminder check failed:', err.message);
    return null;
  }
}

function rebuildTrayMenu() {
  if (!tray) return;
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open DocuAlert', click: () => showAndFocusWindow() },
    {
      label: 'Check Expiries Now',
      click: async () => {
        const res = await triggerManualReminderCheck();
        if (res && res.alertsTriggered === 0) {
          showNativeNotification({ title: 'DocuAlert — All Caught Up', body: `Checked ${res.totalActiveReminders} active reminder(s). No new deadlines due right now.` });
        }
      },
    },
    {
      label: 'Send Test Desktop Notification',
      click: () => showNativeNotification({ title: 'DocuAlert Desktop Alerts Active', body: 'Native OS expiry reminders work even while DocuAlert runs in your System Tray.', targetPage: 'index.html' }),
    },
    {
      label: 'Vault Connection Mode',
      submenu: [
        { label: 'Live Cloud Vault (docualert.shantopaul.com)', type: 'radio', checked: activeMode === 'cloud', click: () => switchConnectionMode('cloud') },
        { label: 'Local Embedded Server', type: 'radio', checked: activeMode === 'local', click: () => switchConnectionMode('local') },
      ],
    },
    { label: 'Open Live Web App in Browser', click: () => shell.openExternal(activeBaseUrl || LIVE_CLOUD_URL) },
    { type: 'separator' },
    { label: 'Quit DocuAlert', click: () => { isQuitting = true; app.quit(); } },
  ]));
}

function createTray() {
  if (tray) return;
  const src = fs.existsSync(ICON_PATH) ? ICON_PATH : WINDOW_ICON_PATH;
  const icon = fs.existsSync(src) ? nativeImage.createFromPath(src).resize({ width: 16, height: 16 }) : nativeImage.createEmpty();
  tray = new Tray(icon);
  tray.setToolTip('DocuAlert — Document Expiry Manager');
  rebuildTrayMenu();
  tray.on('click', () => showAndFocusWindow());
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1240,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    title: 'DocuAlert — Document Expiry Manager',
    icon: fs.existsSync(WINDOW_ICON_PATH) ? WINDOW_ICON_PATH : ICON_PATH,
    autoHideMenuBar: true,
    show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (activeBaseUrl && url.startsWith(activeBaseUrl)) return { action: 'allow' };
    shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.once('ready-to-show', () => {
    if (process.env.DOCUALERT_ELECTRON_SMOKE !== '1') mainWindow.show();
  });

  mainWindow.on('close', (event) => {
    if (!isQuitting && process.env.DOCUALERT_ELECTRON_SMOKE !== '1') {
      event.preventDefault();
      mainWindow.hide();
      if (!shownTrayHint) {
        shownTrayHint = true;
        showNativeNotification({ title: 'DocuAlert Running in Background', body: 'DocuAlert minimized to the System Tray to keep monitoring document expiry reminders.' });
      }
    }
  });
}

async function safeLoadUrl(url) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  try {
    await mainWindow.loadURL(url);
  } catch (err) {
    if (err && (err.code === 'ERR_ABORTED' || err.errno === -3)) return;
    throw err;
  }
}

async function connectAndLoad(modeOverride) {
  const mode = modeOverride || resolveDesiredMode();
  if (mainWindow && !mainWindow.isDestroyed() && process.env.DOCUALERT_ELECTRON_SMOKE !== '1') {
    const label = mode === 'cloud'
      ? 'Connecting to DocuAlert Live Cloud Vault (https://docualert.shantopaul.com)...'
      : 'Starting local encrypted DocuAlert Vault...';
    await safeLoadUrl(buildStatusPageDataUrl({ heading: 'Opening DocuAlert', subtext: label }));
  }

  try {
    await startOrConnectBackend(mode);
    rebuildTrayMenu();
    await safeLoadUrl(`${activeBaseUrl}/index.html`);
    return true;
  } catch (err) {
    console.error('[DocuAlert Desktop Connection]:', err.message);
    if (mainWindow && !mainWindow.isDestroyed() && process.env.DOCUALERT_ELECTRON_SMOKE !== '1') {
      await safeLoadUrl(buildStatusPageDataUrl({
        heading: 'Unable to Reach Vault Server',
        subtext: `${err.message} Check your internet connection or switch to Local Offline mode.`,
        showActions: true,
      }));
      return false;
    }
    throw err;
  }
}

async function switchConnectionMode(nextMode) {
  const mode = nextMode === 'cloud' ? 'cloud' : 'local';
  writeDesktopPrefs({ ...readDesktopPrefs(), mode });
  sessionToken = '';
  return connectAndLoad(mode);
}

function registerIpcHandlers() {
  ipcMain.handle('docualert:run-reminder-check', () => triggerManualReminderCheck());
  ipcMain.handle('docualert:test-native-notification', () => {
    showNativeNotification({ title: 'DocuAlert Native Notification Test', body: 'Desktop expiry notifications are enabled and ready.', targetPage: 'index.html' });
    return { sent: true };
  });
  ipcMain.handle('docualert:get-app-info', () => ({
    version: app.getVersion(), isPackaged: app.isPackaged, apiBaseUrl: activeBaseUrl, mode: activeMode, platform: process.platform,
  }));
  ipcMain.handle('docualert:switch-mode', (_e, mode) => switchConnectionMode(mode));
  ipcMain.handle('docualert:retry-connect', () => connectAndLoad(activeMode));
  ipcMain.on('docualert:set-session-token', (_e, token) => {
    sessionToken = typeof token === 'string' ? token.trim() : '';
  });
}

function cleanupResources() {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  stopEmbeddedServer();
}

app.whenReady().then(async () => {
  try {
    configureRuntimeEnvironment();
    registerIpcHandlers();
    createTray();
    createMainWindow();

    if (process.env.DOCUALERT_ELECTRON_SMOKE === '1') {
      mainWindow.webContents.once('did-finish-load', async () => {
        try {
          const healthRes = await fetch(`${activeBaseUrl}/api/health`);
          const health = await healthRes.json();
          const logoRes = await fetch(`${activeBaseUrl}/assets/logo.svg`);
          const line = `ELECTRON_SMOKE_OK ${JSON.stringify({
            title: mainWindow.getTitle(), mode: activeMode, baseUrl: activeBaseUrl,
            healthStatus: health?.data?.status, logoStatus: logoRes.status,
            iconExists: fs.existsSync(WINDOW_ICON_PATH), pngIconExists: fs.existsSync(ICON_PATH), isPackaged: app.isPackaged,
          })}`;
          console.log(line);
          if (process.env.DOCUALERT_SMOKE_OUT) fs.writeFileSync(process.env.DOCUALERT_SMOKE_OUT, `${line}\n`, 'utf8');
          isQuitting = true;
          app.quit();
        } catch (err) {
          console.error('ELECTRON_SMOKE_FAILED', err);
          if (process.env.DOCUALERT_SMOKE_OUT) fs.writeFileSync(process.env.DOCUALERT_SMOKE_OUT, `ELECTRON_SMOKE_FAILED ${err.message}\n`, 'utf8');
          process.exit(1);
        }
      });
    }

    await connectAndLoad();
    if (process.env.DOCUALERT_ELECTRON_SMOKE !== '1') {
      await pollDesktopNotifications();
      pollTimer = setInterval(pollDesktopNotifications, POLL_INTERVAL_MS);
    }
  } catch (err) {
    console.error('[DocuAlert Desktop Fatal]:', err);
    isQuitting = true;
    app.quit();
  }
});

app.on('activate', () => showAndFocusWindow());
app.on('before-quit', () => { isQuitting = true; cleanupResources(); });
app.on('window-all-closed', () => { if (isQuitting || process.platform === 'darwin') cleanupResources(); });
