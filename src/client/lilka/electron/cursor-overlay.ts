import type { Display, BrowserWindow as ElectronBrowserWindow, IpcMain, Screen } from 'electron';

/**
 * Virtual cursor overlay for Computer Use (Codex-style).
 *
 * Renders a floating, non-intrusive cursor in a transparent, click-through
 * BrowserWindow that spans the whole desktop and floats above every app on all
 * workspaces. The window never captures input (`setIgnoreMouseEvents(true)`), so
 * the user keeps full control of their real pointer while the agent's virtual
 * cursor animates to targets and shows a "thinking" state.
 *
 * This module is dependency-injected (Electron primitives passed in) so it can
 * be unit-tested without a running Electron instance.
 */

export type OverlayState = 'idle' | 'thinking';

export type OverlayPoint = { x: number; y: number };

type BrowserWindowCtor = new (options: Record<string, unknown>) => ElectronBrowserWindow;

export type CursorOverlayDeps = {
  // biome-ignore lint/style/useNamingConvention: mirrors Electron's `BrowserWindow` constructor passed in for DI/testability
  BrowserWindow: BrowserWindowCtor;
  ipcMain: Pick<IpcMain, 'handle'>;
  screen: Pick<Screen, 'getAllDisplays' | 'getPrimaryDisplay'>;
  /** Accent color to tint the cursor (derived from wallpaper on macOS, accent on Windows). */
  getAccentColor?: () => string;
};

const DEFAULT_ACCENT = '#6f4bf2';

export class CursorOverlay {
  private window: ElectronBrowserWindow | null = null;
  private readonly deps: CursorOverlayDeps;

  constructor(deps: CursorOverlayDeps) {
    this.deps = deps;
  }

  /**
   * Register `overlay:*` IPC handlers so the renderer (or a server bridge that
   * forwards through IPC) can drive the cursor. Idempotent per IpcMain.
   */
  registerIpc(): void {
    const { ipcMain } = this.deps;
    ipcMain.handle('overlay:show', () => this.show());
    ipcMain.handle('overlay:hide', () => this.hide());
    ipcMain.handle('overlay:moveTo', (_event: unknown, point: OverlayPoint) => this.moveTo(point));
    ipcMain.handle('overlay:animatePath', (_event: unknown, points: OverlayPoint[]) => this.animatePath(points));
    ipcMain.handle('overlay:state', (_event: unknown, state: OverlayState) => this.setState(state));
  }

  /** Bounds spanning every display, so the cursor can move across monitors. */
  private computeUnifiedBounds(): { x: number; y: number; width: number; height: number } {
    const displays = this.deps.screen.getAllDisplays();
    if (displays.length === 0) {
      const primary = this.deps.screen.getPrimaryDisplay();
      return { ...primary.bounds };
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const display of displays as Display[]) {
      const b = display.bounds;
      minX = Math.min(minX, b.x);
      minY = Math.min(minY, b.y);
      maxX = Math.max(maxX, b.x + b.width);
      maxY = Math.max(maxY, b.y + b.height);
    }
    return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
  }

  private ensureWindow(): ElectronBrowserWindow {
    if (this.window) return this.window;

    const bounds = this.computeUnifiedBounds();
    const win = new this.deps.BrowserWindow({
      ...bounds,
      frame: false,
      transparent: true,
      hasShadow: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      focusable: false,
      resizable: false,
      movable: false,
      fullscreenable: false,
      // The overlay must never appear in screenshots taken by the harness, or the
      // model would "see" its own cursor and confuse itself.
      // (Enforced at capture time; see perception service / content protection.)
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
      },
    });

    // Float over everything, on every space, and pass all mouse events through.
    win.setIgnoreMouseEvents(true, { forward: true });
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setVisibleOnAllWorkspaces?.(true, { visibleOnFullScreen: true });
    // Keep the overlay out of screen recordings/screenshots when supported.
    win.setContentProtection?.(true);

    const accent = (this.deps.getAccentColor?.() ?? DEFAULT_ACCENT).replace(/'/g, '');
    win.loadURL(buildOverlayHtml(accent));

    this.window = win;
    return win;
  }

  show(): void {
    const win = this.ensureWindow();
    win.showInactive?.();
    win.webContents.send('overlay:render', { type: 'show' });
  }

  hide(): void {
    if (!this.window) return;
    this.window.webContents.send('overlay:render', { type: 'hide' });
    this.window.hide?.();
  }

  moveTo(point: OverlayPoint): void {
    const win = this.ensureWindow();
    const bounds = this.computeUnifiedBounds();
    // Translate global screen coordinates into overlay-local coordinates.
    win.webContents.send('overlay:render', {
      type: 'moveTo',
      x: point.x - bounds.x,
      y: point.y - bounds.y,
    });
  }

  animatePath(points: OverlayPoint[]): void {
    const win = this.ensureWindow();
    const bounds = this.computeUnifiedBounds();
    win.webContents.send('overlay:render', {
      type: 'animatePath',
      points: points.map((p) => ({ x: p.x - bounds.x, y: p.y - bounds.y })),
    });
  }

  setState(state: OverlayState): void {
    const win = this.ensureWindow();
    win.webContents.send('overlay:render', { type: 'state', state });
  }

  /** Test/inspection helper. */
  get isCreated(): boolean {
    return this.window !== null;
  }

  destroy(): void {
    this.window?.destroy?.();
    this.window = null;
  }
}

/**
 * The overlay renderer: a full-screen transparent canvas that draws a single
 * cursor. It listens for `overlay:render` messages and animates. Returned as a
 * data: URL so no extra bundler entrypoint is needed. Exported for testing.
 */
export function buildOverlayHtml(accentColor: string): string {
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
    html,body{margin:0;padding:0;width:100%;height:100%;overflow:hidden;background:transparent;cursor:none}
    #cursor{position:fixed;left:0;top:0;width:22px;height:22px;pointer-events:none;
      transform:translate(-2px,-2px);transition:opacity .15s ease;opacity:0;
      filter:drop-shadow(0 1px 2px rgba(0,0,0,.35))}
    #cursor.visible{opacity:1}
    #cursor.thinking{animation:wiggle .5s ease-in-out infinite}
    @keyframes wiggle{0%,100%{rotate:0deg}25%{rotate:-8deg}75%{rotate:8deg}}
  </style></head><body>
    <svg id="cursor" viewBox="0 0 22 22" xmlns="http://www.w3.org/2000/svg">
      <path d="M2 2 L2 18 L7 13 L11 21 L14 20 L10 12 L17 12 Z"
        fill="${accentColor}" stroke="#ffffff" stroke-width="1.2" stroke-linejoin="round"/>
    </svg>
    <script>
      const cursor = document.getElementById('cursor');
      let curX = 0, curY = 0;
      function place(x, y){ curX = x; curY = y; cursor.style.left = x + 'px'; cursor.style.top = y + 'px'; }
      function easeInOutQuad(t){ return t < .5 ? 2*t*t : 1 - Math.pow(-2*t+2, 2)/2; }
      function animateTo(points){
        cursor.classList.add('visible');
        const steps = points.slice();
        let i = 0;
        function next(){
          if (i >= steps.length) return;
          const from = { x: curX, y: curY };
          const to = steps[i++];
          const dur = 260; const start = performance.now();
          function frame(now){
            const t = Math.min(1, (now - start) / dur);
            const e = easeInOutQuad(t);
            place(from.x + (to.x - from.x) * e, from.y + (to.y - from.y) * e);
            if (t < 1) requestAnimationFrame(frame); else next();
          }
          requestAnimationFrame(frame);
        }
        next();
      }
      const { ipcRenderer } = require('electron');
      if (ipcRenderer) {
        ipcRenderer.on('overlay:render', (_e, msg) => {
          if (!msg) return;
          if (msg.type === 'show') cursor.classList.add('visible');
          else if (msg.type === 'hide') cursor.classList.remove('visible');
          else if (msg.type === 'moveTo') { cursor.classList.add('visible'); place(msg.x, msg.y); }
          else if (msg.type === 'animatePath') animateTo(msg.points || []);
          else if (msg.type === 'state') cursor.classList.toggle('thinking', msg.state === 'thinking');
        });
      }
    </script>
  </body></html>`;
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
}
