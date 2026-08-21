import { contextBridge, ipcRenderer } from 'electron';
import type { BrowserCookieImportRequest, ElectronAPI } from '../types/electron';

async function initPreload() {
  const appVersion: string = await ipcRenderer.invoke('get-app-version');

  const electronAPI: ElectronAPI = {
    platform: process.platform,
    appVersion,
    isElectron: true,
    openPath: (path: string) => ipcRenderer.invoke('open-path', path),
    selectFiles: () => ipcRenderer.invoke('select-files'),
    getDesktopSources: () => ipcRenderer.invoke('get-desktop-sources'),
    getScreenAccess: () => ipcRenderer.invoke('get-screen-access'),
    setPendingDesktopCaptureSource: (sourceId: string | null) => ipcRenderer.invoke('set-pending-desktop-capture-source', sourceId),
    injectCookies: (input: BrowserCookieImportRequest) => ipcRenderer.invoke('inject-cookies', input),
    captureWebview: (webContentsId: number) => ipcRenderer.invoke('capture-webview', webContentsId),
  };

  contextBridge.exposeInMainWorld('electronAPI', electronAPI);
}

initPreload();
