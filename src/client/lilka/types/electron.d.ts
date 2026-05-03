export interface ElectronAPI {
  platform: NodeJS.Platform;
  appVersion: string;
  isElectron: true;
  openPath?: (path: string) => Promise<{ success: boolean }>;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}
