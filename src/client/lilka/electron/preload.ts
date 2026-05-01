import { contextBridge, ipcRenderer } from 'electron';
import type { ElectronAPI } from '../types/electron';

async function initPreload() {
  const appVersion: string = await ipcRenderer.invoke('get-app-version');

  const electronAPI: ElectronAPI = {
    platform: process.platform,
    appVersion,
    isElectron: true,
  };

  contextBridge.exposeInMainWorld('electronAPI', electronAPI);
}

initPreload();
