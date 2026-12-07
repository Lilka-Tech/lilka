import { contextBridge, type IpcRendererEvent, ipcRenderer } from 'electron';
import type { AutoUpdatePreferences, AutoUpdateState, BrowserCookieImportRequest, ElectronAPI } from '../types/electron';

function initPreload() {
  // Fetch bootstrap values synchronously so `window.electronAPI` is fully
  // populated before any renderer module evaluates. config.ts resolves the
  // tRPC URL at import time from `localServerUrl`, so it must be present up
  // front — an async invoke would race the renderer module graph.
  const bootstrap: {
    appVersion: string;
    localServerUrl: string | null;
    platformApiOrigin?: string;
    codingAgentsApiOrigin?: string;
    workBrowserWebviewPreloadPath?: string;
  } = ipcRenderer.sendSync('get-desktop-bootstrap');
  const appVersion = bootstrap.appVersion;
  const localServerUrl = bootstrap.localServerUrl;
  const workBrowserWebviewPreloadPath = bootstrap.workBrowserWebviewPreloadPath;

  const electronAPI: ElectronAPI = {
    platform: process.platform,
    appVersion,
    localServerUrl,
    platformApiOrigin: bootstrap.platformApiOrigin,
    codingAgentsApiOrigin: bootstrap.codingAgentsApiOrigin,
    workBrowserWebviewPreloadPath,
    isElectron: true,
    getWorkBrowserWebMcpStatus: () => ipcRenderer.invoke('work-browser-webmcp-status'),
    setWorkBrowserWebMcpEnabled: (enabled: boolean) => ipcRenderer.invoke('work-browser-webmcp-preference', enabled),
    openPath: (path: string) => ipcRenderer.invoke('open-path', path),
    openExternal: (url: string) => ipcRenderer.invoke('open-external', url),
    selectFiles: () => ipcRenderer.invoke('select-files'),
    selectFolder: (defaultPath?: string) => ipcRenderer.invoke('select-folder', defaultPath),
    selectPluginSource: () => ipcRenderer.invoke('select-plugin-source'),
    getDesktopSources: () => ipcRenderer.invoke('get-desktop-sources'),
    selectHistorySurface: (id: string | null) => ipcRenderer.invoke('history-select-surface', id),
    getHistoryCaptureStatus: () => ipcRenderer.invoke('history-capture-status'),
    getScreenAccess: () => ipcRenderer.invoke('get-screen-access'),
    getSystemPermissions: () => ipcRenderer.invoke('get-system-permissions'),
    setPendingDesktopCaptureSource: (sourceId: string | null) => ipcRenderer.invoke('set-pending-desktop-capture-source', sourceId),
    injectCookies: (input: BrowserCookieImportRequest) => ipcRenderer.invoke('inject-cookies', input),
    ensureWorkBrowserProfile: (projectId: string) => ipcRenderer.invoke('ensure-work-browser-profile', projectId) as Promise<{ migrated: boolean }>,
    onWorkBrowserOpenUrl: (listener: (payload: { projectId: string; url: string; openInNewTab: boolean }) => void) => {
      const handler = (_event: IpcRendererEvent, payload: { projectId: string; url: string; openInNewTab: boolean }) => listener(payload);
      ipcRenderer.on('work-browser-open-url', handler);
      return () => ipcRenderer.removeListener('work-browser-open-url', handler);
    },
    getWorkBrowserGuestProtection: (id: number) => ipcRenderer.invoke('work-browser-guest-protection', id),
    onWorkBrowserGuestProtection: (listener: (state: import('./work-browser-guest-lifecycle').WorkBrowserGuestProtection) => void) => {
      const handler = (_event: IpcRendererEvent, state: import('./work-browser-guest-lifecycle').WorkBrowserGuestProtection) => listener(state);
      ipcRenderer.on('work-browser-guest-protection', handler);
      return () => ipcRenderer.removeListener('work-browser-guest-protection', handler);
    },
    registerWorkBrowserTab: (payload: { projectId: string; tabId: string; webContentsId: number; url: string; title: string; active: boolean }) =>
      ipcRenderer.invoke('work-browser-register-tab', payload) as Promise<{ ok: boolean }>,
    updateWorkBrowserTab: (payload: { projectId: string; tabId: string; url?: string; title?: string; active?: boolean; webContentsId?: number }) =>
      ipcRenderer.invoke('work-browser-update-tab', payload) as Promise<{ ok: boolean }>,
    unregisterWorkBrowserTab: (payload: { projectId: string; tabId: string }) =>
      ipcRenderer.invoke('work-browser-unregister-tab', payload) as Promise<{ ok: boolean }>,
    onWorkBrowserAgentOpenTab: (listener: (payload: { projectId: string; url: string; activate?: boolean }) => void) => {
      const handler = (_event: IpcRendererEvent, payload: { projectId: string; url: string; activate?: boolean }) => listener(payload);
      ipcRenderer.on('work-browser-agent-open-tab', handler);
      return () => ipcRenderer.removeListener('work-browser-agent-open-tab', handler);
    },
    onWorkBrowserAgentFocusTab: (listener: (payload: { projectId: string; tabId: string }) => void) => {
      const handler = (_event: IpcRendererEvent, payload: { projectId: string; tabId: string }) => listener(payload);
      ipcRenderer.on('work-browser-agent-focus-tab', handler);
      return () => ipcRenderer.removeListener('work-browser-agent-focus-tab', handler);
    },
    onWorkBrowserAgentActivity: (listener: (payload: { projectId: string; command: string; tabId?: string }) => void) => {
      const handler = (_event: IpcRendererEvent, payload: { projectId: string; command: string; tabId?: string }) => listener(payload);
      ipcRenderer.on('work-browser-agent-activity', handler);
      return () => ipcRenderer.removeListener('work-browser-agent-activity', handler);
    },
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
