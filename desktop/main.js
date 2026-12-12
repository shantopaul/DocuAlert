/**
 * DocuAlert Electron Desktop App (Cloud Wrapper)
 * Opens the live web vault (https://docualert.shantopaul.com) in a secure desktop window.
 */
'use strict';

const path = require('path');
const fs = require('fs');
const { app, BrowserWindow, shell } = require('electron');

const CLOUD_URL = (process.env.DOCUALERT_REMOTE_URL || 'https://docualert.shantopaul.com').trim().replace(/\/+$/, '');
const ICON_PATH = path.join(
  app.isPackaged ? path.join(process.resourcesPath || '', 'app.asar.unpacked', 'desktop', 'assets') : path.join(__dirname, 'assets'),
  process.platform === 'win32' ? 'icon.ico' : process.platform === 'darwin' ? 'icon-mac.png' : 'icon.png'
);

let mainWindow = null;

if (process.platform === 'win32') app.setAppUserModelId('com.docualert.app');
if (!app.requestSingleInstanceLock()) app.quit();

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1240,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    title: 'DocuAlert — Document Expiry Manager',
    icon: fs.existsSync(ICON_PATH) ? ICON_PATH : undefined,
    autoHideMenuBar: true,
    show: process.env.DOCUALERT_ELECTRON_SMOKE !== '1',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(CLOUD_URL)) return { action: 'allow' };
    shell.openExternal(url);
    return { action: 'deny' };
  });

  if (process.env.DOCUALERT_ELECTRON_SMOKE === '1') {
    mainWindow.webContents.once('did-finish-load', () => {
      const line = `ELECTRON_SMOKE_OK ${JSON.stringify({ title: mainWindow.getTitle(), url: CLOUD_URL, iconExists: fs.existsSync(ICON_PATH), isPackaged: app.isPackaged })}`;
      console.log(line);
      if (process.env.DOCUALERT_SMOKE_OUT) fs.writeFileSync(process.env.DOCUALERT_SMOKE_OUT, `${line}\n`, 'utf8');
      app.quit();
    });
  }

  mainWindow.loadURL(`${CLOUD_URL}/index.html`).catch((err) => {
    if (err?.code !== 'ERR_ABORTED' && err?.errno !== -3) console.error('[DocuAlert Desktop]:', err.message);
  });
}

app.on('second-instance', () => { if (mainWindow) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.focus(); } });
app.whenReady().then(createWindow);
app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
