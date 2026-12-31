'use strict';

const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { app, BrowserWindow, ipcMain, screen, session } = require('electron');
const brand = require('../brand');
const packageInfo = require('../../package.json');
const { createSettingsStore } = require('./settings-store');
const { createWordStore } = require('./word-store');
const { createAiSetupService } = require('./ai-setup');
const { createEngine } = require('./engine');
const { createEngineClient, DEFAULT_TIMEOUT_MS, WARMUP_TIMEOUT_MS } = require('./engine-client');
const { createModelFile } = require('./model-file');

const INDEX_PATH = path.join(__dirname, '..', 'renderer', 'index.html');
const PRELOAD_PATH = path.join(__dirname, '..', 'preload', 'preload.js');
const INDEX_URL = pathToFileURL(INDEX_PATH).href;
// The installer puts the engine beside app.asar. A copy run from source uses vendor.
const ENGINE_DIR = app.isPackaged
  ? path.join(process.resourcesPath, 'engine')
  : path.join(__dirname, '..', '..', 'vendor', 'engine');
const MODEL_DIR = path.join(
  process.env.LOCALAPPDATA || app.getPath('userData'),
  brand.appName,
  'models'
);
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
app.setAppUserModelId('HensStuffCo.Saybridge');

let mainWindow = null;
let settingsStore = null;
let wordStore = null;
let currentSettings = null;
let engine = null;
let engineClient = null;
let setupService = null;
let activeSuggestion = null;
let aiStatus = { state: 'loading', message: 'Checking the AI...' };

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

function setAiStatus(state, message) {
  aiStatus = { state, message };
  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) {
    mainWindow.webContents.send('ai:status', Object.assign({}, aiStatus));
  }
}

function cancelActiveSuggestion() {
  if (!activeSuggestion) return;
  const controller = activeSuggestion.controller;
  activeSuggestion = null;
  controller.abort();
}

function broadcastSetupState(state) {
  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) {
    mainWindow.webContents.send('ai:setup-state', Object.assign({}, state));
  }
}

function handleSetupState(state) {
  broadcastSetupState(state);
  if (state.status === 'downloading') {
    setAiStatus('downloading', 'Downloading the AI: ' + state.percent + '%. Your words already work.');
  } else if (state.status === 'verifying') {
    setAiStatus('downloading', 'Checking the download. Your words already work.');
  } else if (state.status === 'starting') {
    setAiStatus('loading', 'Starting the AI...');
  } else if (state.status === 'ready') {
    setAiStatus('ready', 'AI is ready.');
  } else if (state.status === 'paused') {
    setAiStatus('model_missing', 'The AI is not downloaded. Your words still work.');
  } else if (state.status === 'error') {
    setAiStatus('error', 'The AI needs attention. Your words still work.');
  }
}

function startAi(input) {
  if (!currentSettings.aiEnabled) {
    setAiStatus('off', 'AI suggestions are off.');
    return;
  }
  const download = Boolean(input && input.download) || !currentSettings.aiDownloadPaused;
  setupService.start({ download });
}

function stopAi() {
  cancelActiveSuggestion();
  if (setupService) setupService.stop();
  if (engine) engine.stop();
}

function handleAiSettingsChange(before, after) {
  if (before.aiEnabled === after.aiEnabled) return;
  if (!after.aiEnabled) stopAi();
  startAi();
}

function handleFailedSuggestion(reason) {
  if (reason === 'cancelled') return;
  if (reason === 'timeout') {
    setAiStatus('ready', 'The AI took too long. Your words still work.');
  } else if (reason === 'invalid_reply') {
    setAiStatus('ready', 'The AI had no suggestions. Your words still work.');
  } else if (setupService.getState().status === 'ready') {
    // The engine stopped by itself, so start it again.
    startAi();
  }
}

function registerIpc() {
  ipcMain.handle('app:get-info', (event) => {
    requireTrustedSender(event);
    return {
      appName: brand.appName,
      version: packageInfo.version,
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
    const before = Object.assign({}, currentSettings);
    currentSettings = settingsStore.save(patch);
    handleAiSettingsChange(before, currentSettings);
    return Object.assign({}, currentSettings);
  });

  ipcMain.handle('words:get', (event) => {
    requireTrustedSender(event);
    if (!wordStore) return { ok: false, tabs: {} };
    return { ok: true, tabs: wordStore.load() };
  });

  ipcMain.handle('words:save', (event, payload) => {
    requireTrustedSender(event);
    if (!wordStore) return { ok: false, saveFailed: true };
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return { ok: false, errors: [{ index: 0, message: 'This word cannot be saved.' }] };
    }
    try {
      return wordStore.saveTab(payload.tabId, payload.words);
    } catch (_error) {
      return { ok: false, saveFailed: true };
    }
  });

  ipcMain.handle('ai:get-status', (event) => {
    requireTrustedSender(event);
    return Object.assign({}, aiStatus);
  });

  ipcMain.handle('ai:suggest', async (event, payload) => {
    requireTrustedSender(event);
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      throw new Error('Invalid AI request');
    }

    const requestId = Number.isInteger(payload.requestId) ? payload.requestId : null;
    const text = typeof payload.text === 'string' ? payload.text.trim() : '';
    if (requestId === null || !text || text.length > 1000) {
      return { requestId, ok: false, reason: 'invalid_request' };
    }
    if (!currentSettings.aiEnabled) {
      return { requestId, ok: false, reason: 'ai_off' };
    }

    cancelActiveSuggestion();
    // Starting a sentence request must leave the startup warm-up running.
    const controller = new AbortController();
    const active = { requestId, controller };
    activeSuggestion = active;

    try {
      const result = await engineClient.suggest({
        text,
        signal: controller.signal,
        timeoutMs: DEFAULT_TIMEOUT_MS
      });

      if (!result.ok) {
        handleFailedSuggestion(result.reason);
        return { requestId, ok: false, reason: result.reason };
      }

      setAiStatus('ready', 'AI is ready.');
      return { requestId, ok: true, sentences: result.sentences };
    } catch (_error) {
      handleFailedSuggestion('unavailable');
      return { requestId, ok: false, reason: 'unavailable' };
    } finally {
      if (activeSuggestion === active) activeSuggestion = null;
    }
  });

  ipcMain.handle('ai:cancel', (event, payload) => {
    requireTrustedSender(event);
    const requestId = payload && Number.isInteger(payload.requestId) ? payload.requestId : null;
    if (activeSuggestion && activeSuggestion.requestId === requestId) {
      cancelActiveSuggestion();
    }
    return true;
  });

  ipcMain.handle('ai:setup-state', (event) => {
    requireTrustedSender(event);
    return setupService.getState();
  });

  ipcMain.handle('ai:setup-download', (event) => {
    requireTrustedSender(event);
    currentSettings = settingsStore.save({ aiDownloadPaused: false });
    startAi({ download: true });
    return setupService.getState();
  });

  ipcMain.handle('ai:setup-pause', (event) => {
    requireTrustedSender(event);
    const state = setupService.pause();
    if (state.status === 'paused') currentSettings = settingsStore.save({ aiDownloadPaused: true });
    return state;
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
    cancelActiveSuggestion();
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
    wordStore = createWordStore({ directory: app.getPath('userData') });
    const modelFile = createModelFile({ directory: MODEL_DIR });
    engine = createEngine({ engineDir: ENGINE_DIR, modelPath: modelFile.filePath });
    engineClient = createEngineClient({ engine });
    setupService = createAiSetupService({
      client: engineClient,
      modelFile,
      isEngineInstalled: engine.isInstalled,
      onState: handleSetupState,
      warmupTimeoutMs: WARMUP_TIMEOUT_MS
    });
    registerIpc();
    createWindow();
    startAi();
  });

  // A part-finished download stays on disk and carries on next time.
  app.on('will-quit', () => {
    stopAi();
    if (engine) engine.dispose();
  });

  app.on('window-all-closed', () => {
    app.quit();
  });
}
