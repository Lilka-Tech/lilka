import { describe, expect, it, mock } from 'bun:test';
import { buildOverlayHtml, CursorOverlay, type CursorOverlayDeps } from '@/client/lilka/electron/cursor-overlay';

type SentMessage = { channel: string; payload: unknown };

function makeDeps(overrides: Partial<CursorOverlayDeps> = {}): {
  deps: CursorOverlayDeps;
  sent: SentMessage[];
  instances: Array<Record<string, unknown>>;
  ipcHandlers: Record<string, (...args: unknown[]) => unknown>;
} {
  const sent: SentMessage[] = [];
  const instances: Array<Record<string, unknown>> = [];
  const ipcHandlers: Record<string, (...args: unknown[]) => unknown> = {};

  function MockBrowserWindow(options: Record<string, unknown>) {
    const instance = {
      options,
      loadURL: mock((_url: string) => {}),
      setIgnoreMouseEvents: mock((_ignore: boolean, _opts?: unknown) => {}),
      setAlwaysOnTop: mock((_flag: boolean, _level?: string) => {}),
      setVisibleOnAllWorkspaces: mock((_flag: boolean, _opts?: unknown) => {}),
      setContentProtection: mock((_flag: boolean) => {}),
      showInactive: mock(() => {}),
      hide: mock(() => {}),
      destroy: mock(() => {}),
      webContents: {
        send: mock((channel: string, payload: unknown) => {
          sent.push({ channel, payload });
        }),
      },
    };
    instances.push(instance);
    return instance;
  }

  const deps: CursorOverlayDeps = {
    BrowserWindow: MockBrowserWindow as unknown as CursorOverlayDeps['BrowserWindow'],
    ipcMain: {
      handle: mock((channel: string, handler: (...args: unknown[]) => unknown) => {
        ipcHandlers[channel] = handler;
      }) as unknown as CursorOverlayDeps['ipcMain']['handle'],
    },
    screen: {
      getAllDisplays: () => [{ bounds: { x: 0, y: 0, width: 1440, height: 900 } }, { bounds: { x: 1440, y: 0, width: 1920, height: 1080 } }],
      getPrimaryDisplay: () => ({ bounds: { x: 0, y: 0, width: 1440, height: 900 } }),
    } as unknown as CursorOverlayDeps['screen'],
    ...overrides,
  };

  return { deps, sent, instances, ipcHandlers };
}

describe('CursorOverlay window creation', () => {
  it('creates a transparent, click-through, always-on-top window spanning all displays', () => {
    const { deps, instances } = makeDeps();
    const overlay = new CursorOverlay(deps);
    overlay.show();

    expect(instances.length).toBe(1);
    const inst = instances[0] as any;
    const opts = inst.options;
    expect(opts.transparent).toBe(true);
    expect(opts.frame).toBe(false);
    expect(opts.hasShadow).toBe(false);
    expect(opts.alwaysOnTop).toBe(true);
    // Unified bounds span both displays: 0..(1440+1920) wide, 1080 tall.
    expect(opts.width).toBe(3360);
    expect(opts.height).toBe(1080);
    expect(opts.x).toBe(0);
    expect(opts.y).toBe(0);

    expect(inst.setIgnoreMouseEvents).toHaveBeenCalledWith(true, { forward: true });
    expect(inst.setVisibleOnAllWorkspaces).toHaveBeenCalledWith(true, { visibleOnFullScreen: true });
    expect(inst.setContentProtection).toHaveBeenCalledWith(true);
  });

  it('reuses the same window across calls', () => {
    const { deps, instances } = makeDeps();
    const overlay = new CursorOverlay(deps);
    overlay.show();
    overlay.moveTo({ x: 10, y: 10 });
    overlay.setState('thinking');
    expect(instances.length).toBe(1);
  });

  it('loads the overlay HTML with the provided accent color', () => {
    const { deps, instances } = makeDeps({ getAccentColor: () => '#ff0000' });
    const overlay = new CursorOverlay(deps);
    overlay.show();
    const inst = instances[0] as any;
    const loadedUrl = inst.loadURL.mock.calls[0][0] as string;
    expect(loadedUrl.startsWith('data:text/html')).toBe(true);
    expect(decodeURIComponent(loadedUrl)).toContain('#ff0000');
  });

  it('wires the overlay preload into webPreferences when provided (contextBridge bridge)', () => {
    const { deps, instances } = makeDeps({ preloadPath: '/app/dist-electron/overlay-preload.js' });
    const overlay = new CursorOverlay(deps);
    overlay.show();
    const opts = (instances[0] as any).options;
    expect(opts.webPreferences.preload).toBe('/app/dist-electron/overlay-preload.js');
    expect(opts.webPreferences.nodeIntegration).toBe(false);
    expect(opts.webPreferences.contextIsolation).toBe(true);
  });
});

describe('CursorOverlay coordinate translation', () => {
  it('translates global coords to overlay-local coords on moveTo', () => {
    const { deps, sent } = makeDeps();
    const overlay = new CursorOverlay(deps);
    // Point on the second monitor (global x=1500) -> local x=1500-0=1500 (origin is 0).
    overlay.moveTo({ x: 1500, y: 200 });
    const msg = sent.find((s) => (s.payload as any)?.type === 'moveTo')?.payload as any;
    expect(msg).toMatchObject({ type: 'moveTo', x: 1500, y: 200 });
  });

  it('translates every point in an animated path', () => {
    const { deps, sent } = makeDeps();
    const overlay = new CursorOverlay(deps);
    overlay.animatePath([
      { x: 0, y: 0 },
      { x: 100, y: 50 },
    ]);
    const msg = sent.find((s) => (s.payload as any)?.type === 'animatePath')?.payload as any;
    expect(msg.points).toEqual([
      { x: 0, y: 0 },
      { x: 100, y: 50 },
    ]);
  });
});

describe('CursorOverlay IPC registration', () => {
  it('registers all overlay:* channels', () => {
    const { deps, ipcHandlers } = makeDeps();
    const overlay = new CursorOverlay(deps);
    overlay.registerIpc();
    expect(Object.keys(ipcHandlers).sort()).toEqual(['overlay:animatePath', 'overlay:hide', 'overlay:moveTo', 'overlay:show', 'overlay:state'].sort());
  });

  it('routes an IPC state call to the renderer', () => {
    const { deps, sent, ipcHandlers } = makeDeps();
    const overlay = new CursorOverlay(deps);
    overlay.registerIpc();
    ipcHandlers['overlay:state'](null, 'thinking');
    const msg = sent.find((s) => (s.payload as any)?.type === 'state')?.payload as any;
    expect(msg).toEqual({ type: 'state', cursorId: 'default', state: 'thinking' });
  });

  it('routes an IPC call with an explicit cursorId', () => {
    const { deps, sent, ipcHandlers } = makeDeps();
    const overlay = new CursorOverlay(deps);
    overlay.registerIpc();
    ipcHandlers['overlay:moveTo'](null, { x: 5, y: 6 }, 'agent-7');
    const msg = sent.find((s) => (s.payload as any)?.type === 'moveTo')?.payload as any;
    expect(msg).toMatchObject({ type: 'moveTo', cursorId: 'agent-7', x: 5, y: 6 });
  });
});

describe('CursorOverlay parallel cursors', () => {
  it('tracks multiple cursors and gives non-default cursors a distinct, stable color', () => {
    const { deps, sent } = makeDeps({ getAccentColor: () => '#aabbcc' });
    const overlay = new CursorOverlay(deps);
    overlay.show('default');
    overlay.show('agent-a');
    overlay.show('agent-b');
    expect(overlay.activeCursorIds.sort()).toEqual(['agent-a', 'agent-b', 'default']);

    const colorOf = (id: string) => (sent.find((s) => (s.payload as any)?.cursorId === id && (s.payload as any)?.color)?.payload as any)?.color;
    // default uses the system accent; agents use palette entries (not the accent).
    expect(colorOf('default')).toBe('#aabbcc');
    const a = colorOf('agent-a');
    const b = colorOf('agent-b');
    expect(a).not.toBe('#aabbcc');
    expect(a).not.toBe(b);
    // Stable: the same id resolves to the same color on a later call.
    overlay.moveTo({ x: 1, y: 1 }, 'agent-a');
    const aAgain = (sent.filter((s) => (s.payload as any)?.cursorId === 'agent-a' && (s.payload as any)?.color).at(-1)?.payload as any)?.color;
    expect(aAgain).toBe(a);
  });

  it('hiding one cursor removes only that cursor and keeps the window while others remain', () => {
    const { deps, sent, instances } = makeDeps();
    const overlay = new CursorOverlay(deps);
    overlay.show('agent-a');
    overlay.show('agent-b');
    overlay.hide('agent-a');
    expect(overlay.activeCursorIds).toEqual(['agent-b']);
    const hideMsg = sent.find((s) => (s.payload as any)?.type === 'hide')?.payload as any;
    expect(hideMsg.cursorId).toBe('agent-a');
    // Window not hidden because agent-b remains.
    expect((instances[0] as any).hide).not.toHaveBeenCalled();
    // Hiding the last cursor hides the window.
    overlay.hide('agent-b');
    expect((instances[0] as any).hide).toHaveBeenCalled();
  });

  it('caps concurrent cursors at MAX_CURSORS, evicting the least-recently-touched', () => {
    const { deps } = makeDeps();
    const overlay = new CursorOverlay(deps);
    // Create 16 cursors (the cap), then a 17th — the oldest (c0) must be evicted.
    for (let i = 0; i < 16; i++) overlay.show(`c${i}`);
    expect(overlay.activeCursorIds.length).toBe(16);
    overlay.show('c16');
    expect(overlay.activeCursorIds.length).toBe(16);
    expect(overlay.activeCursorIds).toContain('c16');
    expect(overlay.activeCursorIds).not.toContain('c0');
  });

  it('destroy clears cursors and the GC timer', () => {
    const { deps } = makeDeps();
    const overlay = new CursorOverlay(deps);
    overlay.show('agent-a');
    expect(overlay.activeCursorIds.length).toBe(1);
    overlay.destroy();
    expect(overlay.activeCursorIds.length).toBe(0);
  });
});

describe('buildOverlayHtml', () => {
  it('produces a data URL containing the accent color and wiggle animation', () => {
    const url = buildOverlayHtml('#123456');
    const decoded = decodeURIComponent(url);
    expect(decoded).toContain('#123456');
    expect(decoded).toContain('@keyframes wiggle');
    // Renderer receives messages via the contextBridge-exposed overlayApi
    // (preload), not require('electron') — see overlay-preload.ts.
    expect(decoded).toContain('overlayApi');
    expect(decoded).not.toContain("require('electron')");
  });
});
