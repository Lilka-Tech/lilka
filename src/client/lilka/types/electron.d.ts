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
  sameSite?: 'unspecified' | 'no_restriction' | 'lax' | 'strict';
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
  onWorkBrowserAgentOpenTab?: (listener: (payload: { projectId: string; tabId?: string; url: string; activate?: boolean }) => void) => () => void;
  onWorkBrowserAgentFocusTab?: (listener: (payload: { projectId: string; tabId: string }) => void) => () => void;
  onWorkBrowserAgentCloseTab?: (listener: (payload: { projectId: string; tabId: string }) => void) => () => void;
  onWorkBrowserAgentEnsurePanel?: (listener: (payload: { projectId: string; url?: string }) => void) => () => void;
  onWorkBrowserAgentActivity?: (listener: (payload: { projectId: string; command: string; tabId?: string }) => void) => () => void;
  getWorkBrowserCollabStatus?: (projectId: string) => Promise<import('../electron/work-browser-collab').PublicCollabState | null>;
  resolveWorkBrowserCollab?: (payload: {
    projectId: string;
    collabId: string;
    resolution: 'resumed' | 'completed' | 'cancelled';
  }) => Promise<{ ok: boolean; status?: string }>;
  onWorkBrowserCollabState?: (
    listener: (payload: { projectId: string; collab: import('../electron/work-browser-collab').PublicCollabState | null }) => void,
  ) => () => void;
  openWorkBrowserDevTools?: (webContentsId: number) => Promise<{ ok: boolean; opened?: boolean }>;
  workBrowserAutofill?: {
    getStatus: (projectId: string) => Promise<import('../electron/work-browser-autofill-ipc').AutofillStatusResponse>;
    listForUrl: (payload: { projectId: string; url: string; query?: string }) => Promise<import('../electron/work-browser-autofill-ipc').AutofillListResponse>;
    unlock: (payload: { projectId: string; url: string }) => Promise<import('../electron/work-browser-autofill-ipc').AutofillUnlockResponse>;
    lock: () => Promise<{ unlocked: false }>;
    listVaults: () => Promise<import('@/shared/vault-providers/vault-provider.types').VaultSummary[]>;
    generatePassword: (recipe?: import('@/shared/vault-providers/vault-provider.types').PasswordRecipe) => Promise<{ password: string }>;
    fill: (payload: import('../electron/work-browser-autofill-ipc').AutofillFillInput) => Promise<{ ok: true; hasTotp: boolean }>;
    copyTotp: (payload: { itemId: string; vaultId?: string }) => Promise<{ ok: boolean }>;
    createAndFill: (
      payload: import('../electron/work-browser-autofill-ipc').AutofillCreateAndFillInput,
    ) => Promise<{ ok: true; item: import('@/shared/vault-providers/vault-provider.types').WebLoginCandidate }>;
  };
  workBrowserProfile?: {
    get: (projectId: string) => Promise<import('../features/projects/views/browser/workBrowserProfile.types').WorkBrowserProfileConfig>;
    update: (
      projectId: string,
      patch: import('../features/projects/views/browser/workBrowserProfile.types').WorkBrowserProfilePatch,
    ) => Promise<import('../features/projects/views/browser/workBrowserProfile.types').WorkBrowserProfileConfig>;
    stats: (projectId: string) => Promise<import('../features/projects/views/browser/workBrowserProfile.types').WorkBrowserProfileStats>;
    clear: (projectId: string, scope: import('../features/projects/views/browser/workBrowserProfile.types').WorkBrowserClearScope) => Promise<{ ok: boolean }>;
    listCookies: (
      projectId: string,
      options?: { domain?: string; query?: string },
    ) => Promise<import('../features/projects/views/browser/workBrowserProfile.types').WorkBrowserCookieRecord[]>;
    setCookie: (
      projectId: string,
      cookie: {
        domain: string;
        name: string;
        value: string;
        path?: string;
        secure?: boolean;
        httpOnly?: boolean;
        sameSite?: 'unspecified' | 'no_restriction' | 'lax' | 'strict';
        expirationDate?: number;
      },
    ) => Promise<{ ok: boolean }>;
    deleteCookies: (projectId: string, options?: { domain?: string; name?: string; path?: string; secure?: boolean }) => Promise<{ removed: number }>;
    listHistory: (
      projectId: string,
      options?: { query?: string; limit?: number },
    ) => Promise<import('../features/projects/views/browser/workBrowserProfile.types').WorkBrowserHistoryEntry[]>;
    listAudit: (projectId: string, limit?: number) => Promise<import('../features/projects/views/browser/workBrowserProfile.types').WorkBrowserAuditEntry[]>;
    clearAudit: (projectId: string) => Promise<{ ok: boolean }>;
    detectBrowsers: (projectId?: string) => Promise<import('../features/projects/views/browser/workBrowserProfile.types').DetectedExternalBrowserSource[]>;
    previewImport: (payload: {
      browserId: Exclude<import('../features/projects/views/browser/workBrowserProfile.types').WorkBrowserImportSourceId, 'file'>;
      profileId: string;
      selection: import('../features/projects/views/browser/workBrowserProfile.types').BrowserImportSelection;
    }) => Promise<import('../features/projects/views/browser/workBrowserProfile.types').BrowserImportPreview>;
    executeImport: (payload: {
      projectId: string;
      browserId: Exclude<import('../features/projects/views/browser/workBrowserProfile.types').WorkBrowserImportSourceId, 'file'>;
      profileId: string;
      selection: import('../features/projects/views/browser/workBrowserProfile.types').BrowserImportSelection;
    }) => Promise<import('../features/projects/views/browser/workBrowserProfile.types').BrowserImportResult>;
    pickImportFile: () => Promise<string | null>;
    importFile: (payload: {
      projectId: string;
      filePath: string;
      kind?: import('../features/projects/views/browser/workBrowserProfile.types').BrowserFileImportKind;
      domainFilter?: string[];
    }) => Promise<import('../features/projects/views/browser/workBrowserProfile.types').BrowserImportResult>;
    consumePendingBookmarks?: (projectId: string) => Promise<
      Array<{
        folderTitle?: string;
        nodes: import('../features/projects/views/browser/workBrowserFavoritesStorage').WorkBrowserTreeNode[];
        replace?: boolean;
        importedAt: string;
      }>
    >;
    openFullDiskAccessSettings: () => Promise<{ ok: boolean }>;
  };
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
  ambient?: {
    getState: () => Promise<{ mode: string; detail?: Record<string, unknown> }>;
    syncConfig: () => Promise<{ ok: boolean }>;
    triggerAction: (action: string, data?: Record<string, unknown>) => Promise<unknown>;
    trashPath: (targetPath: string) => Promise<{ trashed: boolean }>;
    sendOverlayStroke: (stroke: Record<string, unknown>) => void;
    sendOverlayClick: (click: { x: number; y: number; button: number }) => void;
    onFloatingState: (listener: (state: { mode: string; detail?: Record<string, unknown> }) => void) => () => void;
    onFloatingMeter: (listener: (meter: { micRms: number; sourceRms?: number; elapsedMs?: number }) => void) => () => void;
    onFloatingCommand: (listener: (payload: { command: string; [key: string]: unknown }) => void) => () => void;
    onOverlayConfig: (listener: (cfg: { interactive: boolean; tool?: string }) => void) => () => void;
    onOverlayClear: (listener: () => void) => () => void;
    onNavigate: (listener: (routePath: string) => void) => () => void;
    onHotkeyCaptured?: (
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
    ) => () => void;
  };
  handoff?: {
    start: () => Promise<{ ok: boolean }>;
    stop: () => Promise<{ ok: boolean }>;
    toggle: () => Promise<{ ok: boolean }>;
    sendPrompt: (text: string) => Promise<{ ok: boolean }>;
    approveAction: (confirmationId: string) => Promise<{ ok: boolean }>;
    rejectAction: (confirmationId: string) => Promise<{ ok: boolean }>;
    setOutputMode: (mode: 'text' | 'silent' | 'voice') => Promise<{ ok: boolean }>;
    togglePause: () => Promise<{ ok: boolean }>;
    toggleInk: () => Promise<{ active: boolean }>;
    startPtt: () => Promise<{ ok: boolean }>;
    stopPtt: () => Promise<{ ok: boolean }>;
    togglePtt: () => Promise<{ ok: boolean }>;
    setFocusableTemporarily: (focusable: boolean) => Promise<{ ok: boolean }>;
    notifyTtsEnded: () => Promise<{ ok: boolean }>;
    onOverlayTelemetry: (listener: (telemetry: import('@/shared/models/handoff.schema').HandoffOverlayTelemetry) => void) => () => void;
  };
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}
