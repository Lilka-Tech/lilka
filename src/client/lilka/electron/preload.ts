import { contextBridge, type IpcRendererEvent, ipcRenderer } from 'electron';
import type { AutoUpdatePreferences, AutoUpdateState, BrowserCookieImportRequest, ElectronAPI } from '../types/electron';

async function initPreload() {
  const appVersion: string = await ipcRenderer.invoke('get-app-version');

  const electronAPI: ElectronAPI = {
    platform: process.platform,
    appVersion,
    isElectron: true,
    openPath: (path: string) => ipcRenderer.invoke('open-path', path),
    selectFiles: () => ipcRenderer.invoke('select-files'),
    selectPluginSource: () => ipcRenderer.invoke('select-plugin-source'),
    getDesktopSources: () => ipcRenderer.invoke('get-desktop-sources'),
    getScreenAccess: () => ipcRenderer.invoke('get-screen-access'),
    setPendingDesktopCaptureSource: (sourceId: string | null) => ipcRenderer.invoke('set-pending-desktop-capture-source', sourceId),
    injectCookies: (input: BrowserCookieImportRequest) => ipcRenderer.invoke('inject-cookies', input),
    captureWebview: (webContentsId: number) => ipcRenderer.invoke('capture-webview', webContentsId),
    getAutoUpdateState: () => ipcRenderer.invoke('get-auto-update-state'),
    onAutoUpdateState: (listener: (state: AutoUpdateState) => void) => {
      const handler = (_event: IpcRendererEvent, state: AutoUpdateState) => listener(state);
      ipcRenderer.on('auto-update-state', handler);
      return () => ipcRenderer.removeListener('auto-update-state', handler);
    },
    restartToUpdate: () => ipcRenderer.invoke('restart-to-update'),
    getAutoUpdatePreferences: () => ipcRenderer.invoke('get-auto-update-preferences'),
    updateAutoUpdatePreferences: (preferences: Partial<AutoUpdatePreferences>) => ipcRenderer.invoke('update-auto-update-preferences', preferences),
    checkForUpdates: () => ipcRenderer.invoke('check-for-updates'),
    downloadUpdate: () => ipcRenderer.invoke('download-update'),
  };

  contextBridge.exposeInMainWorld('electronAPI', electronAPI);
}

initPreload();
