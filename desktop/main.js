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
const DESKTOP_POLL_INTERVAL_MS = 30 * 1000; // 30 seconds
const ICON_PATH = resolveDesktopAsset('icon.png');
const WINDOW_ICON_PATH = resolveDesktopAsset(
  process.platform === 'win32' ? 'icon.ico' : 'icon.png'
);

let mainWindow = null;
let tray = null;
let embeddedServer = null;
let activeBaseUrl = '';
let pollTimer = null;
let isQuitting = false;
let shownTrayHint = false;

// Ensure Windows displays app name & icon cleanly on native Toast notifications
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

/**
 * Starts the embedded Express backend on a free localhost port, or uses DOCUALERT_REMOTE_URL.
 */
async function startOrConnectBackend() {
  const remoteUrl = (process.env.DOCUALERT_REMOTE_URL || '').trim();
  if (remoteUrl) {
    activeBaseUrl = remoteUrl.replace(/\/+$/, '');
    return activeBaseUrl;
  }

  const { startServer } = require('../server');
  embeddedServer = await startServer(0);
  const address = embeddedServer.address();
  const port = address && typeof address === 'object' ? address.port : 3000;
  activeBaseUrl = `http://127.0.0.1:${port}`;

  // Wait briefly for /api/health readiness
  await waitForBackendHealth(activeBaseUrl);
  return activeBaseUrl;
}

async function waitForBackendHealth(baseUrl, retries = 15) {
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) return true;
    } catch (_) {
      // Retry until ready
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('DocuAlert embedded backend did not respond to /api/health.');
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
  if (!activeBaseUrl) return;
  try {
    const res = await fetch(`${activeBaseUrl}/api/notifications/desktop-pending`);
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
  try {
    const res = await fetch(`${activeBaseUrl}/api/reminders/run-check`, {
      method: 'POST',
    });
    const payload = await res.json();
    await pollDesktopNotifications();
    return payload && payload.data ? payload.data : null;
  } catch (err) {
    console.error('[DocuAlert Desktop] Reminder check failed:', err.message);
    return null;
  }
}

function createTray() {
  if (tray) return;

  const traySource = fs.existsSync(ICON_PATH) ? ICON_PATH : WINDOW_ICON_PATH;
  const trayIcon = fs.existsSync(traySource)
    ? nativeImage.createFromPath(traySource).resize({ width: 16, height: 16 })
    : nativeImage.createEmpty();

  tray = new Tray(trayIcon);
  tray.setToolTip('DocuAlert — Document Expiry Manager');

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
          body: 'Native OS expiry reminders are working even when DocuAlert is minimized to the tray.',
          targetPage: 'index.html',
        });
      },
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

  mainWindow.loadURL(`${activeBaseUrl}/index.html`);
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
    platform: process.platform,
  }));
}

function cleanupResources() {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  if (embeddedServer) {
    try {
      embeddedServer.close();
    } catch (_) {
      // Ignore close error on shutdown
    }
    embeddedServer = null;
  }
}

app.whenReady().then(async () => {
  try {
    configureRuntimeEnvironment();
    await startOrConnectBackend();
    registerIpcHandlers();
    createTray();
    createMainWindow();

    // Automated smoke test hook for verification without blocking UI
    if (process.env.DOCUALERT_ELECTRON_SMOKE === '1') {
      mainWindow.webContents.once('did-finish-load', async () => {
        try {
          const title = mainWindow.getTitle();
          const healthRes = await fetch(`${activeBaseUrl}/api/health`);
          const health = await healthRes.json();
          const logoRes = await fetch(`${activeBaseUrl}/assets/logo.svg`);
          const smokeSummary = {
            title,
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
      return;
    }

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
  // Keep alive in System Tray unless explicitly quitting
  if (isQuitting || process.platform === 'darwin') {
    cleanupResources();
  }
});
