import { beforeEach, describe, expect, it, mock } from 'bun:test';

// --- Electron mocks ---

// Capture what gets exposed via contextBridge.exposeInMainWorld
let exposedAPIs: Record<string, unknown> = {};

const mockContextBridge = {
  exposeInMainWorld: mock((apiKey: string, api: unknown) => {
    exposedAPIs[apiKey] = api;
  }),
};

const mockIpcRenderer = {
  sendSync: mock((_channel: string) => ({ appVersion: '1.0.0', localServerUrl: null, platformApiOrigin: 'https://platform.example.test' })),
  invoke: mock(async (_channel: string) => '1.0.0'),
  on: mock((_channel: string, _handler: (...args: unknown[]) => void) => {}),
  removeListener: mock((_channel: string, _handler: (...args: unknown[]) => void) => {}),
};

// Provide stubs for main-process exports so the global mock is complete
// when this file is loaded before main.test.ts in the same Bun process.
const mockApp = {
  whenReady: () => ({
    // biome-ignore lint/suspicious/noThenProperty: mocking Electron's thenable API
    then: (cb: () => void) => {
      cb();
      return { catch: () => {} };
    },
  }),
  on: () => {},
  quit: () => {},
  getVersion: () => '1.0.0',
};

const mockIpcMain = {
  on: () => {},
  handle: () => {},
};

function MockBrowserWindow() {
  return { loadURL: async () => {}, loadFile: async () => {} };
}
MockBrowserWindow.getAllWindows = () => [];

const mockShell = {
  openPath: mock(async (_path: string) => ''),
};

const mockSession = {
  defaultSession: {
    setDisplayMediaRequestHandler: mock((_handler: unknown) => {}),
  },
};

const mockDesktopCapturer = {
  getSources: mock(async (_opts: unknown) => []),
};

const mockSystemPreferences = {
  getMediaAccessStatus: mock((_type: string) => 'granted'),
};

const mockWebContents = {
  fromId: mock((_id: number) => ({
    capturePage: mock(async () => ({
      toDataURL: () => 'data:image/png;base64,mocked_image_data',
    })),
  })),
};

// Register the electron mock BEFORE importing preload.ts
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
    webContents: mockWebContents,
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
  webContents: mockWebContents,
}));

// --- Helpers ---

function resetState() {
  exposedAPIs = {};
  mockContextBridge.exposeInMainWorld.mockClear();
  mockIpcRenderer.invoke.mockClear();

  // Clear module cache so next import re-executes module-level code
  for (const key of Object.keys(require.cache)) {
    if (key.includes('electron/preload')) {
      delete require.cache[key];
    }
  }
}

/**
 * Imports preload.ts fresh and waits for the async initPreload to complete.
 * Returns the exposed electronAPI object.
 */
async function loadPreload(): Promise<Record<string, unknown>> {
  await import('@/client/lilka/electron/preload.js');

  // initPreload is async — give it a tick to resolve the ipcRenderer.invoke promise
  await new Promise((resolve) => setTimeout(resolve, 10));

  return exposedAPIs.electronAPI as Record<string, unknown>;
}

// --- Tests ---

describe('Electron Preload Script', () => {
  beforeEach(() => {
    resetState();
  });

  describe('contextBridge exposure', () => {
    it("calls exposeInMainWorld exactly once with 'electronAPI' key", async () => {
      await loadPreload();

      expect(mockContextBridge.exposeInMainWorld).toHaveBeenCalledTimes(1);
      expect(mockContextBridge.exposeInMainWorld.mock.calls[0][0]).toBe('electronAPI');
    });

    it('exposes only the electronAPI namespace — no other globals', async () => {
      await loadPreload();

      const exposedKeys = Object.keys(exposedAPIs);
      expect(exposedKeys).toEqual(['electronAPI']);
    });
  });

  describe('exposed API properties', () => {
    it('exposes platform property from process.platform', async () => {
      const api = await loadPreload();

      expect(api).toBeDefined();
      expect(api.platform).toBe(process.platform);
    });

    it('exposes appVersion property retrieved via ipcRenderer', async () => {
      const api = await loadPreload();

      expect(api).toBeDefined();
      expect(api.appVersion).toBe('1.0.0');
      expect(mockIpcRenderer.sendSync).toHaveBeenCalledWith('get-desktop-bootstrap');
      expect(api.localServerUrl).toBeNull();
      expect(api.platformApiOrigin).toBe('https://platform.example.test');
    });

    it('exposes isElectron as true', async () => {
      const api = await loadPreload();

      expect(api).toBeDefined();
      expect(api.isElectron).toBe(true);
    });

    it('exposes the expected API surface', async () => {
      const api = await loadPreload();

      expect(api).toBeDefined();
      const keys = Object.keys(api).sort();
      expect(keys).toEqual([
        'appVersion',
        'captureWebview',
        'checkForUpdates',
        'codingAgentsApiOrigin',
        'downloadUpdate',
        'ensureWorkBrowserProfile',
        'getAutoUpdatePreferences',
        'getAutoUpdateState',
        'getDesktopSources',
        'getHistoryCaptureStatus',
        'getScreenAccess',
        'getWorkBrowserGuestProtection',
        'getWorkBrowserWebMcpStatus',
        'injectCookies',
        'isElectron',
        'localServerUrl',
        'onAutoUpdateState',
        'onWorkBrowserAgentActivity',
        'onWorkBrowserAgentCloseTab',
        'onWorkBrowserAgentEnsurePanel',
        'onWorkBrowserAgentFocusTab',
        'onWorkBrowserAgentOpenTab',
        'onWorkBrowserGuestProtection',
        'onWorkBrowserOpenUrl',
        'openExternal',
        'openPath',
        'openWorkBrowserDevTools',
        'platform',
        'platformApiOrigin',
        'registerWorkBrowserTab',
        'restartToUpdate',
        'selectFiles',
        'selectFolder',
        'selectHistorySurface',
        'selectPluginSource',
        'setPendingDesktopCaptureSource',
        'setWorkBrowserWebMcpEnabled',
        'unregisterWorkBrowserTab',
        'updateAutoUpdatePreferences',
        'updateWorkBrowserTab',
        'workBrowserProfile',
        'workBrowserWebviewPreloadPath',
      ]);
    });

    it('sends cookie import requests with partition data through IPC', async () => {
      const api = await loadPreload();
      mockIpcRenderer.invoke.mockClear();

      const input = {
        partition: 'persist:lilka-project-browser:project-123',
        cookies: [{ domain: '.example.com', name: 'sid', value: 'abc', path: '/', secure: true, httpOnly: true }],
      };

      await (api.injectCookies as (payload: typeof input) => Promise<unknown>)(input);

      expect(mockIpcRenderer.invoke).toHaveBeenCalledWith('inject-cookies', input);
    });
  });

  describe('security — no full process object exposed', () => {
    it('does NOT expose the full process object via electronAPI', async () => {
      const api = await loadPreload();

      expect(api).toBeDefined();
      // The API should have platform (a string), not the full process object
      expect(api.process).toBeUndefined();
      expect(api.env).toBeUndefined();
      expect(api.exit).toBeUndefined();
      expect(api.pid).toBeUndefined();
    });

    it('does NOT expose Node.js APIs (require, module, etc.)', async () => {
      const api = await loadPreload();

      expect(api).toBeDefined();
      expect(api.require).toBeUndefined();
      expect(api.module).toBeUndefined();
      expect(api.Buffer).toBeUndefined();
    });

    it('does NOT expose ipcRenderer directly', async () => {
      const api = await loadPreload();

      expect(api).toBeDefined();
      expect(api.ipcRenderer).toBeUndefined();
      expect(api.send).toBeUndefined();
      expect(api.invoke).toBeUndefined();
    });

    it('platform is a string value, not the process object itself', async () => {
      const api = await loadPreload();

      expect(api).toBeDefined();
      expect(typeof api.platform).toBe('string');
      // Ensure it's a primitive, not an object reference
      expect(api.platform).not.toBeInstanceOf(Object);
    });
  });
});
