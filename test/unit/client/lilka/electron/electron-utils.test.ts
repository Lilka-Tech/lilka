import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { getAppVersion, getElectronAPI, getPlatform, isElectron } from '@/client/lilka/lib/electron';

describe('Environment Detection Utility', () => {
  const originalElectronAPI = globalThis.window?.electronAPI;

  beforeEach(() => {
    // Ensure window exists (Bun provides it)
    if (typeof globalThis.window === 'undefined') {
      (globalThis as Record<string, unknown>).window = {};
    }
  });

  afterEach(() => {
    // Restore original state
    if (originalElectronAPI !== undefined) {
      window.electronAPI = originalElectronAPI;
    } else {
      delete (window as unknown as Record<string, unknown>).electronAPI;
    }
  });

  describe('isElectron()', () => {
    it('returns true when window.electronAPI.isElectron is true', () => {
      window.electronAPI = {
        platform: 'darwin',
        appVersion: '1.0.0',
        isElectron: true,
      };
      expect(isElectron()).toBe(true);
    });

    it('returns false when window.electronAPI is undefined', () => {
      delete (window as unknown as Record<string, unknown>).electronAPI;
      expect(isElectron()).toBe(false);
    });

    it('returns false when window.electronAPI is missing isElectron', () => {
      (window as unknown as Record<string, unknown>).electronAPI = {
        platform: 'linux',
        appVersion: '1.0.0',
      };
      expect(isElectron()).toBe(false);
    });
  });

  describe('getElectronAPI()', () => {
    it('returns the API object when present', () => {
      const api = {
        platform: 'win32' as const,
        appVersion: '2.0.0',
        isElectron: true as const,
      };
      window.electronAPI = api;
      expect(getElectronAPI()).toEqual(api);
    });

    it('returns null when electronAPI is undefined', () => {
      delete (window as unknown as Record<string, unknown>).electronAPI;
      expect(getElectronAPI()).toBeNull();
    });
  });

  describe('getPlatform()', () => {
    it('returns the platform when electronAPI is present', () => {
      window.electronAPI = {
        platform: 'linux',
        appVersion: '1.0.0',
        isElectron: true,
      };
      expect(getPlatform()).toBe('linux');
    });

    it('returns null when electronAPI is undefined', () => {
      delete (window as unknown as Record<string, unknown>).electronAPI;
      expect(getPlatform()).toBeNull();
    });
  });

  describe('getAppVersion()', () => {
    it('returns the version when electronAPI is present', () => {
      window.electronAPI = {
        platform: 'darwin',
        appVersion: '3.5.1',
        isElectron: true,
      };
      expect(getAppVersion()).toBe('3.5.1');
    });

    it('returns null when electronAPI is undefined', () => {
      delete (window as unknown as Record<string, unknown>).electronAPI;
      expect(getAppVersion()).toBeNull();
    });
  });
});
