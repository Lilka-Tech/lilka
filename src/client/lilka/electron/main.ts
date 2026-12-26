import { randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import type { Event as ElectronEvent, WebContents } from 'electron';
import { app, BrowserWindow, desktopCapturer, dialog, ipcMain, session, shell, systemPreferences, webContents } from 'electron';
import { extractWorkBrowserProjectId, isWorkBrowserPartition } from '../features/projects/views/browser/workBrowserPartition';
import type { AutoUpdateState, BrowserCookie, BrowserCookieImportRequest } from '../types/electron';
import { AmbientDesktopController, focusMainWindowRoute } from './ambient/ambient-controller';
import { type AutoUpdateController, startAutoUpdates } from './auto-update';
import { AutoUpdatePreferencesStore } from './auto-update-preferences';
import { resolveDesktopDataDirectory } from './desktop-data-directory';
import { type DesktopRuntimeController, resolveDesktopCodingAgentsOrigin, resolveDesktopPlatformApiOrigin, startDesktopRuntime } from './desktop-runtime';
import { HistoryObserver } from './history-observer';
import { ensureWorkBrowserProfileMigrated } from './migrate-work-browser-profile';
import { resolveElectronCompanionScript } from './resolve-electron-companion-path';
import { createWorkBrowserHost, setWorkBrowserCommandLogger, startWorkBrowserBridge } from './work-browser-bridge';
import { attachGuestLifecycle, markGuestProtection, readGuestProtection } from './work-browser-guest-lifecycle';
import { closeAllHeadlessWorkBrowsers, closeHeadlessWorkBrowser } from './work-browser-headless';
import { registerWorkBrowserIpcHandlers, unregisterWorkBrowserIpcHandlers } from './work-browser-ipc';
import {
  applyWorkBrowserSessionConfig,
  attachWorkBrowserGuestObservers,
  rememberWorkBrowserSession,
  workBrowserContentsPartition,
} from './work-browser-session';
import { registerWorkBrowserTab, unregisterWorkBrowserTab, updateWorkBrowserTabMeta } from './work-browser-tab-registry';
import { applyWorkBrowserWebMcpToGuest, registerWorkBrowserWebMcpCommandLine } from './work-browser-webmcp';

const MAIN_PRELOAD_PATH = resolveElectronCompanionScript('preload.js');
const WEBVIEW_GUEST_PRELOAD_PATH = resolveElectronCompanionScript('webview-guest-preload.js');
if (!existsSync(MAIN_PRELOAD_PATH)) {
  console.error(`[electron-main] Missing preload script at ${MAIN_PRELOAD_PATH}; window.electronAPI will be unavailable.`);
}

// Keep native menus and OS-facing labels independent of the bundle filename.
// The bundle extension is packaging metadata, not the product's display name.
app.setName('Lilka');

const desktopDataDirectory = resolveDesktopDataDirectory();
if (app.isPackaged) process.env.LILKA_HISTORY_BRIDGE_TOKEN ??= randomBytes(32).toString('hex');
process.env.LILKA_DATA_DIR = desktopDataDirectory;
mkdirSync(desktopDataDirectory, { recursive: true });
app.setPath('userData', path.join(desktopDataDirectory, 'electron'));
app.setPath('logs', path.join(desktopDataDirectory, 'logs'));

process.on('uncaughtExceptionMonitor', (error) => {
  appendMainLog('desktop-uncaught-exception', { message: error.message, stack: error.stack });
});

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

registerWorkBrowserWebMcpCommandLine();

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
  const workBrowserGuest = isWorkBrowserPartition(workBrowserContentsPartition(contents));
  if (workBrowserGuest) applyWorkBrowserWebMcpToGuest(contents);

  contents.setWindowOpenHandler(({ url, disposition, features }) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      if (workBrowserGuest) {
        const partition = workBrowserContentsPartition(contents);
        // Explicit `window.open(..., 'width=...')` popups (e.g. Microsoft/Google/Okta OAuth flows)
        // require a real window with `window.opener` sharing the same project session partition.
        const isAuthOrExplicitPopup = disposition === 'new-window' || Boolean(features?.trim());
        if (isAuthOrExplicitPopup) {
          return {
            action: 'allow',
            overrideBrowserWindowOptions: {
              width: 540,
              height: 700,
              autoHideMenuBar: true,
              webPreferences: {
                partition,
                contextIsolation: true,
                nodeIntegration: false,
              },
            },
          };
        }
        const projectId = extractWorkBrowserProjectId(partition);
        const host = contents.hostWebContents;
        if (projectId && host && !host.isDestroyed()) {
          host.send('work-browser-open-url', { projectId, url, openInNewTab: true });
          return { action: 'deny' };
        }
        void contents.loadURL(url);
        return { action: 'deny' };
      }
      void shell.openExternal(url);
      return { action: 'deny' };
    }
    if (url === 'about:blank' || url.startsWith('data:')) {
      if (workBrowserGuest) {
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            width: 540,
            height: 700,
            autoHideMenuBar: true,
            webPreferences: {
              partition: workBrowserContentsPartition(contents),
              contextIsolation: true,
              nodeIntegration: false,
            },
          },
        };
      }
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

// Packaged builds get their icon from `src/assets/packaging/icon.icns` / `icon.ico`
// via electron-builder. Resolving it here covers the dev/unpackaged window icon on
// Windows/Linux and the macOS Dock icon during local development.
function resolveAppIconPath(): string | undefined {
  const candidates = [
    path.join(__dirname, '../../../../src/assets/packaging/icon.png'),
    path.join(process.cwd(), 'src/assets/packaging/icon.png'),
    path.join(app.getAppPath(), 'src/assets/packaging/icon.png'),
  ];
  return candidates.find((candidate) => existsSync(candidate));
}

function createWindow(): BrowserWindow {
  const appIconPath = resolveAppIconPath();
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    backgroundColor: '#fbf9fb',
    titleBarStyle: 'hiddenInset',
    ...(appIconPath ? { icon: appIconPath } : {}),
    trafficLightPosition: {
      x: 16,
      y: 13,
    },
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: MAIN_PRELOAD_PATH,
      webviewTag: true,
    },
  });

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;

  if (devServerUrl) {
    let retryCount = 0;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    const loadDevServer = (): void => {
      if (win.isDestroyed()) return;
      void win.loadURL(devServerUrl).catch(() => undefined);
    };
    win.webContents.on('did-fail-load', (_event, errorCode, _description, _url, isMainFrame) => {
      if (!isMainFrame || errorCode === -3 || retryCount >= 20) return;
      retryCount += 1;
      retryTimer = setTimeout(loadDevServer, 250);
    });
    win.once('closed', () => {
      if (retryTimer) clearTimeout(retryTimer);
    });
    loadDevServer();
  } else {
    void win.loadFile(path.join(__dirname, '../../../../dist/index.html'));
  }

  if (process.env.LILKA_ELECTRON_DEVTOOLS === '1') {
    win.webContents.openDevTools({ mode: 'detach' });
  }

  win.webContents.on('will-attach-webview', (_event, preferences, params) => {
    const partition = preferences.partition ?? params.partition ?? '';
    if (isWorkBrowserPartition(partition)) {
      const targetSession = session.fromPartition(partition);
      rememberWorkBrowserSession(targetSession, partition);
      const projectId = extractWorkBrowserProjectId(partition);
      if (projectId) applyWorkBrowserSessionConfig(targetSession, projectId);
    }
  });

  win.webContents.on('did-attach-webview', (_event, webContents) => {
    configureWebviewContents(webContents);
    const partition = workBrowserContentsPartition(webContents);
    if (isWorkBrowserPartition(partition)) {
      attachGuestLifecycle(webContents, win.webContents);
      const projectId = extractWorkBrowserProjectId(partition);
      if (projectId) attachWorkBrowserGuestObservers(webContents, projectId);
    }
  });

  // Any window.open(http/https) from the renderer (e.g. the Lilka Free wizard
  // opening API-key sites) must go to the user's default browser, never a new
  // Electron window. `about:blank`/`data:` are allowed for the transient popup
  // some flows create before setting location.href.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      void shell.openExternal(url);
      return { action: 'deny' };
    }
    if (url === 'about:blank' || url.startsWith('data:')) {
      return { action: 'allow' };
    }
    return { action: 'deny' };
  });

  return win;
}

/** Starts the token-protected loopback bridge used by the Work Browser tools. */
async function setupWorkBrowserBridge(): Promise<void> {
  try {
    setWorkBrowserCommandLogger((message, details) => appendMainLog(message, details));
    const host = createWorkBrowserHost(() => BrowserWindow.getAllWindows());
    const bridge = await startWorkBrowserBridge(host);
    mkdirSync(desktopDataDirectory, { recursive: true });
    writeFileSync(path.join(desktopDataDirectory, 'work-browser-bridge.json'), JSON.stringify({ host: bridge.host, port: bridge.port, token: bridge.token }), {
      mode: 0o600,
    });
    app.on('before-quit', () => bridge.close());
  } catch (error) {
    console.error('[work-browser] Failed to start bridge:', error);
  }
}

let desktopRuntime: DesktopRuntimeController | null = null;
let activeAmbientController: AmbientDesktopController | null = null;
let shuttingDown = false;
let _shutdownPromise: Promise<void> | null = null;
let readyToQuit = false;
let devOrphanTimer: ReturnType<typeof setInterval> | null = null;

function handleLastMainWindowClosed(): void {
  activeAmbientController?.hideTransientWindows();
  if (!app.isPackaged && process.env.VITE_DEV_SERVER_URL) {
    app.quit();
  }
}

function findMainAppWindow(): BrowserWindow | undefined {
  return BrowserWindow.getAllWindows().find((win) => {
    const destroyed = typeof win.isDestroyed === 'function' ? win.isDestroyed() : false;
    if (destroyed) return false;
    return typeof win.isResizable === 'function' ? win.isResizable() : true;
  });
}

function openMainAppWindow(onLastMainWindowClosed?: () => void): BrowserWindow {
  const win = createWindow();
  win.once('closed', () => {
    if (!findMainAppWindow()) onLastMainWindowClosed?.();
  });
  return win;
}

function clearDevOrphanGuard(): void {
  if (!devOrphanTimer) return;
  clearInterval(devOrphanTimer);
  devOrphanTimer = null;
}

function startDevOrphanGuard(onOrphaned: () => void): void {
  if (app.isPackaged || process.platform === 'win32') return;
  const initialPpid = process.ppid;
  if (!initialPpid || initialPpid <= 1) return;
  devOrphanTimer = setInterval(() => {
    if (process.ppid <= 1) {
      clearDevOrphanGuard();
      onOrphaned();
    }
  }, 1_500);
  devOrphanTimer.unref?.();
}

function registerProcessTerminationGuards(onTerminate: () => void): () => void {
  let forceExitTimer: ReturnType<typeof setTimeout> | null = null;
  const triggerQuit = () => {
    clearDevOrphanGuard();
    onTerminate();
    app.quit();
    forceExitTimer ??= setTimeout(() => app.exit(0), 2_500);
    forceExitTimer.unref?.();
  };
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
    process.on(signal, triggerQuit);
  }
  startDevOrphanGuard(triggerQuit);
  return () => {
    clearDevOrphanGuard();
    if (forceExitTimer) {
      clearTimeout(forceExitTimer);
      forceExitTimer = null;
    }
  };
}

function appendMainLog(message: string, details: Record<string, unknown> = {}): void {
  if (!app.isPackaged || typeof app.getPath !== 'function') return;
  const logsPath = app.getPath('logs');
  mkdirSync(logsPath, { recursive: true });
  appendFileSync(path.join(logsPath, 'lilka-main.log'), `${JSON.stringify({ timestamp: new Date().toISOString(), message, ...details })}\n`);
}

const singleInstance = typeof app.requestSingleInstanceLock !== 'function' || app.requestSingleInstanceLock();
if (!singleInstance) app.quit();

app.on('second-instance', () => {
  const win = findMainAppWindow();
  if (!win) {
    openMainAppWindow(handleLastMainWindowClosed);
    return;
  }
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
});

app.whenReady().then(async () => {
  if (!singleInstance) return;
  if (process.platform === 'darwin' && !app.isPackaged) {
    const dockIconPath = resolveAppIconPath();
    if (dockIconPath) app.dock?.setIcon(dockIconPath);
  }
  const version = app.getVersion();
  appendMainLog('desktop-starting', { version, platform: process.platform, arch: process.arch });

  if (app.isPackaged) {
    try {
      desktopRuntime = await startDesktopRuntime({
        packaged: true,
        resourcesPath: process.resourcesPath,
        userDataPath: desktopDataDirectory,
        reuseLegacyServer: false,
        logsPath: app.getPath('logs'),
        version,
        onUnexpectedExit: ({ code, signal, logPath }) => {
          if (shuttingDown) return;
          appendMainLog('desktop-server-exited', { code, signal, logPath });
          void dialog.showMessageBox({
            type: 'warning',
            title: 'Lilka is recovering its backend',
            message: 'The local service failed repeatedly. Lilka will keep trying to restart it automatically.',
            detail: `The interface may be temporarily unavailable. See the log at ${logPath}.`,
          });
        },
      });
      appendMainLog('desktop-server-ready', { pid: desktopRuntime.pid, owned: desktopRuntime.owned });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      appendMainLog('desktop-server-start-failed', { error: message });
      await dialog.showMessageBox({
        type: 'error',
        title: 'Lilka could not start',
        message,
        detail: `See the logs at ${app.getPath('logs')}.`,
      });
      app.quit();
      return;
    }
  }

  const broadcastAutoUpdateState = (state: AutoUpdateState) => {
    for (const win of BrowserWindow.getAllWindows()) win.webContents.send('auto-update-state', state);
  };
  let autoUpdates: AutoUpdateController | null = null;
  const autoUpdatePreferences = new AutoUpdatePreferencesStore(app.getPath('userData'));
  ipcMain.handle('get-app-version', () => app.getVersion());
  // Expose the dynamic local server origin so the renderer targets the exact
  // port the desktop backend bound to (decoupled from any fixed port). Returns
  // null in dev/unpackaged, where the Vite proxy handles routing.
  ipcMain.handle('get-local-server-url', () => desktopRuntime?.baseUrl ?? null);
  const historyObserver = new HistoryObserver(
    desktopRuntime?.baseUrl ?? 'http://127.0.0.1:3000',
    desktopRuntime?.owned ? process.env.LILKA_HISTORY_BRIDGE_TOKEN : undefined,
    desktopDataDirectory,
  );
  historyObserver.start();
  const ambientController = new AmbientDesktopController(
    desktopRuntime?.baseUrl ?? `http://127.0.0.1:${process.env.LILKA_SERVER_PORT ?? '3000'}`,
    MAIN_PRELOAD_PATH,
    focusMainWindowRoute,
  );
  activeAmbientController = ambientController;
  ambientController.start();
  ipcMain.handle('history-select-surface', async (event, id: string | null) => {
    if (event.sender.getType() !== 'window' || event.senderFrame !== event.sender.mainFrame || !BrowserWindow.fromWebContents(event.sender))
      throw new Error('History selection requires the application window');
    if (id !== null) {
      if (typeof id !== 'string' || !(await listDesktopSources()).some((source) => source.id === id)) throw new Error('Capture surface is no longer available');
    }
    historyObserver.selectSurface(id);
    return historyObserver.status();
  });
  ipcMain.handle('history-capture-status', (event) => {
    if (event.sender.getType() !== 'window' || event.senderFrame !== event.sender.mainFrame) throw new Error('History status requires the application window');
    return historyObserver.status();
  });
  // Synchronous bootstrap channel: the preload must expose appVersion and the
  // dynamic local server URL synchronously, because the renderer resolves the
  // tRPC URL at module-import time. An async invoke would race that.
  ipcMain.on('get-desktop-bootstrap', (event) => {
    event.returnValue = {
      appVersion: app.getVersion(),
      localServerUrl: desktopRuntime?.baseUrl ?? null,
      platformApiOrigin: resolveDesktopPlatformApiOrigin(app.isPackaged),
      codingAgentsApiOrigin: resolveDesktopCodingAgentsOrigin(app.isPackaged),
      workBrowserWebviewPreloadPath: WEBVIEW_GUEST_PRELOAD_PATH,
    };
  });
  ipcMain.handle('get-auto-update-state', () => autoUpdates?.getState() ?? { status: 'unavailable' });
  ipcMain.handle('restart-to-update', () => autoUpdates?.restartToUpdate() ?? false);
  ipcMain.handle('get-auto-update-preferences', () => autoUpdates?.getPreferences() ?? autoUpdatePreferences.read());
  ipcMain.handle('update-auto-update-preferences', (_event, patch) => autoUpdates?.updatePreferences(patch) ?? autoUpdatePreferences.write(patch));
  ipcMain.handle('check-for-updates', () => autoUpdates?.checkForUpdates() ?? false);
  ipcMain.handle('download-update', () => autoUpdates?.downloadUpdate() ?? false);
  ipcMain.handle('open-path', async (_event, targetPath: string) => {
    const expandedPath = targetPath.startsWith('~') ? targetPath.replace(/^~(?=$|\/)/, homedir()) : targetPath;
    const error = await shell.openPath(expandedPath);
    if (error) throw new Error(error);
    return { success: true };
  });
  ipcMain.handle('open-external', async (_event, url: string) => {
    // Only http(s) is opened in the OS browser; anything else is rejected so a
    // renderer cannot ask the main process to launch arbitrary schemes.
    if (typeof url !== 'string' || !(url.startsWith('http://') || url.startsWith('https://'))) {
      throw new Error('open-external only accepts http(s) URLs');
    }
    await shell.openExternal(url);
    return { success: true };
  });
  ipcMain.handle('select-files', async () => {
    const result = await dialog.showOpenDialog({ properties: ['openFile', 'multiSelections'] });
    return result.canceled ? [] : result.filePaths;
  });
  ipcMain.handle('select-folder', async (_event, defaultPath?: string) => {
    const expanded = defaultPath?.startsWith('~') ? defaultPath.replace(/^~(?=$|\/)/, homedir()) : defaultPath;
    const result = await dialog.showOpenDialog({
      properties: ['openDirectory', 'createDirectory'],
      defaultPath: expanded || undefined,
    });
    return result.canceled ? null : (result.filePaths[0] ?? null);
  });
  ipcMain.handle('select-plugin-source', async () => {
    const result = await dialog.showOpenDialog({
      title: 'Select a Codex/Claude plugin',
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
  ipcMain.on('work-browser-guest-dirty', (event) => markGuestProtection(event.sender, 'dirty'));
  ipcMain.on('work-browser-guest-ready', (event) => markGuestProtection(event.sender, 'ready'));
  ipcMain.handle('work-browser-guest-protection', (event, id: unknown) => readGuestProtection(event.sender, id));
  ipcMain.handle('ensure-work-browser-profile', async (_event, projectId: unknown) => {
    if (typeof projectId !== 'string') return { migrated: false };
    return ensureWorkBrowserProfileMigrated(projectId);
  });
  ipcMain.handle(
    'work-browser-register-tab',
    (
      _event,
      payload: {
        projectId?: string;
        tabId?: string;
        webContentsId?: number;
        url?: string;
        title?: string;
        active?: boolean;
      },
    ) => {
      if (
        typeof payload.projectId !== 'string' ||
        typeof payload.tabId !== 'string' ||
        typeof payload.webContentsId !== 'number' ||
        typeof payload.url !== 'string'
      ) {
        return { ok: false };
      }
      if (!payload.tabId.startsWith('headless-')) closeHeadlessWorkBrowser(payload.projectId);
      registerWorkBrowserTab({
        projectId: payload.projectId,
        tabId: payload.tabId,
        webContentsId: payload.webContentsId,
        url: payload.url,
        title: typeof payload.title === 'string' ? payload.title : payload.url,
        active: payload.active === true,
      });
      return { ok: true };
    },
  );
  ipcMain.handle(
    'work-browser-update-tab',
    (
      _event,
      payload: {
        projectId?: string;
        tabId?: string;
        url?: string;
        title?: string;
        active?: boolean;
        webContentsId?: number;
      },
    ) => {
      if (typeof payload.projectId !== 'string' || typeof payload.tabId !== 'string') return { ok: false };
      updateWorkBrowserTabMeta(payload.projectId, payload.tabId, {
        ...(typeof payload.url === 'string' ? { url: payload.url } : {}),
        ...(typeof payload.title === 'string' ? { title: payload.title } : {}),
        ...(typeof payload.active === 'boolean' ? { active: payload.active } : {}),
        ...(typeof payload.webContentsId === 'number' ? { webContentsId: payload.webContentsId } : {}),
      });
      return { ok: true };
    },
  );
  ipcMain.handle('work-browser-unregister-tab', (_event, payload: { projectId?: string; tabId?: string }) => {
    if (typeof payload.projectId !== 'string' || typeof payload.tabId !== 'string') return { ok: false };
    unregisterWorkBrowserTab(payload.projectId, payload.tabId);
    return { ok: true };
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
          ...(cookie.sameSite ? { sameSite: cookie.sameSite } : {}),
          expirationDate: cookie.expirationDate,
        });
      } catch (err) {
        // Log locally in main process console
        console.error(`Failed to set cookie ${cookie.name} for URL ${url}:`, err);
      }
    }
    if (cookies.length > 0 && typeof s.cookies.flushStore === 'function') {
      await s.cookies.flushStore().catch(() => undefined);
    }
    return { success: true };
  });
  registerWorkBrowserIpcHandlers();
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

  openMainAppWindow(handleLastMainWindowClosed);
  autoUpdates = startAutoUpdates(
    app.isPackaged,
    broadcastAutoUpdateState,
    (message, details) => appendMainLog(message, details),
    autoUpdatePreferences.read(),
    (patch) => autoUpdatePreferences.write(patch),
    !app.isPackaged || existsSync(path.join(process.resourcesPath, 'app-update.yml')),
    { quitApp: () => app.quit() },
  );

  void setupWorkBrowserBridge();
  const clearTerminationGuards = registerProcessTerminationGuards(() => ambientController.stop());

  app.on('before-quit', (event: ElectronEvent) => {
    clearDevOrphanGuard();
    closeAllHeadlessWorkBrowsers();
    ambientController.stop();
    historyObserver.stop();
    autoUpdates?.stop();
    if (!readyToQuit) {
      // Electron may emit before-quit more than once while windows are closing.
      // Block every attempt until the owned backend tree has actually stopped.
      event.preventDefault();
      shuttingDown = true;
      _shutdownPromise ??= (desktopRuntime?.owned ? desktopRuntime.stop() : Promise.resolve()).finally(() => {
        desktopRuntime = null;
        readyToQuit = true;
        app.quit();
      });
    }
    ipcMain.removeHandler('get-app-version');
    ipcMain.removeHandler('get-local-server-url');
    ipcMain.removeAllListeners('get-desktop-bootstrap');
    ipcMain.removeHandler('get-auto-update-state');
    ipcMain.removeHandler('restart-to-update');
    ipcMain.removeHandler('get-auto-update-preferences');
    ipcMain.removeHandler('update-auto-update-preferences');
    ipcMain.removeHandler('check-for-updates');
    ipcMain.removeHandler('download-update');
    ipcMain.removeHandler('open-path');
    ipcMain.removeHandler('select-files');
    ipcMain.removeHandler('select-folder');
    ipcMain.removeHandler('get-desktop-sources');
    ipcMain.removeHandler('get-screen-access');
    ipcMain.removeHandler('set-pending-desktop-capture-source');
    ipcMain.removeHandler('ensure-work-browser-profile');
    ipcMain.removeHandler('work-browser-register-tab');
    ipcMain.removeHandler('work-browser-update-tab');
    ipcMain.removeHandler('work-browser-unregister-tab');
    ipcMain.removeHandler('inject-cookies');
    ipcMain.removeHandler('capture-webview');
    unregisterWorkBrowserIpcHandlers();
  });

  app.on('will-quit', () => {
    clearTerminationGuards();
    ambientController.stop();
  });

  app.on('activate', () => {
    if (!findMainAppWindow()) openMainAppWindow(handleLastMainWindowClosed);
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
