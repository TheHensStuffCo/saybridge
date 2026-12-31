'use strict';

const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { app, BrowserWindow, ipcMain, screen, session, shell } = require('electron');
const brand = require('../brand');
const packageInfo = require('../../package.json');
const { createSettingsStore } = require('./settings-store');
const { createWordStore } = require('./word-store');
const {
  SETUP_MODEL,
  OLLAMA_DOWNLOAD_URL,
  createAiSetupService
} = require('./ai-setup');
const {
  createOllamaClient,
  DEFAULT_TIMEOUT_MS,
  WARMUP_TIMEOUT_MS
} = require('./ollama-client');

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
app.setAppUserModelId('HensStuffCo.Saybridge');

let mainWindow = null;
let settingsStore = null;
let wordStore = null;
let currentSettings = null;
let ollamaClient = null;
let setupService = null;
let activeSuggestion = null;
let warmupController = null;
let aiStatus = { state: 'loading', message: 'Checking local AI...' };
let quitAfterUnload = false;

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

function cancelWarmup() {
  if (!warmupController) return;
  const controller = warmupController;
  warmupController = null;
  controller.abort();
}

function broadcastSetupState(state) {
  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) {
    mainWindow.webContents.send('ai:setup-state', Object.assign({}, state));
  }
}

function handleSetupState(state) {
  broadcastSetupState(state);
  if (!state) return;
  if (state.status === 'downloading') {
    setAiStatus('downloading', 'Downloading AI model... ' + (state.percent || 0) + '%');
  } else if (state.status === 'warming') {
    setAiStatus('loading', 'Starting AI model...');
  } else if (state.status === 'ready') {
    setAiStatus('ready', 'AI is ready.');
  } else if (state.status === 'error') {
    setAiStatus('error', 'AI setup needs attention. Your words still work.');
  } else if (state.status === 'ollama_missing') {
    setAiStatus('unavailable', 'Ollama is not running. Your words still work.');
  } else if (state.status === 'model_missing') {
    setAiStatus('model_missing', SETUP_MODEL + ' is not installed. Your words still work.');
  }
}

function statusForFailure(reason, model) {
  if (reason === 'model_missing') {
    return { state: 'model_missing', message: model + ' is not installed. Your words still work.' };
  }
  if (reason === 'cloud_refused') {
    return { state: 'error', message: 'That AI model is not allowed. Your words still work.' };
  }
  if (reason === 'timeout') {
    return { state: 'error', message: 'The AI model did not answer in time. Your words still work.' };
  }
  if (reason === 'invalid_reply') {
    return { state: 'error', message: 'The AI model could not make suggestions. Your words still work.' };
  }
  return { state: 'unavailable', message: 'Ollama is not running. Your words still work.' };
}

async function warmupCurrentModel() {
  cancelWarmup();
  if (!currentSettings.aiEnabled) {
    setAiStatus('off', 'AI suggestions are off.');
    return;
  }

  const model = currentSettings.aiModel;
  setAiStatus('loading', 'Loading local AI model...');
  const controller = new AbortController();
  warmupController = controller;

  let result;
  try {
    result = await ollamaClient.warmup({
      model,
      signal: controller.signal,
      timeoutMs: WARMUP_TIMEOUT_MS
    });
  } catch (_error) {
    result = { ok: false, reason: 'unavailable' };
  }

  if (warmupController !== controller) return;
  warmupController = null;

  if (result.ok) {
    setAiStatus('ready', 'Local AI ready.');
    return;
  }
  if (result.reason === 'cancelled') {
    if (currentSettings.aiEnabled) {
      setAiStatus('unavailable', 'Local AI is not ready. Your words still work.');
    }
    return;
  }
  const failure = statusForFailure(result.reason, model);
  setAiStatus(failure.state, failure.message);
}

function handleAiSettingsChange(before, after) {
  if (before.aiEnabled === after.aiEnabled && before.aiModel === after.aiModel) return;
  cancelActiveSuggestion();
  if (!after.aiEnabled) {
    cancelWarmup();
    setAiStatus('off', 'AI suggestions are off.');
  } else {
    warmupCurrentModel();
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

  ipcMain.handle('ai:list-models', async (event) => {
    requireTrustedSender(event);
    return ollamaClient.listModels({ timeoutMs: DEFAULT_TIMEOUT_MS });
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
      const result = await ollamaClient.suggest({
        text,
        model: currentSettings.aiModel,
        signal: controller.signal,
        timeoutMs: DEFAULT_TIMEOUT_MS
      });

      if (!result.ok) {
        if (result.reason !== 'cancelled') {
          const failure = statusForFailure(result.reason, currentSettings.aiModel);
          setAiStatus(failure.state, failure.message);
        }
        return { requestId, ok: false, reason: result.reason };
      }

      setAiStatus('ready', 'Local AI ready.');
      return { requestId, ok: true, sentences: result.sentences };
    } catch (_error) {
      const failure = statusForFailure('unavailable', currentSettings.aiModel);
      setAiStatus(failure.state, failure.message);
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
    return setupService ? setupService.getState() : { status: 'checking', percent: 0, message: 'Checking for Ollama...', reason: '' };
  });

  ipcMain.handle('ai:setup-check', async (event, options) => {
    requireTrustedSender(event);
    if (!setupService) return { status: 'checking', percent: 0, message: 'Checking for Ollama...', reason: '' };
    return setupService.check({ automatic: Boolean(options && options.automatic) });
  });

  ipcMain.handle('ai:setup-download', (event) => {
    requireTrustedSender(event);
    if (!setupService) return { ok: false, state: { status: 'error', percent: 0, message: 'The AI model could not be downloaded. Press Try again.', reason: 'other' } };
    Promise.resolve(setupService.startDownload()).catch(() => {});
    return { ok: true, state: setupService.getState() };
  });

  ipcMain.handle('ai:setup-cancel', (event) => {
    requireTrustedSender(event);
    return setupService ? setupService.cancelDownload() : { status: 'model_missing', percent: 0, message: 'Download cancelled. Press Download to resume.', reason: '' };
  });

  ipcMain.handle('ai:setup-open-download', async (event) => {
    requireTrustedSender(event);
    try {
      await shell.openExternal(OLLAMA_DOWNLOAD_URL);
      return { ok: true };
    } catch (_error) {
      return { ok: false };
    }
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
    cancelWarmup();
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
    ollamaClient = createOllamaClient();
    setupService = createAiSetupService({
      client: ollamaClient,
      onState: handleSetupState,
      checkTimeoutMs: 5000,
      warmupTimeoutMs: WARMUP_TIMEOUT_MS
    });
    registerIpc();
    createWindow();
    warmupCurrentModel();
  });

  app.on('before-quit', (event) => {
    if (quitAfterUnload) return;
    quitAfterUnload = true;
    event.preventDefault();
    if (gotSingleInstanceLock) app.releaseSingleInstanceLock();
    cancelActiveSuggestion();
    cancelWarmup();
    if (setupService) setupService.dispose();
    const model = currentSettings && currentSettings.aiModel;
    if (ollamaClient && model) {
      ollamaClient
        .unload({ model, timeoutMs: 2500 })
        .catch(() => {})
        .finally(() => app.quit());
    } else {
      app.quit();
    }
  });

  app.on('window-all-closed', () => {
    app.quit();
  });
}
