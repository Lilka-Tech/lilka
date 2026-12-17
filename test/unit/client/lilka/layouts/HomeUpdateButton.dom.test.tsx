import { describe, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { HomeUpdateButton } from '@/client/lilka/layouts/AutoUpdateNotice/HomeUpdateButton';
import type { AutoUpdateState, ElectronAPI } from '@/client/lilka/types/electron';

function setupDomHarness() {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const host = browser.document.createElement('div');
  browser.document.body.append(host);
  const root = createRoot(host as unknown as HTMLElement);
  return { browser, host, root };
}

function createFakeElectronApi(initial: AutoUpdateState) {
  let listener: ((next: AutoUpdateState) => void) | null = null;
  const restartToUpdate = mock(async () => true);
  const downloadUpdate = mock(async () => true);
  const checkForUpdates = mock(async () => true);
  const api: Partial<ElectronAPI> = {
    isElectron: true,
    platform: 'darwin',
    appVersion: '0.1.0',
    localServerUrl: null,
    getAutoUpdateState: async () => initial,
    onAutoUpdateState: (cb) => {
      listener = cb;
      return () => {
        listener = null;
      };
    },
    restartToUpdate,
    downloadUpdate,
    checkForUpdates,
  };
  return {
    api,
    emit: (next: AutoUpdateState) => listener?.(next),
    restartToUpdate,
    downloadUpdate,
    checkForUpdates,
  };
}

describe('HomeUpdateButton', () => {
  it('stays hidden when idle and surfaces available -> downloading -> ready -> restart actions', async () => {
    const { browser, host, root } = setupDomHarness();
    const fake = createFakeElectronApi({ status: 'idle' });
    (browser as unknown as { electronAPI?: Partial<ElectronAPI> }).electronAPI = fake.api;

    try {
      await act(async () => root.render(<HomeUpdateButton />));
      expect(host.querySelector('[data-testid="home-update-button"]')).toBeNull();

      await act(async () => fake.emit({ status: 'available', version: '0.2.0' }));
      const availBtn = host.querySelector('[data-testid="home-update-button"]') as HTMLButtonElement | null;
      expect(availBtn?.getAttribute('data-status')).toBe('available');
      expect(availBtn?.textContent).toContain('0.2.0');
      await act(async () => availBtn?.click());
      expect(fake.downloadUpdate).toHaveBeenCalledTimes(1);

      await act(async () => fake.emit({ status: 'downloading', percent: 55 }));
      const dlBtn = host.querySelector('[data-testid="home-update-button"]') as HTMLButtonElement | null;
      expect(dlBtn?.disabled).toBe(true);
      expect(dlBtn?.textContent).toContain('0.2.0');
      expect(dlBtn?.textContent).toContain('55%');

      await act(async () => fake.emit({ status: 'ready', version: '0.2.0', percent: 100 }));
      const readyBtn = host.querySelector('[data-testid="home-update-button"]') as HTMLButtonElement | null;
      expect(readyBtn?.getAttribute('data-status')).toBe('ready');
      expect(readyBtn?.disabled).toBe(false);
      await act(async () => readyBtn?.click());
      expect(fake.restartToUpdate).toHaveBeenCalledTimes(1);

      await act(async () => fake.emit({ status: 'error', message: 'Network error' }));
      const errBtn = host.querySelector('[data-testid="home-update-button"]') as HTMLButtonElement | null;
      expect(errBtn?.getAttribute('data-status')).toBe('error');
      await act(async () => errBtn?.click());
      expect(fake.checkForUpdates).toHaveBeenCalledTimes(1);
    } finally {
      await act(async () => root.unmount());
      await browser.happyDOM.close();
    }
  });
});
