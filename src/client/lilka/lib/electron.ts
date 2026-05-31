import type { ElectronAPI } from '../types/electron';

export function isElectron(): boolean {
  return typeof window !== 'undefined' && window.electronAPI?.isElectron === true;
}

export function getElectronAPI(): ElectronAPI | null {
  return window.electronAPI ?? null;
}

export function getPlatform(): NodeJS.Platform | null {
  return window.electronAPI?.platform ?? null;
}

export function getAppVersion(): string | null {
  return window.electronAPI?.appVersion ?? null;
}
