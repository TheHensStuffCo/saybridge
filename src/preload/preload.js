'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('speakForMe', Object.freeze({
  getAppInfo: () => ipcRenderer.invoke('app:get-info'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (patch) => ipcRenderer.invoke('settings:save', patch),
  getAiStatus: () => ipcRenderer.invoke('ai:get-status'),
  listModels: () => ipcRenderer.invoke('ai:list-models'),
  suggest: (requestId, text) => ipcRenderer.invoke('ai:suggest', { requestId, text }),
  cancelAi: (requestId) => ipcRenderer.invoke('ai:cancel', { requestId }),
  onAiStatus: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, status) => callback(status);
    ipcRenderer.on('ai:status', listener);
    return () => ipcRenderer.removeListener('ai:status', listener);
  }
}));
