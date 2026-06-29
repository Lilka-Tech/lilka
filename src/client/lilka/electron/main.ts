import { homedir } from 'node:os';
import path from 'node:path';
import { app, BrowserWindow, desktopCapturer, ipcMain, session, shell, systemPreferences } from 'electron';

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

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    backgroundColor: '#fbf9fb',
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: {
      x: 16,
      y: 16,
    },
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js'),
    },
  });

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;

  if (devServerUrl) {
    win.loadURL(devServerUrl);
  } else {
    win.loadFile(path.join(__dirname, '../../../../dist/index.html'));
  }

  return win;
}

app.whenReady().then(() => {
  ipcMain.handle('get-app-version', () => app.getVersion());
  ipcMain.handle('open-path', async (_event, targetPath: string) => {
    const expandedPath = targetPath.startsWith('~') ? targetPath.replace(/^~(?=$|\/)/, homedir()) : targetPath;
    const error = await shell.openPath(expandedPath);
    if (error) throw new Error(error);
    return { success: true };
  });
  ipcMain.handle('get-desktop-sources', () => listDesktopSources());
  ipcMain.handle('get-screen-access', () => getScreenAccess());
  ipcMain.handle('set-pending-desktop-capture-source', (_event, sourceId: string | null) => {
    pendingDesktopCaptureSourceId = sourceId;
  });

  // Electron 17+ requires a display-media handler. The renderer sets
  // `pendingDesktopCaptureSourceId` via IPC, then calls getDisplayMedia().
  session.defaultSession?.setDisplayMediaRequestHandler?.(async (_request, callback) => {
    try {
      const sources = await desktopCapturer.getSources({ types: ['screen', 'window'] });
      const selected = pendingDesktopCaptureSourceId ? sources.find((source) => source.id === pendingDesktopCaptureSourceId) : sources[0];
      pendingDesktopCaptureSourceId = null;
      callback(selected ? { video: selected } : {});
    } catch {
      pendingDesktopCaptureSourceId = null;
      callback({});
    }
  });

  createWindow();

  app.on('before-quit', () => {
    ipcMain.removeHandler('get-app-version');
    ipcMain.removeHandler('open-path');
    ipcMain.removeHandler('get-desktop-sources');
    ipcMain.removeHandler('get-screen-access');
    ipcMain.removeHandler('set-pending-desktop-capture-source');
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
