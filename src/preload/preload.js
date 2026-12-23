'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('speakForMe', Object.freeze({
  getAppInfo: () => ipcRenderer.invoke('app:get-info')
}));
