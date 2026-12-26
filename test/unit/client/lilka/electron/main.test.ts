import { beforeEach, describe, expect, it, type Mock, mock } from 'bun:test';
import { join } from 'node:path';
import { createTestRuntimeEnvironment } from '../../../../scripts/lib/test-runtime-environment.mjs';

// --- Electron mocks ---

type AppEventHandler = () => void;
type IpcHandler = (...args: any[]) => any;

// Track event handlers registered via app.on / app.whenReady
const appEventHandlers: Record<string, AppEventHandler[]> = {};
let resolveWhenReady: (() => void) | null = null;

// Track BrowserWindow instances and their method calls
let browserWindowInstances: Array<{
  options: Record<string, unknown>;
  loadURL: Mock<(url: string) => Promise<void>>;
  loadFile: Mock<(filePath: string) => Promise<void>>;
  webContents: {
    openDevTools: Mock<(opts?: { mode?: string }) => void>;
    on: Mock<(event: string, handler: (...args: unknown[]) => void) => void>;
  };
}> = [];

let allWindowsReturnValue: unknown[] = [];
const appPaths = new Map<string, string>();

const mockApp = {
  setName: mock((_name: string) => {}),
  isPackaged: false,
  commandLine: {
    appendSwitch: mock((_switch: string, _value?: string) => {}),
  },
  whenReady: () =>
    new Promise<void>((resolve) => {
      resolveWhenReady = resolve;
    }),
  on: (event: string, handler: AppEventHandler) => {
    if (!appEventHandlers[event]) {
      appEventHandlers[event] = [];
    }
    appEventHandlers[event].push(handler);
  },
  quit: mock(() => {}),
  getVersion: mock(() => '1.0.0'),
  getAppPath: mock(() => process.cwd()),
  dock: {
    setIcon: mock((_iconPath: string) => {}),
  },
  getPath: mock((name: string) => appPaths.get(name) ?? `/tmp/lilka-test-${name}`),
  setPath: mock((name: string, value: string) => {
    appPaths.set(name, value);
  }),
};

const mockIpcMain = {
  on: mock((_channel: string, _handler: IpcHandler) => {}),
  handle: mock((_channel: string, _handler: IpcHandler) => {}),
  removeHandler: mock((_channel: string) => {}),
  removeAllListeners: mock((_channel: string) => {}),
};

const mockMenu = {
  buildFromTemplate: mock((_template: unknown[]) => ({})),
};

function MockTray(_icon: unknown) {
  return {
    setToolTip: mock((_tip: string) => {}),
    setContextMenu: mock((_menu: unknown) => {}),
    destroy: mock(() => {}),
  };
}

function MockBrowserWindow(options: Record<string, unknown>) {
  const instance = {
    options,
    once: mock((_event: string, _handler: () => void) => {}),
    isDestroyed: () => false,
    loadURL: mock(async (_url: string) => {}),
    loadFile: mock(async (_filePath: string) => {}),
    webContents: {
      id: 1,
      openDevTools: mock((_opts?: { mode?: string }) => {}),
      on: mock((_event: string, _handler: (...args: unknown[]) => void) => {}),
      send: mock((_channel: string, _payload: unknown) => {}),
      isDestroyed: () => false,
      setWindowOpenHandler: mock((_handler: (details: { url: string }) => unknown) => {}),
    },
  };
  browserWindowInstances.push(instance);
  return instance;
}

MockBrowserWindow.getAllWindows = () => allWindowsReturnValue;

// Provide stubs for preload-process exports so the global mock is complete
// when this file is loaded alongside preload.test.ts in the same Bun process.
const mockContextBridge = {
  exposeInMainWorld: mock((_apiKey: string, _api: unknown) => {}),
};

const mockIpcRenderer = {
  sendSync: mock((_channel: string) => ({ appVersion: '1.0.0', localServerUrl: null })),
  invoke: mock(async (_channel: string) => '1.0.0'),
};

const mockShell = {
  openPath: mock(async (_path: string) => ''),
  openExternal: mock(async (_url: string) => {}),
};

const mockBrowserSession = {
  cookies: {
    set: mock(async (_cookie: unknown) => {}),
  },
  on: mock((_event: string, _handler: (...args: unknown[]) => void) => {}),
};

const mockSession = {
  defaultSession: {
    setDisplayMediaRequestHandler: mock((_handler: unknown) => {}),
  },
  fromPartition: mock((_partition: string) => mockBrowserSession),
};

const mockDesktopCapturer = {
  getSources: mock(async (_opts: unknown) => []),
};

const mockSystemPreferences = {
  getMediaAccessStatus: mock((_type: string) => 'granted'),
  getAccentColor: mock(() => '6f4bf2'),
};

const mockScreen = {
  getAllDisplays: mock(() => [{ bounds: { x: 0, y: 0, width: 1440, height: 900 } }]),
  getPrimaryDisplay: mock(() => ({ bounds: { x: 0, y: 0, width: 1440, height: 900 } })),
};

const mockDialog = {
  showOpenDialog: mock(async (_opts: unknown) => ({ canceled: true, filePaths: [] })),
  showSaveDialog: mock(async (_opts: unknown) => ({ canceled: true, filePath: '' })),
  showMessageBox: mock(async (_opts: unknown) => ({ response: 0 })),
  showErrorBox: mock((_title: string, _content: string) => {}),
};

const mockWebContents = {
  fromId: mock((_id: number) => ({
    capturePage: mock(async () => ({
      toDataURL: () => 'data:image/png;base64,mocked_image_data',
    })),
  })),
};

const mockPowerMonitor = { on: mock(() => {}), removeListener: mock(() => {}), getSystemIdleTime: () => 0, getSystemIdleState: () => 'active' };

// Register the electron mock BEFORE importing main.ts
// Include ALL electron exports to avoid cross-file mock conflicts in Bun
mock.module('electron', () => ({
  default: {
    app: mockApp,
    BrowserWindow: MockBrowserWindow,
    ipcMain: mockIpcMain,
    contextBridge: mockContextBridge,
    ipcRenderer: mockIpcRenderer,
    shell: mockShell,
    session: mockSession,
    desktopCapturer: mockDesktopCapturer,
    systemPreferences: mockSystemPreferences,
    dialog: mockDialog,
    webContents: mockWebContents,
    screen: mockScreen,
    powerMonitor: mockPowerMonitor,
    Menu: mockMenu,
    Tray: MockTray,
    nativeImage: {
      createFromBuffer: () => ({}),
      createFromPath: () => ({}),
      createFromDataURL: () => ({ setTemplateImage: () => {} }),
    },
  },
  app: mockApp,
  BrowserWindow: MockBrowserWindow,
  ipcMain: mockIpcMain,
  contextBridge: mockContextBridge,
  ipcRenderer: mockIpcRenderer,
  shell: mockShell,
  session: mockSession,
  desktopCapturer: mockDesktopCapturer,
  systemPreferences: mockSystemPreferences,
  dialog: mockDialog,
  webContents: mockWebContents,
  screen: mockScreen,
  powerMonitor: mockPowerMonitor,
  Menu: mockMenu,
  Tray: MockTray,
  nativeImage: {
    createFromBuffer: () => ({}),
    createFromPath: () => ({}),
    createFromDataURL: () => ({ setTemplateImage: () => {} }),
  },
}));

// --- Helpers ---

function resetState() {
  for (const key of Object.keys(appEventHandlers)) {
    delete appEventHandlers[key];
  }
  resolveWhenReady = null;
  browserWindowInstances = [];
  allWindowsReturnValue = [];
  mockApp.quit.mockClear();
  mockApp.getVersion.mockClear();
  mockApp.getPath.mockClear();
  mockApp.setPath.mockClear();
  appPaths.clear();
  mockIpcMain.handle.mockClear();
  mockSession.fromPartition.mockClear();
  mockBrowserSession.cookies.set.mockClear();
  mockShell.openExternal.mockClear();

  // Clear module cache so next import re-executes module-level code
  for (const key of Object.keys(require.cache)) {
    if (key.includes('electron/main')) {
      delete require.cache[key];
    }
  }
}

/**
 * Imports main.ts fresh (registers all handlers), then fires whenReady.
 * Returns the first BrowserWindow instance created.
 */
async function loadMainAndReady() {
  // Dynamic import to trigger module-level code (app.whenReady, app.on)
  await import('@/client/lilka/electron/main.js');

  // Simulate Electron calling the whenReady callback
  if (resolveWhenReady) {
    resolveWhenReady();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  return browserWindowInstances[0];
}

// --- Tests ---

describe('Electron Main Process', () => {
  beforeEach(() => {
    resetState();
  });

  it('keeps Electron user data and logs under the isolated runtime directory', async () => {
    const runtime = createTestRuntimeEnvironment();
    const previousDataDirectory = process.env.LILKA_DATA_DIR;
    process.env.LILKA_DATA_DIR = runtime.directory;
    try {
      await loadMainAndReady();
      expect(mockApp.getPath('userData')).toBe(join(runtime.directory, 'electron'));
      expect(mockApp.getPath('logs')).toBe(join(runtime.directory, 'logs'));
      expect(process.env.LILKA_DATA_DIR).toBe(runtime.directory);
    } finally {
      if (previousDataDirectory === undefined) delete process.env.LILKA_DATA_DIR;
      else process.env.LILKA_DATA_DIR = previousDataDirectory;
      runtime.cleanup();
    }
  });

  describe('BrowserWindow creation', () => {
    it('creates a BrowserWindow with correct dimensions (1280x800)', async () => {
      const win = await loadMainAndReady();
      expect(win).toBeDefined();
      expect(win.options.width).toBe(1280);
      expect(win.options.height).toBe(800);
    });

    it('sets minimum dimensions to 800x600', async () => {
      const win = await loadMainAndReady();
      expect(win.options.minWidth).toBe(800);
      expect(win.options.minHeight).toBe(600);
    });

    it('uses an integrated macOS titlebar', async () => {
      const win = await loadMainAndReady();
      expect(win.options.titleBarStyle).toBe('hiddenInset');
      expect(win.options.trafficLightPosition).toEqual({ x: 16, y: 13 });
      expect(win.options.backgroundColor).toBe('#fbf9fb');
    });

    it('disables nodeIntegration in webPreferences', async () => {
      const win = await loadMainAndReady();
      const prefs = win.options.webPreferences as Record<string, unknown>;
      expect(prefs.nodeIntegration).toBe(false);
    });

    it('enables contextIsolation in webPreferences', async () => {
      const win = await loadMainAndReady();
      const prefs = win.options.webPreferences as Record<string, unknown>;
      expect(prefs.contextIsolation).toBe(true);
    });

    it('sets preload path in webPreferences', async () => {
      const win = await loadMainAndReady();
      const prefs = win.options.webPreferences as Record<string, unknown>;
      expect(prefs.preload).toBeDefined();
      expect(typeof prefs.preload).toBe('string');
      expect((prefs.preload as string).endsWith('preload.js')).toBe(true);
    });

    it('does not open DevTools by default', async () => {
      delete process.env.LILKA_ELECTRON_DEVTOOLS;

      const win = await loadMainAndReady();
      expect(win.webContents.openDevTools).not.toHaveBeenCalled();
    });

    it('opens DevTools in detached mode when LILKA_ELECTRON_DEVTOOLS=1', async () => {
      process.env.LILKA_ELECTRON_DEVTOOLS = '1';

      try {
        const win = await loadMainAndReady();
        expect(win.webContents.openDevTools).toHaveBeenCalledWith({ mode: 'detach' });
      } finally {
        delete process.env.LILKA_ELECTRON_DEVTOOLS;
      }
    });

    it('registers did-attach-webview handler on main webContents', async () => {
      const win = await loadMainAndReady();
      expect(win.webContents.on).toHaveBeenCalledWith('did-attach-webview', expect.any(Function));
    });
  });

  describe('Webview popup handling', () => {
    function getDidAttachWebviewHandler(win: (typeof browserWindowInstances)[number]) {
      const call = win.webContents.on.mock.calls.find(([event]) => event === 'did-attach-webview');
      expect(call).toBeDefined();
      return call?.[1] as (
        event: unknown,
        webContents: {
          setWindowOpenHandler: Mock<(handler: (details: { url: string }) => { action: string }) => void>;
          on: Mock<(event: string, handler: (...args: unknown[]) => void) => void>;
        },
      ) => void;
    }

    it('opens external http(s) URLs in the system browser and denies new windows', async () => {
      const win = await loadMainAndReady();
      const attachHandler = getDidAttachWebviewHandler(win);

      const webviewContents = {
        session: { partition: 'persist:acp-login' },
        loadURL: mock((_url: string) => {}),
        setWindowOpenHandler: mock((_handler: (details: { url: string }) => { action: string }) => {}),
        on: mock((_event: string, _handler: (...args: unknown[]) => void) => {}),
      };

      attachHandler?.({}, webviewContents);

      expect(webviewContents.setWindowOpenHandler).toHaveBeenCalled();
      const windowOpenHandler = webviewContents.setWindowOpenHandler.mock.calls[0][0];

      const result = windowOpenHandler({ url: 'https://example.com/popup' });
      expect(result).toEqual({ action: 'deny' });
      expect(mockShell.openExternal).toHaveBeenCalledWith('https://example.com/popup');
      expect(webviewContents.loadURL).not.toHaveBeenCalled();
    });

    it('opens http(s) popup targets as new work browser tabs via the host renderer', async () => {
      const win = await loadMainAndReady();
      const attachHandler = getDidAttachWebviewHandler(win);

      const willAttach = win.webContents.on.mock.calls.find(([event]) => event === 'will-attach-webview')?.[1];
      willAttach?.({}, { partition: 'persist:lilka-project-browser:project-123' }, {});
      const hostWebContents = { send: mock((_channel: string, _payload: unknown) => {}), isDestroyed: () => false };
      const webviewContents = {
        id: 7,
        session: mockBrowserSession,
        hostWebContents,
        loadURL: mock((_url: string) => {}),
        setWindowOpenHandler: mock((_handler: (details: { url: string }) => { action: string }) => {}),
        on: mock((_event: string, _handler: (...args: unknown[]) => void) => {}),
        once: mock((_event: string, _handler: (...args: unknown[]) => void) => {}),
        isDestroyed: () => false,
        isCurrentlyAudible: () => false,
      };

      attachHandler?.({}, webviewContents);
      const windowOpenHandler = webviewContents.setWindowOpenHandler.mock.calls[0][0];

      const result = windowOpenHandler({ url: 'https://example.com/docs' });
      expect(result).toEqual({ action: 'deny' });
      expect(hostWebContents.send).toHaveBeenCalledWith('work-browser-open-url', {
        projectId: 'project-123',
        url: 'https://example.com/docs',
        openInNewTab: true,
      });
      expect(webviewContents.loadURL).not.toHaveBeenCalled();
      expect(mockShell.openExternal).not.toHaveBeenCalled();
    });

    it('allows about:blank and data: URLs for in-webview flows', async () => {
      const win = await loadMainAndReady();
      const attachHandler = getDidAttachWebviewHandler(win);

      const webviewContents = {
        session: { partition: 'persist:acp-login' },
        loadURL: mock((_url: string) => {}),
        setWindowOpenHandler: mock((_handler: (details: { url: string }) => { action: string }) => {}),
        on: mock((_event: string, _handler: (...args: unknown[]) => void) => {}),
      };

      attachHandler?.({}, webviewContents);
      const windowOpenHandler = webviewContents.setWindowOpenHandler.mock.calls[0][0];

      expect(windowOpenHandler({ url: 'about:blank' })).toEqual({ action: 'allow' });
      expect(windowOpenHandler({ url: 'data:text/html,hello' })).toEqual({ action: 'allow' });
      expect(mockShell.openExternal).not.toHaveBeenCalled();
    });
  });

  describe('Dev mode (VITE_DEV_SERVER_URL set)', () => {
    it('calls loadURL with the Vite dev server URL', async () => {
      const devUrl = 'http://localhost:5173';
      process.env.VITE_DEV_SERVER_URL = devUrl;

      try {
        const win = await loadMainAndReady();
        expect(win.loadURL).toHaveBeenCalledWith(devUrl);
        expect(win.loadFile).not.toHaveBeenCalled();
      } finally {
        delete process.env.VITE_DEV_SERVER_URL;
      }
    });
  });

  describe('Prod mode (VITE_DEV_SERVER_URL not set)', () => {
    it('calls loadFile with static file path', async () => {
      delete process.env.VITE_DEV_SERVER_URL;

      const win = await loadMainAndReady();
      expect(win.loadFile).toHaveBeenCalled();
      expect(win.loadURL).not.toHaveBeenCalled();

      const filePath = win.loadFile.mock.calls[0][0] as string;
      expect(filePath).toContain('index.html');
    });
  });

  describe('window-all-closed event', () => {
    it('quits the app on Linux', async () => {
      const originalPlatform = process.platform;
      Object.defineProperty(process, 'platform', { value: 'linux', configurable: true });

      try {
        await loadMainAndReady();

        const handlers = appEventHandlers['window-all-closed'];
        expect(handlers).toBeDefined();
        expect(handlers.length).toBeGreaterThan(0);

        handlers[0]();
        expect(mockApp.quit).toHaveBeenCalled();
      } finally {
        Object.defineProperty(process, 'platform', { value: originalPlatform, configurable: true });
      }
    });

    it('quits the app on Windows', async () => {
      const originalPlatform = process.platform;
      Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });

      try {
        await loadMainAndReady();

        const handlers = appEventHandlers['window-all-closed'];
        expect(handlers).toBeDefined();

        handlers[0]();
        expect(mockApp.quit).toHaveBeenCalled();
      } finally {
        Object.defineProperty(process, 'platform', { value: originalPlatform, configurable: true });
      }
    });

    it('does NOT quit the app on macOS', async () => {
      const originalPlatform = process.platform;
      Object.defineProperty(process, 'platform', { value: 'darwin', configurable: true });

      try {
        await loadMainAndReady();

        const handlers = appEventHandlers['window-all-closed'];
        expect(handlers).toBeDefined();

        handlers[0]();
        expect(mockApp.quit).not.toHaveBeenCalled();
      } finally {
        Object.defineProperty(process, 'platform', { value: originalPlatform, configurable: true });
      }
    });
  });

  describe('activate event (macOS)', () => {
    it('recreates window when no windows exist', async () => {
      await loadMainAndReady();

      // 1 window was created during whenReady
      expect(browserWindowInstances.length).toBe(1);

      // Simulate no windows open
      allWindowsReturnValue = [];

      // Fire the activate handler (registered inside whenReady)
      const activateHandlers = appEventHandlers.activate;
      expect(activateHandlers).toBeDefined();
      expect(activateHandlers.length).toBeGreaterThan(0);

      activateHandlers[0]();

      // A second window should have been created
      expect(browserWindowInstances.length).toBe(2);
    });

    it('does NOT recreate window when windows already exist', async () => {
      await loadMainAndReady();

      expect(browserWindowInstances.length).toBe(1);

      // Simulate a window still open
      allWindowsReturnValue = [{ id: 1 }];

      const activateHandlers = appEventHandlers.activate;
      expect(activateHandlers).toBeDefined();

      activateHandlers[0]();

      // No new window should be created
      expect(browserWindowInstances.length).toBe(1);
    });
  });

  describe('IPC handlers', () => {
    it('registers get-app-version IPC handler', async () => {
      await loadMainAndReady();

      expect(mockIpcMain.handle).toHaveBeenCalled();
      const call = mockIpcMain.handle.mock.calls[0];
      expect(call[0]).toBe('get-app-version');
      expect(typeof call[1]).toBe('function');
    });

    it('get-app-version handler returns app version', async () => {
      await loadMainAndReady();

      const handler = mockIpcMain.handle.mock.calls[0][1] as IpcHandler;
      const version = handler();
      expect(version).toBe('1.0.0');
    });

    it('injects browser cookies into the requested project partition', async () => {
      await loadMainAndReady();

      const call = mockIpcMain.handle.mock.calls.find(([channel]) => channel === 'inject-cookies');
      expect(call).toBeDefined();

      const handler = call?.[1] as IpcHandler;
      await handler(null, {
        partition: 'persist:lilka-project-browser:project-123',
        cookies: [
          {
            domain: '.example.com',
            name: 'sid',
            value: 'abc',
            path: '/',
            secure: true,
            httpOnly: true,
            expirationDate: 123456,
          },
        ],
      });

      expect(mockSession.fromPartition).toHaveBeenCalledWith('persist:lilka-project-browser:project-123');
      expect(mockBrowserSession.cookies.set).toHaveBeenCalledWith({
        url: 'https://example.com/',
        name: 'sid',
        value: 'abc',
        domain: '.example.com',
        path: '/',
        secure: true,
        httpOnly: true,
        expirationDate: 123456,
      });
    });

    it('falls back to the global Lilka browser partition for invalid cookie partitions', async () => {
      await loadMainAndReady();

      const call = mockIpcMain.handle.mock.calls.find(([channel]) => channel === 'inject-cookies');
      const handler = call?.[1] as IpcHandler;
      await handler(null, { partition: 'persist:other-app', cookies: [] });

      expect(mockSession.fromPartition).toHaveBeenCalledWith('persist:lilka-browser-global');
    });
  });
});
