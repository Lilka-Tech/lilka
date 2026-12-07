export interface DesktopSource {
  id: string;
  name: string;
  thumbnail: string;
  appIcon: string | null;
  isScreen: boolean;
}

export interface BrowserCookie {
  domain: string;
  name: string;
  value: string;
  path: string;
  secure: boolean;
  httpOnly: boolean;
  expirationDate?: number;
}

export interface BrowserCookieImportRequest {
  cookies: BrowserCookie[];
  partition?: string;
}

export type AutoUpdateStatus = 'unavailable' | 'idle' | 'checking' | 'available' | 'downloading' | 'ready' | 'installing' | 'error';

export interface AutoUpdatePreferences {
  checkAutomatically: boolean;
  downloadAutomatically: boolean;
  installOnlyOnExplicitRestart: true;
}

export interface AutoUpdateState {
  status: AutoUpdateStatus;
  version?: string;
  percent?: number;
  message?: string;
  lastCheckedAt?: string;
  nextCheckAt?: string;
  disabledReason?: 'environment' | 'development';
}

export interface ElectronAPI {
  platform: NodeJS.Platform;
  appVersion: string;
  /** Dynamic local server origin (e.g. http://127.0.0.1:52431). Null in dev. */
  localServerUrl: string | null;
  /** Validated platform origin from the same trusted configuration as the sidecar. */
  platformApiOrigin?: string;
  /** Validated origin for the first-party coding-agents app. */
  codingAgentsApiOrigin?: string;
  /** Absolute path to the empty preload used by work-browser `<webview>` guests. */
  workBrowserWebviewPreloadPath?: string;
  isElectron: true;
  openPath?: (path: string) => Promise<{ success: boolean }>;
  /** Open an http(s) URL in the user's default browser (never an Electron window). */
  openExternal?: (url: string) => Promise<{ success: boolean }>;
  selectFiles?: () => Promise<string[]>;
  selectFolder?: (defaultPath?: string) => Promise<string | null>;
  selectPluginSource?: () => Promise<string | null>;
  getDesktopSources?: () => Promise<DesktopSource[]>;
  selectHistorySurface?: (id: string | null) => Promise<{ state: string; surfaceId: string | null }>;
  getHistoryCaptureStatus?: () => Promise<{
    state: string;
    surfaceId: string | null;
    statusDeliveryError?: boolean;
    capabilities?: import('@/server/shared/schemas/history-capture-capabilities').HistoryCaptureCapabilities;
  }>;
  getScreenAccess?: () => Promise<boolean>;
  getSystemPermissions?: () => Promise<import('@/server/shared/schemas/system-permission-status').SystemPermissionSnapshot>;
  /** Must be set before getDisplayMedia() so the main process picks the right source. */
  setPendingDesktopCaptureSource?: (sourceId: string | null) => Promise<void>;
  injectCookies?: (input: BrowserCookieImportRequest) => Promise<{ success: boolean }>;
  /** Migrates legacy work-browser partition data into the canonical per-project profile. */
  ensureWorkBrowserProfile?: (projectId: string) => Promise<{ migrated: boolean }>;
  onWorkBrowserOpenUrl?: (listener: (payload: { projectId: string; url: string; openInNewTab: boolean }) => void) => () => void;
  getWorkBrowserGuestProtection?: (id: number) => Promise<import('../electron/work-browser-guest-lifecycle').WorkBrowserGuestProtection | null>;
  onWorkBrowserGuestProtection?: (listener: (state: import('../electron/work-browser-guest-lifecycle').WorkBrowserGuestProtection) => void) => () => void;
  registerWorkBrowserTab?: (payload: {
    projectId: string;
    tabId: string;
    webContentsId: number;
    url: string;
    title: string;
    active: boolean;
  }) => Promise<{ ok: boolean }>;
  updateWorkBrowserTab?: (payload: {
    projectId: string;
    tabId: string;
    url?: string;
    title?: string;
    active?: boolean;
    webContentsId?: number;
  }) => Promise<{ ok: boolean }>;
  unregisterWorkBrowserTab?: (payload: { projectId: string; tabId: string }) => Promise<{ ok: boolean }>;
  onWorkBrowserAgentOpenTab?: (listener: (payload: { projectId: string; url: string; activate?: boolean }) => void) => () => void;
  onWorkBrowserAgentFocusTab?: (listener: (payload: { projectId: string; tabId: string }) => void) => () => void;
  onWorkBrowserAgentActivity?: (listener: (payload: { projectId: string; command: string; tabId?: string }) => void) => () => void;
  captureWebview?: (webContentsId: number) => Promise<string>;
  getAutoUpdateState?: () => Promise<AutoUpdateState>;
  onAutoUpdateState?: (listener: (state: AutoUpdateState) => void) => () => void;
  restartToUpdate?: () => Promise<boolean>;
  getWorkBrowserWebMcpStatus?: () => Promise<{ enabled: boolean; requested: boolean; environmentOverride: boolean; restartRequired: boolean }>;
  setWorkBrowserWebMcpEnabled?: (enabled: boolean) => Promise<{ enabled: boolean; requested: boolean; environmentOverride: boolean; restartRequired: boolean }>;
  getAutoUpdatePreferences?: () => Promise<AutoUpdatePreferences>;
  updateAutoUpdatePreferences?: (preferences: Partial<AutoUpdatePreferences>) => Promise<AutoUpdatePreferences>;
  checkForUpdates?: () => Promise<boolean>;
  downloadUpdate?: () => Promise<boolean>;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}
