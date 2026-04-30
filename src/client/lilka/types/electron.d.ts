export interface ElectronAPI {
  platform: NodeJS.Platform;
  appVersion: string;
  isElectron: true;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}
