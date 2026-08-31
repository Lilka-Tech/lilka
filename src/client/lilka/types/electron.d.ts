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

export type AutoUpdateStatus = 'unavailable' | 'idle' | 'checking' | 'downloading' | 'ready' | 'error';

export interface AutoUpdateState {
  status: AutoUpdateStatus;
  version?: string;
  percent?: number;
  message?: string;
}

export interface ElectronAPI {
  platform: NodeJS.Platform;
  appVersion: string;
  isElectron: true;
  openPath?: (path: string) => Promise<{ success: boolean }>;
  selectFiles?: () => Promise<string[]>;
  selectPluginSource?: () => Promise<string | null>;
  getDesktopSources?: () => Promise<DesktopSource[]>;
  getScreenAccess?: () => Promise<boolean>;
  /** Must be set before getDisplayMedia() so the main process picks the right source. */
  setPendingDesktopCaptureSource?: (sourceId: string | null) => Promise<void>;
  injectCookies?: (input: BrowserCookieImportRequest) => Promise<{ success: boolean }>;
  captureWebview?: (webContentsId: number) => Promise<string>;
  getAutoUpdateState?: () => Promise<AutoUpdateState>;
  onAutoUpdateState?: (listener: (state: AutoUpdateState) => void) => () => void;
  restartToUpdate?: () => Promise<boolean>;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}
