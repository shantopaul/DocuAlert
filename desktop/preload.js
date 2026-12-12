'use strict';

const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('docuAlertDesktop', Object.freeze({
  isDesktop: true,
  platform: process.platform,
}));
