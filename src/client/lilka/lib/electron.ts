import type { DesktopSource, ElectronAPI } from '../types/electron';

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

export async function getDesktopSources(): Promise<DesktopSource[]> {
  const api = getElectronAPI();
  if (!api?.getDesktopSources) return [];
  return api.getDesktopSources();
}

export async function hasScreenAccess(): Promise<boolean> {
  const api = getElectronAPI();
  if (!api?.getScreenAccess) return true;
  return api.getScreenAccess();
}

export async function setPendingDesktopCaptureSource(sourceId: string | null): Promise<void> {
  const api = getElectronAPI();
  if (!api?.setPendingDesktopCaptureSource) return;
  await api.setPendingDesktopCaptureSource(sourceId);
}
