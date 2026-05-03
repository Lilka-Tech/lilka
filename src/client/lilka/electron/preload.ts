import { contextBridge, ipcRenderer } from 'electron';
import type { ElectronAPI } from '../types/electron';

async function initPreload() {
  const appVersion: string = await ipcRenderer.invoke('get-app-version');

  const electronAPI: ElectronAPI = {
    platform: process.platform,
    appVersion,
    isElectron: true,
    openPath: (path: string) => ipcRenderer.invoke('open-path', path),
  };

  contextBridge.exposeInMainWorld('electronAPI', electronAPI);
}

initPreload();
