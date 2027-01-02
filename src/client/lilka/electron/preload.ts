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
    onWorkBrowserAgentOpenTab: (listener: (payload: { projectId: string; tabId?: string; url: string; activate?: boolean }) => void) => {
      const handler = (_event: IpcRendererEvent, payload: { projectId: string; tabId?: string; url: string; activate?: boolean }) => listener(payload);
      ipcRenderer.on('work-browser-agent-open-tab', handler);
      return () => ipcRenderer.removeListener('work-browser-agent-open-tab', handler);
    },
    onWorkBrowserAgentFocusTab: (listener: (payload: { projectId: string; tabId: string }) => void) => {
      const handler = (_event: IpcRendererEvent, payload: { projectId: string; tabId: string }) => listener(payload);
      ipcRenderer.on('work-browser-agent-focus-tab', handler);
      return () => ipcRenderer.removeListener('work-browser-agent-focus-tab', handler);
    },
    onWorkBrowserAgentCloseTab: (listener: (payload: { projectId: string; tabId: string }) => void) => {
      const handler = (_event: IpcRendererEvent, payload: { projectId: string; tabId: string }) => listener(payload);
      ipcRenderer.on('work-browser-agent-close-tab', handler);
      return () => ipcRenderer.removeListener('work-browser-agent-close-tab', handler);
    },
    onWorkBrowserAgentEnsurePanel: (listener: (payload: { projectId: string; url?: string }) => void) => {
      const handler = (_event: IpcRendererEvent, payload: { projectId: string; url?: string }) => listener(payload);
      ipcRenderer.on('work-browser-agent-ensure-panel', handler);
      return () => ipcRenderer.removeListener('work-browser-agent-ensure-panel', handler);
    },
    onWorkBrowserAgentActivity: (listener: (payload: { projectId: string; command: string; tabId?: string }) => void) => {
      const handler = (_event: IpcRendererEvent, payload: { projectId: string; command: string; tabId?: string }) => listener(payload);
      ipcRenderer.on('work-browser-agent-activity', handler);
      return () => ipcRenderer.removeListener('work-browser-agent-activity', handler);
    },
    getWorkBrowserCollabStatus: (projectId: string) => ipcRenderer.invoke('work-browser-collab-status', projectId),
    resolveWorkBrowserCollab: (payload: { projectId: string; collabId: string; resolution: 'resumed' | 'completed' | 'cancelled' }) =>
      ipcRenderer.invoke('work-browser-collab-resolve', payload),
    onWorkBrowserCollabState: (listener: (payload: { projectId: string; collab: import('./work-browser-collab').PublicCollabState | null }) => void) => {
      const handler = (_event: IpcRendererEvent, payload: { projectId: string; collab: import('./work-browser-collab').PublicCollabState | null }) =>
        listener(payload);
      ipcRenderer.on('work-browser-collab-state', handler);
      return () => ipcRenderer.removeListener('work-browser-collab-state', handler);
    },
    openWorkBrowserDevTools: (webContentsId: number) => ipcRenderer.invoke('work-browser-open-devtools', webContentsId),
    workBrowserAutofill: {
      getStatus: (projectId: string) => ipcRenderer.invoke('work-browser-autofill-status', projectId),
      listForUrl: (payload: { projectId: string; url: string; query?: string }) => ipcRenderer.invoke('work-browser-autofill-list-for-url', payload),
      unlock: (payload: { projectId: string; url: string }) => ipcRenderer.invoke('work-browser-autofill-unlock', payload),
      lock: () => ipcRenderer.invoke('work-browser-autofill-lock'),
      listVaults: () => ipcRenderer.invoke('work-browser-autofill-list-vaults'),
      generatePassword: (recipe?: import('../../../shared/vault-providers/vault-provider.types').PasswordRecipe) =>
        ipcRenderer.invoke('work-browser-autofill-generate-password', recipe),
      fill: (payload: { projectId: string; tabId: string; expectedOrigin: string; fieldToken: string; itemId: string; vaultId?: string }) =>
        ipcRenderer.invoke('work-browser-autofill-fill', payload),
      copyTotp: (payload: { itemId: string; vaultId?: string }) => ipcRenderer.invoke('work-browser-autofill-copy-totp', payload),
      createAndFill: (payload: {
        projectId: string;
        tabId: string;
        expectedOrigin: string;
        fieldToken: string;
        title: string;
        url: string;
        username: string;
        password: string;
        vaultId?: string;
      }) => ipcRenderer.invoke('work-browser-autofill-create-and-fill', payload),
    },
    workBrowserProfile: {
      get: (projectId: string) => ipcRenderer.invoke('work-browser-profile-get', projectId),
      update: (projectId: string, patch) => ipcRenderer.invoke('work-browser-profile-update', { projectId, patch }),
      stats: (projectId: string) => ipcRenderer.invoke('work-browser-profile-stats', projectId),
      clear: (projectId: string, scope) => ipcRenderer.invoke('work-browser-profile-clear', { projectId, scope }),
      listCookies: (projectId: string, options) => ipcRenderer.invoke('work-browser-cookies-list', { projectId, ...options }),
      setCookie: (projectId: string, cookie) => ipcRenderer.invoke('work-browser-cookies-set', { projectId, cookie }),
      deleteCookies: (projectId: string, options) => ipcRenderer.invoke('work-browser-cookies-delete', { projectId, ...options }),
      listHistory: (projectId: string, options) => ipcRenderer.invoke('work-browser-history-list', { projectId, ...options }),
      listAudit: (projectId: string, limit?: number) => ipcRenderer.invoke('work-browser-audit-list', { projectId, limit }),
      clearAudit: (projectId: string) => ipcRenderer.invoke('work-browser-audit-clear', projectId),
      detectBrowsers: (projectId?: string) => ipcRenderer.invoke('work-browser-import-detect', projectId),
      previewImport: (payload) => ipcRenderer.invoke('work-browser-import-preview', payload),
      executeImport: (payload) => ipcRenderer.invoke('work-browser-import-execute', payload),
      pickImportFile: () => ipcRenderer.invoke('work-browser-import-pick-file'),
      importFile: (payload) => ipcRenderer.invoke('work-browser-import-file', payload),
      consumePendingBookmarks: (projectId: string) => ipcRenderer.invoke('work-browser-bookmarks-consume-pending', projectId),
      openFullDiskAccessSettings: () => ipcRenderer.invoke('work-browser-open-fda-settings'),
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
    ambient: {
      getState: () => ipcRenderer.invoke('ambient-get-state'),
      syncConfig: () => ipcRenderer.invoke('ambient-sync-config'),
      triggerAction: (action: string, data?: Record<string, unknown>) => ipcRenderer.invoke('ambient-trigger-action', { action, data }),
      trashPath: (targetPath: string) => ipcRenderer.invoke('ambient-trash-path', targetPath),
      sendOverlayStroke: (stroke: Record<string, unknown>) => ipcRenderer.send('ambient-overlay-stroke', stroke),
      sendOverlayClick: (click: { x: number; y: number; button: number }) => ipcRenderer.send('ambient-overlay-click', click),
      onFloatingState: (listener: (state: { mode: string; detail?: Record<string, unknown> }) => void) => {
        const handler = (_event: IpcRendererEvent, state: { mode: string; detail?: Record<string, unknown> }) => listener(state);
        ipcRenderer.on('ambient-floating-state', handler);
        return () => ipcRenderer.removeListener('ambient-floating-state', handler);
      },
      onFloatingMeter: (listener: (meter: { micRms: number; sourceRms?: number; elapsedMs?: number }) => void) => {
        const handler = (_event: IpcRendererEvent, meter: { micRms: number; sourceRms?: number; elapsedMs?: number }) => listener(meter);
        ipcRenderer.on('ambient-floating-meter', handler);
        return () => ipcRenderer.removeListener('ambient-floating-meter', handler);
      },
      onFloatingCommand: (listener: (payload: { command: string; [key: string]: unknown }) => void) => {
        const handler = (_event: IpcRendererEvent, payload: { command: string; [key: string]: unknown }) => listener(payload);
        ipcRenderer.on('ambient-floating-command', handler);
        return () => ipcRenderer.removeListener('ambient-floating-command', handler);
      },
      onOverlayConfig: (listener: (cfg: { interactive: boolean; tool?: string }) => void) => {
        const handler = (_event: IpcRendererEvent, cfg: { interactive: boolean; tool?: string }) => listener(cfg);
        ipcRenderer.on('ambient-overlay-config', handler);
        return () => ipcRenderer.removeListener('ambient-overlay-config', handler);
      },
      onOverlayClear: (listener: () => void) => {
        const handler = () => listener();
        ipcRenderer.on('ambient-overlay-clear', handler);
        return () => ipcRenderer.removeListener('ambient-overlay-clear', handler);
      },
      onNavigate: (listener: (routePath: string) => void) => {
        const handler = (_event: IpcRendererEvent, routePath: string) => listener(routePath);
        ipcRenderer.on('ambient-navigate', handler);
        return () => ipcRenderer.removeListener('ambient-navigate', handler);
      },
      onHotkeyCaptured: (
        listener: (event: {
          keyCode: number;
          command: boolean;
          option: boolean;
          control: boolean;
          shift: boolean;
          fn: boolean;
          isModifierOnly: boolean;
          cancelled: boolean;
        }) => void,
      ) => {
        const handler = (
          _event: IpcRendererEvent,
          captured: {
            keyCode: number;
            command: boolean;
            option: boolean;
            control: boolean;
            shift: boolean;
            fn: boolean;
            isModifierOnly: boolean;
            cancelled: boolean;
          },
        ) => listener(captured);
        ipcRenderer.on('ambient-hotkey-captured', handler);
        return () => ipcRenderer.removeListener('ambient-hotkey-captured', handler);
      },
    },
    handoff: {
      start: () => ipcRenderer.invoke('handoff-start'),
      stop: () => ipcRenderer.invoke('handoff-stop'),
      toggle: () => ipcRenderer.invoke('handoff-toggle'),
      sendPrompt: (text: string) => ipcRenderer.invoke('handoff-send-prompt', text),
      approveAction: (confirmationId: string) => ipcRenderer.invoke('handoff-approve-action', confirmationId),
      rejectAction: (confirmationId: string) => ipcRenderer.invoke('handoff-reject-action', confirmationId),
      setOutputMode: (mode: 'text' | 'silent' | 'voice') => ipcRenderer.invoke('handoff-set-output-mode', mode),
      togglePause: () => ipcRenderer.invoke('handoff-toggle-pause'),
      toggleInk: () => ipcRenderer.invoke('handoff-toggle-ink'),
      startPtt: () => ipcRenderer.invoke('handoff-ptt-start'),
      stopPtt: () => ipcRenderer.invoke('handoff-ptt-stop'),
      togglePtt: () => ipcRenderer.invoke('handoff-toggle-ptt'),
      setFocusableTemporarily: (focusable: boolean) => ipcRenderer.invoke('handoff-set-focusable', focusable),
      notifyTtsEnded: () => ipcRenderer.invoke('handoff-tts-ended'),
      onOverlayTelemetry: (listener: (telemetry: import('@/shared/models/handoff.schema').HandoffOverlayTelemetry) => void) => {
        const handler = (_event: IpcRendererEvent, telemetry: import('@/shared/models/handoff.schema').HandoffOverlayTelemetry) => listener(telemetry);
        ipcRenderer.on('handoff-overlay-telemetry', handler);
        return () => ipcRenderer.removeListener('handoff-overlay-telemetry', handler);
      },
    },
  };

  contextBridge.exposeInMainWorld('electronAPI', electronAPI);
}

initPreload();
