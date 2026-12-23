'use strict';

const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { app, BrowserWindow, ipcMain, screen, session } = require('electron');
const brand = require('../brand');
const { createSettingsStore } = require('./settings-store');

const INDEX_PATH = path.join(__dirname, '..', 'renderer', 'index.html');
const PRELOAD_PATH = path.join(__dirname, '..', 'preload', 'preload.js');
const INDEX_URL = pathToFileURL(INDEX_PATH).href;
const CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'none'",
  "media-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-src 'none'",
  "worker-src 'none'"
].join('; ');

app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('disable-component-update');
app.commandLine.appendSwitch(
  'disable-features',
  'AutofillServerCommunication,MediaRouter,OptimizationHints,Translate'
);
app.setName(brand.appName);
app.setAppUserModelId('HensStuffCo.AssistiveSpeech');

let mainWindow = null;
let settingsStore = null;
let currentSettings = null;

function lockDownSession(targetSession) {
  targetSession.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
  targetSession.setPermissionCheckHandler(() => false);
  if (typeof targetSession.setDevicePermissionHandler === 'function') {
    targetSession.setDevicePermissionHandler(() => false);
  }
  targetSession.on('will-download', (event) => event.preventDefault());
  targetSession.webRequest.onHeadersReceived((details, callback) => {
    const responseHeaders = Object.assign({}, details.responseHeaders || {});
    responseHeaders['Content-Security-Policy'] = [CONTENT_SECURITY_POLICY];
    callback({ responseHeaders });
  });
}

function isTrustedSender(event) {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  if (event.sender !== mainWindow.webContents) return false;
  const frame = event.senderFrame;
  if (!frame || frame !== mainWindow.webContents.mainFrame) return false;
  return frame.url === INDEX_URL;
}

function requireTrustedSender(event) {
  if (!isTrustedSender(event)) throw new Error('Untrusted sender');
}

function registerIpc() {
  ipcMain.handle('app:get-info', (event) => {
    requireTrustedSender(event);
    return {
      appName: brand.appName,
      publisher: brand.publisher,
      contact: brand.contact,
      disclaimer: brand.disclaimer
    };
  });

  ipcMain.handle('settings:get', (event) => {
    requireTrustedSender(event);
    return Object.assign({}, currentSettings);
  });

  ipcMain.handle('settings:save', (event, patch) => {
    requireTrustedSender(event);
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
      throw new TypeError('Invalid settings');
    }
    currentSettings = settingsStore.save(patch);
    return Object.assign({}, currentSettings);
  });
}

function createWindow() {
  const workArea = screen.getPrimaryDisplay().workAreaSize;
  const width = Math.min(1480, Math.max(1120, workArea.width - 24));
  const height = Math.min(940, Math.max(740, workArea.height - 24));
  mainWindow = new BrowserWindow({
    width,
    height,
    minWidth: 1120,
    minHeight: 720,
    show: false,
    backgroundColor: '#f3f0e8',
    title: brand.appName,
    autoHideMenuBar: true,
    webPreferences: {
      preload: PRELOAD_PATH,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      spellcheck: false,
      devTools: false,
      webviewTag: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      navigateOnDragDrop: false,
      safeDialogs: true,
      disableDialogs: true,
      backgroundThrottling: false
    }
  });

  mainWindow.removeMenu();
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event) => event.preventDefault());
  mainWindow.webContents.on('will-redirect', (event) => event.preventDefault());
  mainWindow.webContents.on('will-attach-webview', (event) => event.preventDefault());
  mainWindow.webContents.on('before-input-event', (event, input) => {
    const key = String(input.key || '').toLowerCase();
    const blocked =
      (input.control && input.shift && (key === 'i' || key === 'j' || key === 'c')) ||
      key === 'f12';
    if (blocked) event.preventDefault();
  });

  mainWindow.once('ready-to-show', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
      mainWindow.focus();
    }
  });
  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.loadURL(INDEX_URL);
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.on('web-contents-created', (_event, contents) => {
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
    contents.on('will-navigate', (event) => event.preventDefault());
    contents.on('will-redirect', (event) => event.preventDefault());
    contents.on('will-attach-webview', (event) => event.preventDefault());
  });

  app.whenReady().then(() => {
    lockDownSession(session.defaultSession);
    settingsStore = createSettingsStore({ directory: app.getPath('userData') });
    currentSettings = settingsStore.load();
    registerIpc();
    createWindow();
  });

  app.on('window-all-closed', () => {
    app.quit();
  });
}
