import type { AppUpdater } from 'electron-updater';
import * as electronUpdater from 'electron-updater';
import { hasSignedMacDeveloperId, installUnsignedMacUpdate, resolveMacAppBundlePath } from '@/shared/desktop/mac-unsigned-updater';
import type { AutoUpdatePreferences, AutoUpdateState } from '../types/electron';

const UPDATE_INTERVAL_MS = 60 * 60 * 1000;

function getAutoUpdater(): AppUpdater {
  // Its CommonJS entry declares __esModule but no default export. Vite's
  // default-import interop therefore returns undefined in the packaged bundle.
  return electronUpdater.autoUpdater;
}

/**
 * Checks/downloads according to explicit preferences. Installation requires
 * the user's restart action and never occurs merely because Lilka exits.
 */
export interface AutoUpdateController {
  getState: () => AutoUpdateState;
  restartToUpdate: () => boolean;
  checkForUpdates: () => Promise<boolean>;
  downloadUpdate: () => Promise<boolean>;
  getPreferences: () => AutoUpdatePreferences;
  updatePreferences: (patch: Partial<AutoUpdatePreferences>) => AutoUpdatePreferences;
  stop: () => void;
}

export interface UnsignedMacUpdateOptions {
  readonly platform?: NodeJS.Platform;
  readonly execPath?: string;
  readonly isSigned?: (appBundlePath: string) => boolean;
  readonly installZip?: typeof installUnsignedMacUpdate;
  readonly quitApp?: () => void;
}

function resolveUnsignedMacTarget(downloadedFilePath: string | null, options: UnsignedMacUpdateOptions = {}): string | null {
  const { platform = process.platform, execPath = process.execPath, isSigned = hasSignedMacDeveloperId } = options;
  if (platform !== 'darwin' || !downloadedFilePath) return null;
  const appBundlePath = resolveMacAppBundlePath(execPath);
  return appBundlePath && !isSigned(appBundlePath) ? appBundlePath : null;
}

function tryInstallUnsignedMac(
  downloadedFilePath: string | null,
  options: UnsignedMacUpdateOptions | undefined,
  log: (message: string, details?: Record<string, unknown>) => void,
): { readonly handled: boolean; readonly error?: string } {
  const appBundlePath = resolveUnsignedMacTarget(downloadedFilePath, options);
  if (!appBundlePath || !downloadedFilePath) return { handled: false };
  try {
    const installer = options?.installZip ?? installUnsignedMacUpdate;
    installer({
      zipPath: downloadedFilePath,
      appBundlePath,
      pid: process.pid,
      onQuit: options?.quitApp ?? (() => process.exit(0)),
      log,
    });
    return { handled: true };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    log('auto-update-unsigned-mac-failed', { error: message });
    return { handled: true, error: message };
  }
}

export function startAutoUpdates(
  isPackaged: boolean,
  onState: (state: AutoUpdateState) => void = () => undefined,
  log: (message: string, details?: Record<string, unknown>) => void = () => undefined,
  initialPreferences: AutoUpdatePreferences = { checkAutomatically: true, downloadAutomatically: true, installOnlyOnExplicitRestart: true },
  persistPreferences: (patch: Partial<AutoUpdatePreferences>) => AutoUpdatePreferences = (patch) => ({
    ...initialPreferences,
    ...patch,
    installOnlyOnExplicitRestart: true,
  }),
  updateMetadataAvailable = true,
  unsignedMacOptions?: UnsignedMacUpdateOptions,
): AutoUpdateController {
  let state: AutoUpdateState = { status: 'unavailable' };
  let preferences = initialPreferences;
  let downloadedFilePath: string | null = null;
  const publish = (next: AutoUpdateState) => {
    state = next;
    onState(next);
  };

  if (!isPackaged || !updateMetadataAvailable || process.env.LILKA_DISABLE_AUTO_UPDATE === '1') {
    state = {
      status: 'unavailable',
      disabledReason: !updateMetadataAvailable || process.env.LILKA_DISABLE_AUTO_UPDATE === '1' ? 'environment' : 'development',
    };
    return {
      getState: () => state,
      restartToUpdate: () => false,
      checkForUpdates: async () => false,
      downloadUpdate: async () => false,
      getPreferences: () => preferences,
      updatePreferences: (patch) => (preferences = persistPreferences(patch)),
      stop: () => undefined,
    };
  }

  state = { status: 'idle' };
  const autoUpdater = getAutoUpdater();
  autoUpdater.autoDownload = preferences.downloadAutomatically;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.allowPrerelease = false;

  autoUpdater.on('checking-for-update', () => publish({ status: 'checking' }));
  autoUpdater.on('update-available', (info) => {
    log('auto-update-available', { version: info.version });
    publish({
      status: preferences.downloadAutomatically ? 'downloading' : 'available',
      version: info.version,
      percent: 0,
      lastCheckedAt: new Date().toISOString(),
    });
  });
  autoUpdater.on('download-progress', (progress) => publish({ status: 'downloading', percent: Math.max(0, Math.min(100, Math.round(progress.percent))) }));
  autoUpdater.on('update-downloaded', (info) => {
    const candidatePath = (info as { downloadedFile?: unknown }).downloadedFile;
    downloadedFilePath = typeof candidatePath === 'string' && candidatePath.length > 0 ? candidatePath : null;
    log('auto-update-ready', { version: info.version });
    publish({ status: 'ready', version: info.version, percent: 100 });
  });
  autoUpdater.on('update-not-available', () =>
    publish({ status: 'idle', lastCheckedAt: new Date().toISOString(), nextCheckAt: new Date(Date.now() + UPDATE_INTERVAL_MS).toISOString() }),
  );

  autoUpdater.on('error', (error) => {
    console.error('Lilka auto-update failed:', error);
    log('auto-update-failed', { error: error.message });
    publish({ status: 'error', message: 'Could not check for updates.' });
  });

  const check = async () => {
    publish({ status: 'checking', lastCheckedAt: state.lastCheckedAt });
    try {
      await autoUpdater.checkForUpdates();
      return true;
    } catch (error) {
      publish({ status: 'error', message: `Could not check for updates: ${error instanceof Error ? error.message : String(error)}` });
      return false;
    }
  };

  if (preferences.checkAutomatically) void check();
  const timer = setInterval(() => {
    if (preferences.checkAutomatically) void check();
  }, UPDATE_INTERVAL_MS);
  timer.unref();
  return {
    getState: () => state,
    restartToUpdate: () => {
      if (state.status !== 'ready') return false;
      publish({ ...state, status: 'installing' });
      const unsignedResult = tryInstallUnsignedMac(downloadedFilePath, unsignedMacOptions, log);
      if (unsignedResult.handled) {
        if (unsignedResult.error) {
          publish({ status: 'error', version: state.version, message: unsignedResult.error });
          return false;
        }
        return true;
      }
      autoUpdater.quitAndInstall(false, true);
      return true;
    },
    checkForUpdates: check,
    downloadUpdate: async () => {
      if (state.status !== 'available') return false;
      publish({ ...state, status: 'downloading', percent: 0 });
      await autoUpdater.downloadUpdate();
      return true;
    },
    getPreferences: () => preferences,
    updatePreferences: (patch) => {
      preferences = persistPreferences(patch);
      autoUpdater.autoDownload = preferences.downloadAutomatically;
      return preferences;
    },
    stop: () => clearInterval(timer),
  };
}
