'use strict';

const { contextBridge, ipcRenderer } = require('electron');

/**
 * Minimal, hardened contextBridge API exposed to the DocuAlert renderer window.
 * Keeps contextIsolation: true and nodeIntegration: false at all times.
 */
contextBridge.exposeInMainWorld('docuAlertDesktop', Object.freeze({
  isDesktop: true,
  platform: process.platform,
  checkRemindersNow: () => ipcRenderer.invoke('docualert:run-reminder-check'),
  showNativeTestNotification: () =>
    ipcRenderer.invoke('docualert:test-native-notification'),
  getAppInfo: () => ipcRenderer.invoke('docualert:get-app-info'),
  switchMode: (mode) => ipcRenderer.invoke('docualert:switch-mode', mode),
  retryConnect: () => ipcRenderer.invoke('docualert:retry-connect'),
  setSessionToken: (token) =>
    ipcRenderer.send('docualert:set-session-token', String(token || '')),
}));
