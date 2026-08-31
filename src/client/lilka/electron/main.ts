import { homedir } from 'node:os';
import path from 'node:path';
import type { WebContents } from 'electron';
import { app, BrowserWindow, desktopCapturer, dialog, ipcMain, session, shell, systemPreferences, webContents } from 'electron';
import type { AutoUpdateState, BrowserCookie, BrowserCookieImportRequest } from '../types/electron';
import { startAutoUpdates } from './auto-update';

// Electron 39+/macOS 14.2+ defaults to CoreAudio Tap loopback, which currently yields
// an immediately-ended "System audio" track and silent WebM output. Force the legacy
// Screen & System Audio Recording path so loopback stays live and MediaRecorder muxes opus.
if (process.platform === 'darwin') {
  app.commandLine.appendSwitch('disable-features', 'MacCatapLoopbackAudioForScreenShare');
}

// Opt-in CDP endpoint for local Electron performance smokes. Never expose a
// debugging port in normal development or packaged builds.
const performanceSmokeCdpPort = process.env.LILKA_PERFORMANCE_SMOKE_CDP_PORT;
if (performanceSmokeCdpPort && /^\d{2,5}$/.test(performanceSmokeCdpPort)) {
  app.commandLine.appendSwitch('remote-debugging-port', performanceSmokeCdpPort);
}

export interface DesktopSourceInfo {
  id: string;
  name: string;
  thumbnail: string;
  appIcon: string | null;
  isScreen: boolean;
}

async function listDesktopSources(): Promise<DesktopSourceInfo[]> {
  const sources = await desktopCapturer.getSources({
    types: ['screen', 'window'],
    thumbnailSize: { width: 320, height: 200 },
    fetchWindowIcons: true,
  });

  return sources.map((source) => ({
    id: source.id,
    name: source.name,
    thumbnail: source.thumbnail.toDataURL(),
    appIcon: source.appIcon && !source.appIcon.isEmpty() ? source.appIcon.toDataURL() : null,
    isScreen: source.id.startsWith('screen:'),
  }));
}

function getScreenAccess(): boolean {
  if (process.platform !== 'darwin') return true;
  return systemPreferences.getMediaAccessStatus('screen') === 'granted';
}

/** Source id chosen in the renderer before calling getDisplayMedia(). */
let pendingDesktopCaptureSourceId: string | null = null;

const DEFAULT_BROWSER_PARTITION = 'persist:lilka-browser-global';

function normalizeBrowserPartition(partition: unknown): string {
  if (typeof partition !== 'string' || !partition.startsWith('persist:lilka-')) {
    return DEFAULT_BROWSER_PARTITION;
  }
  return partition;
}

function configureWebviewContents(contents: WebContents): void {
  contents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      void shell.openExternal(url);
      return { action: 'deny' };
    }
    if (url === 'about:blank' || url.startsWith('data:')) {
      return { action: 'allow' };
    }
    return { action: 'deny' };
  });

  contents.on('will-navigate', (event, url) => {
    if (!url.startsWith('http://') && !url.startsWith('https://') && url !== 'about:blank' && !url.startsWith('data:')) {
      event.preventDefault();
    }
  });
}

// Packaged builds get their icon from `src/assets/packaging/icon.png` via electron-builder.
// Setting it here too covers
// the dev/unpackaged window icon on Windows/Linux (macOS ignores `icon` on
// BrowserWindow; the Dock icon comes from the app bundle).
const APP_ICON_PATH = path.join(__dirname, '../../../../src/assets/packaging/icon.png');

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    backgroundColor: '#fbf9fb',
    titleBarStyle: 'hiddenInset',
    icon: APP_ICON_PATH,
    trafficLightPosition: {
      x: 16,
      y: 13,
    },
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js'),
      webviewTag: true,
    },
  });

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;

  if (devServerUrl) {
    win.loadURL(devServerUrl);
  } else {
    win.loadFile(path.join(__dirname, '../../../../dist/index.html'));
  }

  if (process.env.LILKA_ELECTRON_DEVTOOLS === '1') {
    win.webContents.openDevTools({ mode: 'detach' });
  }

  win.webContents.on('did-attach-webview', (_event, webContents) => {
    configureWebviewContents(webContents);
  });

  return win;
}

app.whenReady().then(() => {
  const broadcastAutoUpdateState = (state: AutoUpdateState) => {
    for (const win of BrowserWindow.getAllWindows()) win.webContents.send('auto-update-state', state);
  };
  const autoUpdates = startAutoUpdates(app.isPackaged, broadcastAutoUpdateState);
  ipcMain.handle('get-app-version', () => app.getVersion());
  ipcMain.handle('get-auto-update-state', () => autoUpdates.getState());
  ipcMain.handle('restart-to-update', () => autoUpdates.restartToUpdate());
  ipcMain.handle('open-path', async (_event, targetPath: string) => {
    const expandedPath = targetPath.startsWith('~') ? targetPath.replace(/^~(?=$|\/)/, homedir()) : targetPath;
    const error = await shell.openPath(expandedPath);
    if (error) throw new Error(error);
    return { success: true };
  });
  ipcMain.handle('select-files', async () => {
    const result = await dialog.showOpenDialog({ properties: ['openFile', 'multiSelections'] });
    return result.canceled ? [] : result.filePaths;
  });
  ipcMain.handle('select-plugin-source', async () => {
    const result = await dialog.showOpenDialog({
      title: 'Selecione um plugin Codex/Claude',
      properties: ['openFile', 'openDirectory'],
      filters: [{ name: 'Plugin ZIP', extensions: ['zip'] }],
    });
    return result.canceled ? null : (result.filePaths[0] ?? null);
  });
  ipcMain.handle('get-desktop-sources', () => listDesktopSources());
  ipcMain.handle('get-screen-access', () => getScreenAccess());
  ipcMain.handle('set-pending-desktop-capture-source', (_event, sourceId: string | null) => {
    pendingDesktopCaptureSourceId = sourceId;
  });
  ipcMain.handle('inject-cookies', async (_event, input: Partial<BrowserCookieImportRequest> | BrowserCookie[]) => {
    const cookies = Array.isArray(input) ? input : (input.cookies ?? []);
    const partition = Array.isArray(input) ? DEFAULT_BROWSER_PARTITION : normalizeBrowserPartition(input.partition);
    const s = session.fromPartition(partition);
    for (const cookie of cookies) {
      const domain = cookie.domain;
      const cleanDomain = domain.startsWith('.') ? domain.substring(1) : domain;
      const protocol = cookie.secure ? 'https' : 'http';
      const url = `${protocol}://${cleanDomain}${cookie.path}`;
      try {
        await s.cookies.set({
          url,
          name: cookie.name,
          value: cookie.value,
          domain: cookie.domain,
          path: cookie.path,
          secure: cookie.secure,
          httpOnly: cookie.httpOnly,
          expirationDate: cookie.expirationDate,
        });
      } catch (err) {
        // Log locally in main process console
        console.error(`Failed to set cookie ${cookie.name} for URL ${url}:`, err);
      }
    }
    return { success: true };
  });
  ipcMain.handle('capture-webview', async (_event, wcId: number) => {
    const wc = webContents.fromId(wcId);
    if (!wc) throw new Error(`WebContents not found for ID ${wcId}`);
    const image = await wc.capturePage();
    return image.toDataURL();
  });

  // Electron 17+ requires a display-media handler. The renderer sets
  // `pendingDesktopCaptureSourceId` via IPC, then calls getDisplayMedia().
  session.defaultSession?.setDisplayMediaRequestHandler?.(
    async (request, callback) => {
      try {
        const sources = await desktopCapturer.getSources({ types: ['screen', 'window'] });
        const selected = pendingDesktopCaptureSourceId ? sources.find((source) => source.id === pendingDesktopCaptureSourceId) : sources[0];
        pendingDesktopCaptureSourceId = null;
        if (!selected) {
          callback({});
          return;
        }
        callback({
          video: selected,
          audio: request.audioRequested ? 'loopback' : undefined,
        });
      } catch {
        pendingDesktopCaptureSourceId = null;
        callback({});
      }
    },
    { useSystemPicker: false },
  );

  createWindow();

  app.on('before-quit', () => {
    autoUpdates.stop();
    ipcMain.removeHandler('get-app-version');
    ipcMain.removeHandler('get-auto-update-state');
    ipcMain.removeHandler('restart-to-update');
    ipcMain.removeHandler('open-path');
    ipcMain.removeHandler('select-files');
    ipcMain.removeHandler('get-desktop-sources');
    ipcMain.removeHandler('get-screen-access');
    ipcMain.removeHandler('set-pending-desktop-capture-source');
    ipcMain.removeHandler('inject-cookies');
    ipcMain.removeHandler('capture-webview');
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
