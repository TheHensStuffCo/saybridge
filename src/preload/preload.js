'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('saybridge', Object.freeze({
  getAppInfo: () => ipcRenderer.invoke('app:get-info'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (patch) => ipcRenderer.invoke('settings:save', patch),
  getWords: () => ipcRenderer.invoke('words:get'),
  saveWords: (tabId, words) => ipcRenderer.invoke('words:save', { tabId, words }),
  getAiStatus: () => ipcRenderer.invoke('ai:get-status'),
  listModels: () => ipcRenderer.invoke('ai:list-models'),
  suggest: (requestId, text) => ipcRenderer.invoke('ai:suggest', { requestId, text }),
  cancelAi: (requestId) => ipcRenderer.invoke('ai:cancel', { requestId }),
  getAiSetupState: () => ipcRenderer.invoke('ai:setup-state'),
  checkAiSetup: (options) =>
    ipcRenderer.invoke('ai:setup-check', {
      automatic: Boolean(options && options.automatic)
    }),
  startAiDownload: () => ipcRenderer.invoke('ai:setup-download'),
  cancelAiDownload: () => ipcRenderer.invoke('ai:setup-cancel'),
  openOllamaDownloadPage: () => ipcRenderer.invoke('ai:setup-open-download'),
  onAiSetupState: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('ai:setup-state', listener);
    return () => ipcRenderer.removeListener('ai:setup-state', listener);
  },
  onAiStatus: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, status) => callback(status);
    ipcRenderer.on('ai:status', listener);
    return () => ipcRenderer.removeListener('ai:status', listener);
  }
}));
