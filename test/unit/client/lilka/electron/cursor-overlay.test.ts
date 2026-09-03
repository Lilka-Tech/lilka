import { describe, expect, it, type Mock, mock } from 'bun:test';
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
    expect(msg).toEqual({ type: 'state', state: 'thinking' });
  });
});

describe('buildOverlayHtml', () => {
  it('produces a data URL containing the accent color and wiggle animation', () => {
    const url = buildOverlayHtml('#123456');
    const decoded = decodeURIComponent(url);
    expect(decoded).toContain('#123456');
    expect(decoded).toContain('@keyframes wiggle');
    expect(decoded).toContain('overlay:render');
  });
});
