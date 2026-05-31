import type { ElectronAPI } from '../types/electron';

export function isElectron(): boolean {
  return typeof window !== 'undefined' && window.electronAPI?.isElectron === true;
}

export function getElectronAPI(): ElectronAPI | null {
  return window.electronAPI ?? null;
}

function getPlatform(): NodeJS.Platform | null {
  return window.electronAPI?.platform ?? null;
}

function getAppVersion(): string | null {
  return window.electronAPI?.appVersion ?? null;
}
