import { homedir } from 'node:os';
import path from 'node:path';
import { app, BrowserWindow, ipcMain, shell } from 'electron';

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

  createWindow();

  app.on('before-quit', () => {
    ipcMain.removeHandler('get-app-version');
    ipcMain.removeHandler('open-path');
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
