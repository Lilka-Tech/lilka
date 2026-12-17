import { beforeEach, describe, expect, it, mock } from 'bun:test';

type Handler = (...args: any[]) => void;
const handlers = new Map<string, Handler>();
const updater = {
  autoDownload: false,
  autoInstallOnAppQuit: false,
  allowPrerelease: true,
  on: mock((event: string, handler: Handler) => {
    handlers.set(event, handler);
  }),
  checkForUpdates: mock(async () => null),
  quitAndInstall: mock((_silent: boolean, _forceRunAfter: boolean) => {}),
};

mock.module('electron-updater', () => ({ default: { autoUpdater: updater }, autoUpdater: updater }));

const { startAutoUpdates } = await import('@/client/lilka/electron/auto-update.js');

describe('desktop auto-update controller', () => {
  beforeEach(() => {
    handlers.clear();
    updater.on.mockClear();
    updater.checkForUpdates.mockClear();
    updater.quitAndInstall.mockClear();
    delete process.env.LILKA_DISABLE_AUTO_UPDATE;
  });

  it('does not touch the updater outside packaged builds', () => {
    const controller = startAutoUpdates(false);
    expect(controller.getState()).toEqual({ status: 'unavailable', disabledReason: 'development' });
    expect(updater.checkForUpdates).not.toHaveBeenCalled();
    expect(controller.restartToUpdate()).toBe(false);
  });

  it('publishes checking, download progress, and ready states', () => {
    const states: unknown[] = [];
    const controller = startAutoUpdates(true, (state) => states.push(state));

    expect(updater.checkForUpdates).toHaveBeenCalledTimes(1);
    expect(states[0]).toEqual({ status: 'checking' });
    handlers.get('update-available')?.({ version: '1.2.0' });
    handlers.get('download-progress')?.({ percent: 42.4 });
    handlers.get('update-downloaded')?.({ version: '1.2.0' });

    expect(states.slice(-3)).toEqual([
      expect.objectContaining({ status: 'downloading', version: '1.2.0', percent: 0 }),
      { status: 'downloading', percent: 42 },
      { status: 'ready', version: '1.2.0', percent: 100 },
    ]);
    controller.stop();
  });

  it('only restarts after an update is fully downloaded', () => {
    const controller = startAutoUpdates(true);
    expect(controller.restartToUpdate()).toBe(false);
    handlers.get('update-downloaded')?.({ version: '1.2.0' });
    expect(controller.restartToUpdate()).toBe(true);
    expect(updater.quitAndInstall).toHaveBeenCalledWith(false, true);
    controller.stop();
  });
});

it('recognizes a packaged desktop with automatic checks disabled and reports manual check failures', async () => {
  delete process.env.LILKA_DISABLE_AUTO_UPDATE;
  const controller = startAutoUpdates(
    true,
    () => {},
    () => {},
    { checkAutomatically: false, downloadAutomatically: false, installOnlyOnExplicitRestart: true },
  );
  try {
    expect(controller.getState()).toEqual({ status: 'idle' });
    updater.checkForUpdates.mockRejectedValueOnce(new Error('Release feed unavailable'));
    expect(await controller.checkForUpdates()).toBe(false);
    expect(controller.getState()).toMatchObject({ status: 'error', message: expect.stringContaining('Release feed unavailable') });
  } finally {
    controller.stop();
  }
});

it('keeps local directory builds without release metadata from checking a missing feed', async () => {
  const controller = startAutoUpdates(true, undefined, undefined, undefined, undefined, false);
  expect(controller.getState()).toEqual({ status: 'unavailable', disabledReason: 'environment' });
  await expect(controller.checkForUpdates()).resolves.toBe(false);
});

it('uses atomic unsigned macOS zip installation on ad-hoc darwin builds instead of Squirrel.Mac', () => {
  updater.quitAndInstall.mockClear();
  const installs: Array<{ zipPath: string; appBundlePath: string }> = [];
  let quitCalled = false;
  const controller = startAutoUpdates(true, undefined, undefined, undefined, undefined, true, {
    platform: 'darwin',
    execPath: '/Applications/Lilka.app/Contents/MacOS/Lilka',
    isSigned: () => false,
    installZip: (input) => {
      installs.push({ zipPath: input.zipPath, appBundlePath: input.appBundlePath });
      input.onQuit();
      return true;
    },
    quitApp: () => {
      quitCalled = true;
    },
  });
  try {
    handlers.get('update-downloaded')?.({ version: '0.2.0', downloadedFile: '/tmp/Lilka-mac-arm64.zip' });
    expect(controller.restartToUpdate()).toBe(true);
    expect(installs).toEqual([{ zipPath: '/tmp/Lilka-mac-arm64.zip', appBundlePath: '/Applications/Lilka.app' }]);
    expect(quitCalled).toBe(true);
    expect(updater.quitAndInstall).not.toHaveBeenCalled();
  } finally {
    controller.stop();
  }
});

it('delegates signed macOS builds to native Squirrel.Mac quitAndInstall', () => {
  updater.quitAndInstall.mockClear();
  const controller = startAutoUpdates(true, undefined, undefined, undefined, undefined, true, {
    platform: 'darwin',
    execPath: '/Applications/Lilka.app/Contents/MacOS/Lilka',
    isSigned: () => true,
  });
  try {
    handlers.get('update-downloaded')?.({ version: '0.2.0', downloadedFile: '/tmp/Lilka-mac-arm64.zip' });
    expect(controller.restartToUpdate()).toBe(true);
    expect(updater.quitAndInstall).toHaveBeenCalledWith(false, true);
  } finally {
    controller.stop();
  }
});
