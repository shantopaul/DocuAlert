'use strict';

const path = require('path');
const fs = require('fs');
const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  Notification,
  nativeImage,
  ipcMain,
  shell,
} = require('electron');

function resolveDesktopAsset(filename) {
  const unpacked = path.join(
    process.resourcesPath || '',
    'app.asar.unpacked',
    'desktop',
    'assets',
    filename
  );
  if (app.isPackaged && fs.existsSync(unpacked)) {
    return unpacked;
  }
  return path.join(__dirname, 'assets', filename);
}

const APP_ID = 'com.docualert.app';
const LIVE_CLOUD_URL = 'https://docualert.shantopaul.com';
const DESKTOP_POLL_INTERVAL_MS = 30 * 1000; // 30 seconds
const ICON_PATH = resolveDesktopAsset('icon.png');
const WINDOW_ICON_PATH = resolveDesktopAsset(
  process.platform === 'win32' ? 'icon.ico' : 'icon-mac.png'
);

let mainWindow = null;
let tray = null;
let embeddedServer = null;
let activeBaseUrl = '';
let activeMode = 'local';
let sessionToken = '';
let pollTimer = null;
let isQuitting = false;
let shownTrayHint = false;

// Ensure Windows displays app name & icon cleanly on native Toast notifications and taskbar
if (process.platform === 'win32') {
  app.setAppUserModelId(APP_ID);
}

// Enforce single running desktop instance so background reminders never duplicate
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    showAndFocusWindow();
  });
}

function getPrefsPath() {
  return path.join(app.getPath('userData'), 'desktop-prefs.json');
}

function readDesktopPrefs() {
  try {
    const p = getPrefsPath();
    if (!fs.existsSync(p)) return {};
    return JSON.parse(fs.readFileSync(p, 'utf8')) || {};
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

function hasLocalVaultEnv() {
  return Boolean(
    (process.env.ENCRYPTION_KEY || '').trim() &&
      (process.env.R2_BUCKET_NAME || '').trim()
  );
}

/**
 * Loads environment variables and configures writable userData storage when packaged.
 */
function configureRuntimeEnvironment() {
  const dotenv = require('dotenv');

  if (app.isPackaged) {
    const userDataDir = app.getPath('userData');
    const userDataEnv = path.join(userDataDir, '.env');
    if (fs.existsSync(userDataEnv)) {
      dotenv.config({ path: userDataEnv });
    }
    if (!process.env.DOCUALERT_DATA_DIR) {
      process.env.DOCUALERT_DATA_DIR = path.join(userDataDir, 'data');
    }
  } else {
    const rootEnv = path.join(__dirname, '..', '.env');
    if (fs.existsSync(rootEnv)) {
      dotenv.config({ path: rootEnv });
    }
  }
}

function resolveDesiredMode() {
  const envRemote = (process.env.DOCUALERT_REMOTE_URL || '').trim();
  if (envRemote) return 'custom-remote';

  if (process.env.DOCUALERT_ELECTRON_SMOKE === '1') {
    return process.env.DOCUALERT_SMOKE_MODE === 'cloud' ? 'cloud' : 'local';
  }

  const prefs = readDesktopPrefs();
  if (prefs.mode === 'cloud' || prefs.mode === 'local') {
    return prefs.mode;
  }

  // Packaged Windows setup installs default to the live working Cloud Vault unless local .env exists
  if (app.isPackaged && !hasLocalVaultEnv()) {
    return 'cloud';
  }

  return 'local';
}

function stopEmbeddedServer() {
  if (embeddedServer) {
    try {
      embeddedServer.close();
    } catch (_) {
      // Ignore close error
    }
    embeddedServer = null;
  }
}

async function waitForBackendHealth(baseUrl, retries = 15, delayMs = 200) {
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) return true;
    } catch (_) {
      // Retry until ready
    }
    await new Promise((r) => setTimeout(r, delayMs));
  }
  throw new Error(`DocuAlert server at ${baseUrl} did not respond to /api/health.`);
}

/**
 * Starts the embedded Express backend on a free localhost port, or connects to Cloud / DOCUALERT_REMOTE_URL.
 */
async function startOrConnectBackend(requestedMode) {
  const mode = requestedMode || resolveDesiredMode();
  activeMode = mode;

  if (mode === 'custom-remote') {
    stopEmbeddedServer();
    activeBaseUrl = (process.env.DOCUALERT_REMOTE_URL || '')
      .trim()
      .replace(/\/+$/, '');
    await waitForBackendHealth(activeBaseUrl, 12, 500);
    return activeBaseUrl;
  }

  if (mode === 'cloud') {
    stopEmbeddedServer();
    activeBaseUrl = LIVE_CLOUD_URL;
    const maxRetries = process.env.DOCUALERT_ELECTRON_SMOKE === '1' ? 6 : 24;
    await waitForBackendHealth(activeBaseUrl, maxRetries, 1500);
    return activeBaseUrl;
  }

  // Local embedded Express server mode
  if (!embeddedServer) {
    const { startServer } = require('../server');
    embeddedServer = await startServer(0);
  }
  const address = embeddedServer.address();
  const port = address && typeof address === 'object' ? address.port : 3000;
  activeBaseUrl = `http://127.0.0.1:${port}`;
  await waitForBackendHealth(activeBaseUrl, 20, 150);
  return activeBaseUrl;
}

function getLogoDataUri() {
  try {
    if (fs.existsSync(ICON_PATH)) {
      const b64 = fs.readFileSync(ICON_PATH).toString('base64');
      return `data:image/png;base64,${b64}`;
    }
  } catch (_) {
    // Fallback gracefully
  }
  return '';
}

function buildStatusPageDataUrl({ heading, subtext, showActions = false }) {
  const logoSrc = getLogoDataUri();
  const safeHeading = String(heading || '').replace(/</g, '&lt;');
  const safeSubtext = String(subtext || '').replace(/</g, '&lt;');
  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><title>DocuAlert Desktop</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; font-family: "Segoe UI", system-ui, sans-serif; }
  body { min-height: 100vh; display: grid; place-items: center; padding: 24px; color: #f8fafc;
    background: radial-gradient(circle at 80% 15%, rgba(16,185,129,.22), transparent 45%), linear-gradient(135deg, #071929 0%, #0f3d5e 55%, #0b4f52 100%); }
  .card { width: min(440px, 100%); padding: 30px; border-radius: 18px; text-align: center;
    background: rgba(16, 27, 45, 0.88); border: 1px solid rgba(56, 189, 248, 0.25); box-shadow: 0 24px 48px rgba(0,0,0,0.45); }
  img { width: 64px; height: 64px; border-radius: 16px; margin-bottom: 16px; }
  h1 { font-size: 1.25rem; margin-bottom: 8px; }
  p { font-size: 0.9rem; color: #cbd5e1; line-height: 1.5; margin-bottom: 20px; }
  .actions { display: flex; gap: 10px; justify-content: center; flex-wrap: wrap; }
  button { height: 40px; padding: 0 16px; border-radius: 10px; border: 1px solid rgba(255,255,255,0.2);
    font-weight: 600; cursor: pointer; font-size: 0.86rem; }
  .primary { background: linear-gradient(135deg, #10b981, #38bdf8); color: #042016; border: none; }
  .ghost { background: rgba(255,255,255,0.08); color: #f8fafc; }
</style></head>
<body>
  <div class="card">
    ${logoSrc ? `<img src="${logoSrc}" alt="DocuAlert Logo" />` : ''}
    <h1>${safeHeading}</h1>
    <p>${safeSubtext}</p>
    ${
      showActions
        ? `<div class="actions">
            <button class="primary" onclick="window.docuAlertDesktop && window.docuAlertDesktop.retryConnect()">Retry Connection</button>
            <button class="ghost" onclick="window.docuAlertDesktop && window.docuAlertDesktop.switchMode('local')">Use Local Offline Vault</button>
          </div>`
        : ''
    }
  </div>
</body></html>`;
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
}

function buildAuthHeaders(extra = {}) {
  const headers = { ...extra };
  if (sessionToken) {
    headers.Authorization = `Bearer ${sessionToken}`;
  }
  return headers;
}

function showAndFocusWindow(targetPage) {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createMainWindow();
  }
  if (targetPage && activeBaseUrl) {
    mainWindow.loadURL(`${activeBaseUrl}/${targetPage}`);
  }
  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }
  mainWindow.show();
  mainWindow.focus();
}

function showNativeNotification({ title, body, targetPage }) {
  if (!Notification.isSupported()) return;

  const notification = new Notification({
    title: title || 'DocuAlert Reminder',
    body: body || '',
    icon: fs.existsSync(ICON_PATH) ? ICON_PATH : undefined,
    silent: false,
  });

  notification.on('click', () => {
    showAndFocusWindow(targetPage);
  });

  notification.show();
}

/**
 * Polls /api/notifications/desktop-pending and surfaces native OS alerts
 * even while DocuAlert is minimized to the System Tray.
 */
async function pollDesktopNotifications() {
  if (!activeBaseUrl || !sessionToken) return;
  try {
    const res = await fetch(`${activeBaseUrl}/api/notifications/desktop-pending`, {
      headers: buildAuthHeaders(),
    });
    if (!res.ok) return;
    const payload = await res.json();
    const pending = (payload && payload.data) || [];

    for (const item of pending) {
      showNativeNotification({
        title: `[${item.priority || 'Alert'}] ${item.title}`,
        body: item.message,
        targetPage: 'reminders.html',
      });
    }
  } catch (_) {
    // Non-blocking polling failure
  }
}

async function triggerManualReminderCheck() {
  if (!activeBaseUrl) return null;
  if (!sessionToken) {
    showNativeNotification({
      title: 'DocuAlert — Sign In Required',
      body: 'Open DocuAlert and sign in to run expiry checks.',
      targetPage: 'login.html',
    });
    return null;
  }

  try {
    const res = await fetch(`${activeBaseUrl}/api/reminders/run-check`, {
      method: 'POST',
      headers: buildAuthHeaders(),
    });
    const payload = await res.json();
    await pollDesktopNotifications();
    return payload && payload.data ? payload.data : null;
  } catch (err) {
    console.error('[DocuAlert Desktop] Reminder check failed:', err.message);
    return null;
  }
}

function rebuildTrayMenu() {
  if (!tray) return;

  const menu = Menu.buildFromTemplate([
    {
      label: 'Open DocuAlert',
      click: () => showAndFocusWindow(),
    },
    {
      label: 'Check Expiries Now',
      click: async () => {
        const result = await triggerManualReminderCheck();
        if (result && result.alertsTriggered === 0) {
          showNativeNotification({
            title: 'DocuAlert — All Caught Up',
            body: `Checked ${result.totalActiveReminders} active reminder(s). No new deadlines due right now.`,
          });
        }
      },
    },
    {
      label: 'Send Test Desktop Notification',
      click: () => {
        showNativeNotification({
          title: 'DocuAlert Desktop Alerts Active',
          body: 'Native OS expiry reminders work even while DocuAlert runs in your System Tray.',
          targetPage: 'index.html',
        });
      },
    },
    {
      label: 'Vault Connection Mode',
      submenu: [
        {
          label: 'Live Cloud Vault (docualert.shantopaul.com)',
          type: 'radio',
          checked: activeMode === 'cloud',
          click: () => switchConnectionMode('cloud'),
        },
        {
          label: 'Local Embedded Server',
          type: 'radio',
          checked: activeMode === 'local',
          click: () => switchConnectionMode('local'),
        },
      ],
    },
    {
      label: 'Open Live Web App in Browser',
      click: () => shell.openExternal(activeBaseUrl || LIVE_CLOUD_URL),
    },
    { type: 'separator' },
    {
      label: 'Quit DocuAlert',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(menu);
}

function createTray() {
  if (tray) return;

  const traySource = fs.existsSync(ICON_PATH) ? ICON_PATH : WINDOW_ICON_PATH;
  const trayIcon = fs.existsSync(traySource)
    ? nativeImage.createFromPath(traySource).resize({ width: 16, height: 16 })
    : nativeImage.createEmpty();

  tray = new Tray(trayIcon);
  tray.setToolTip('DocuAlert — Document Expiry Manager');
  rebuildTrayMenu();
  if (process.platform !== 'darwin') {
    tray.on('click', () => showAndFocusWindow());
  }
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
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Open external URLs in default OS browser instead of inside Electron
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (activeBaseUrl && url.startsWith(activeBaseUrl)) {
      return { action: 'allow' };
    }
    shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.once('ready-to-show', () => {
    if (process.env.DOCUALERT_ELECTRON_SMOKE !== '1') {
      mainWindow.show();
    }
  });

  // Hide to System Tray on close so expiry notifications keep running in background
  mainWindow.on('close', (event) => {
    if (!isQuitting && process.env.DOCUALERT_ELECTRON_SMOKE !== '1') {
      event.preventDefault();
      mainWindow.hide();
      if (!shownTrayHint) {
        shownTrayHint = true;
        showNativeNotification({
          title: 'DocuAlert Running in Background',
          body: 'DocuAlert minimized to the System Tray to keep monitoring document expiry reminders.',
        });
      }
    }
  });
}

async function safeLoadUrl(url) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  try {
    await mainWindow.loadURL(url);
  } catch (err) {
    // Electron throws ERR_ABORTED (-3) cleanly on client redirects (e.g. index.html -> login.html)
    if (err && (err.code === 'ERR_ABORTED' || err.errno === -3)) {
      return;
    }
    throw err;
  }
}

async function connectAndLoad(modeOverride) {
  const mode = modeOverride || resolveDesiredMode();

  if (mainWindow && !mainWindow.isDestroyed() && process.env.DOCUALERT_ELECTRON_SMOKE !== '1') {
    const label =
      mode === 'cloud'
        ? 'Connecting to DocuAlert Live Cloud Vault (https://docualert.shantopaul.com)...'
        : 'Starting local encrypted DocuAlert Vault...';
    await safeLoadUrl(
      buildStatusPageDataUrl({
        heading: 'Opening DocuAlert',
        subtext: label,
      })
    );
  }

  try {
    await startOrConnectBackend(mode);
    rebuildTrayMenu();
    await safeLoadUrl(`${activeBaseUrl}/index.html`);
    return true;
  } catch (err) {
    console.error('[DocuAlert Desktop Connection]:', err.message);
    if (mainWindow && !mainWindow.isDestroyed() && process.env.DOCUALERT_ELECTRON_SMOKE !== '1') {
      await safeLoadUrl(
        buildStatusPageDataUrl({
          heading: 'Unable to Reach Vault Server',
          subtext: `${err.message} Check your internet connection or switch to Local Offline mode.`,
          showActions: true,
        })
      );
      return false;
    }
    throw err;
  }
}

async function switchConnectionMode(nextMode) {
  const mode = nextMode === 'cloud' ? 'cloud' : 'local';
  const prefs = readDesktopPrefs();
  writeDesktopPrefs({ ...prefs, mode });
  sessionToken = '';
  return connectAndLoad(mode);
}

function registerIpcHandlers() {
  ipcMain.handle('docualert:run-reminder-check', () =>
    triggerManualReminderCheck()
  );

  ipcMain.handle('docualert:test-native-notification', () => {
    showNativeNotification({
      title: 'DocuAlert Native Notification Test',
      body: 'Desktop expiry notifications are enabled and ready.',
      targetPage: 'index.html',
    });
    return { sent: true };
  });

  ipcMain.handle('docualert:get-app-info', () => ({
    version: app.getVersion(),
    isPackaged: app.isPackaged,
    apiBaseUrl: activeBaseUrl,
    mode: activeMode,
    platform: process.platform,
  }));

  ipcMain.handle('docualert:switch-mode', (_event, mode) =>
    switchConnectionMode(mode)
  );

  ipcMain.handle('docualert:retry-connect', () =>
    connectAndLoad(activeMode)
  );

  ipcMain.on('docualert:set-session-token', (_event, token) => {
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
          const title = mainWindow.getTitle();
          const healthRes = await fetch(`${activeBaseUrl}/api/health`);
          const health = await healthRes.json();
          const logoRes = await fetch(`${activeBaseUrl}/assets/logo.svg`);
          const smokeSummary = {
            title,
            mode: activeMode,
            baseUrl: activeBaseUrl,
            healthStatus: health?.data?.status,
            logoStatus: logoRes.status,
            iconExists: fs.existsSync(WINDOW_ICON_PATH),
            pngIconExists: fs.existsSync(ICON_PATH),
            isPackaged: app.isPackaged,
          };
          const smokeLine = `ELECTRON_SMOKE_OK ${JSON.stringify(smokeSummary)}`;
          console.log(smokeLine);
          if (process.env.DOCUALERT_SMOKE_OUT) {
            fs.writeFileSync(process.env.DOCUALERT_SMOKE_OUT, `${smokeLine}\n`, 'utf8');
          }
          isQuitting = true;
          app.quit();
        } catch (err) {
          console.error('ELECTRON_SMOKE_FAILED', err);
          if (process.env.DOCUALERT_SMOKE_OUT) {
            fs.writeFileSync(
              process.env.DOCUALERT_SMOKE_OUT,
              `ELECTRON_SMOKE_FAILED ${err.message}\n`,
              'utf8'
            );
          }
          process.exit(1);
        }
      });

      await connectAndLoad();
      return;
    }

    await connectAndLoad();

    // Immediate desktop notification poll + 30s background polling
    await pollDesktopNotifications();
    pollTimer = setInterval(pollDesktopNotifications, DESKTOP_POLL_INTERVAL_MS);
  } catch (err) {
    console.error('[DocuAlert Desktop Fatal]:', err);
    isQuitting = true;
    app.quit();
  }
});

app.on('activate', () => {
  showAndFocusWindow();
});

app.on('before-quit', () => {
  isQuitting = true;
  cleanupResources();
});

app.on('window-all-closed', () => {
  // Keep alive in System Tray / macOS menu bar unless explicitly quitting
  if (isQuitting) {
    cleanupResources();
  }
});
