import electronUpdater, { type AppUpdater } from 'electron-updater';
import type { AutoUpdateState } from '../types/electron';

const UPDATE_INTERVAL_MS = 60 * 60 * 1000;

function getAutoUpdater(): AppUpdater {
  // electron-updater is CommonJS. Destructuring the default import keeps the
  // production bundle compatible with Vite's ESM output.
  return electronUpdater.autoUpdater;
}

/**
 * Downloads signed desktop releases in the background. The downloaded build
 * is installed when Lilka exits, so an update never interrupts active work.
 */
export interface AutoUpdateController {
  getState: () => AutoUpdateState;
  restartToUpdate: () => boolean;
  stop: () => void;
}

export function startAutoUpdates(
  isPackaged: boolean,
  onState: (state: AutoUpdateState) => void = () => undefined,
  log: (message: string, details?: Record<string, unknown>) => void = () => undefined,
): AutoUpdateController {
  let state: AutoUpdateState = { status: 'unavailable' };
  const publish = (next: AutoUpdateState) => {
    state = next;
    onState(next);
  };

  if (!isPackaged || process.env.LILKA_DISABLE_AUTO_UPDATE === '1') {
    return { getState: () => state, restartToUpdate: () => false, stop: () => undefined };
  }

  const autoUpdater = getAutoUpdater();
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowPrerelease = false;

  autoUpdater.on('checking-for-update', () => publish({ status: 'checking' }));
  autoUpdater.on('update-available', (info) => {
    log('auto-update-available', { version: info.version });
    publish({ status: 'downloading', version: info.version, percent: 0 });
  });
  autoUpdater.on('download-progress', (progress) => publish({ status: 'downloading', percent: Math.max(0, Math.min(100, Math.round(progress.percent))) }));
  autoUpdater.on('update-downloaded', (info) => {
    log('auto-update-ready', { version: info.version });
    publish({ status: 'ready', version: info.version, percent: 100 });
  });
  autoUpdater.on('update-not-available', () => publish({ status: 'idle' }));

  autoUpdater.on('error', (error) => {
    console.error('Lilka auto-update failed:', error);
    log('auto-update-failed', { error: error.message });
    publish({ status: 'error', message: 'Não foi possível buscar a atualização.' });
  });

  const check = () => {
    publish({ status: 'checking' });
    void autoUpdater.checkForUpdates();
  };

  check();
  const timer = setInterval(check, UPDATE_INTERVAL_MS);
  timer.unref();
  return {
    getState: () => state,
    restartToUpdate: () => {
      if (state.status !== 'ready') return false;
      autoUpdater.quitAndInstall(false, true);
      return true;
    },
    stop: () => clearInterval(timer),
  };
}
