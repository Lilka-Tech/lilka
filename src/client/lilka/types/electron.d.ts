export interface DesktopSource {
  id: string;
  name: string;
  thumbnail: string;
  appIcon: string | null;
  isScreen: boolean;
}

export interface ElectronAPI {
  platform: NodeJS.Platform;
  appVersion: string;
  isElectron: true;
  openPath?: (path: string) => Promise<{ success: boolean }>;
  getDesktopSources?: () => Promise<DesktopSource[]>;
  getScreenAccess?: () => Promise<boolean>;
  /** Must be set before getDisplayMedia() so the main process picks the right source. */
  setPendingDesktopCaptureSource?: (sourceId: string | null) => Promise<void>;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}
