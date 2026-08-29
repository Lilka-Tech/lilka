import electronUpdater, { type AppUpdater } from 'electron-updater';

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
export function startAutoUpdates(isPackaged: boolean): () => void {
  if (!isPackaged || process.env.LILKA_DISABLE_AUTO_UPDATE === '1') return () => undefined;

  const autoUpdater = getAutoUpdater();
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowPrerelease = false;

  autoUpdater.on('error', (error) => {
    console.error('Lilka auto-update failed:', error);
  });

  const check = () => {
    void autoUpdater.checkForUpdatesAndNotify({
      title: 'Atualização do Lilka pronta',
      body: 'A nova versão será instalada quando você fechar e abrir o Lilka novamente.',
    });
  };

  check();
  const timer = setInterval(check, UPDATE_INTERVAL_MS);
  timer.unref();
  return () => clearInterval(timer);
}
