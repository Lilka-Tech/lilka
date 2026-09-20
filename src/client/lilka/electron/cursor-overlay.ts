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
  /**
   * Absolute path to the overlay preload script (`overlay-preload.js`). It
   * exposes `window.overlayApi` via contextBridge so the renderer can receive
   * `overlay:render` messages without `nodeIntegration`. Optional so unit tests
   * can omit it; production main passes the built path.
   */
  preloadPath?: string;
};

const DEFAULT_ACCENT = '#6f4bf2';
const DEFAULT_CURSOR = 'default';
/** Cursors untouched for this long are garbage-collected from the overlay. */
const CURSOR_TTL_MS = 5 * 60 * 1000;
/** How often the background GC sweeps for stale cursors. */
const CURSOR_GC_INTERVAL_MS = 30 * 1000;
/** Hard cap on concurrent cursors to bound overlay DOM/memory. */
const MAX_CURSORS = 16;

/** Palette used to give each parallel cursor a distinct, stable hue. */
const CURSOR_PALETTE = ['#6f4bf2', '#e5484d', '#30a46c', '#f5a623', '#0091ff', '#e93d82', '#8e4ec6', '#12a594'];

export class CursorOverlay {
  private window: ElectronBrowserWindow | null = null;
  private readonly deps: CursorOverlayDeps;
  /** Live cursors keyed by cursorId → last-touched timestamp (for GC). */
  private readonly cursors = new Map<string, number>();
  /** Background sweep so cursors from agents that died without hide() are reaped. */
  private gcTimer: ReturnType<typeof setInterval> | null = null;

  constructor(deps: CursorOverlayDeps) {
    this.deps = deps;
  }

  /** Record activity for a cursor and GC any that have gone stale. */
  private touch(cursorId: string): void {
    // Enforce the concurrency cap: if a NEW cursor would exceed it, evict the
    // least-recently-touched one first so a runaway caller can't grow the DOM
    // unbounded.
    if (!this.cursors.has(cursorId) && this.cursors.size >= MAX_CURSORS) {
      let oldestId: string | null = null;
      let oldestAt = Number.POSITIVE_INFINITY;
      for (const [id, at] of this.cursors) {
        if (at < oldestAt) {
          oldestAt = at;
          oldestId = id;
        }
      }
      if (oldestId !== null) this.removeCursor(oldestId);
    }
    this.cursors.set(cursorId, Date.now());
    this.collectStale(cursorId);
    this.ensureGcTimer();
  }

  /** Remove a cursor from the map and tell the renderer to drop its element. */
  private removeCursor(cursorId: string): void {
    this.cursors.delete(cursorId);
    this.window?.webContents.send('overlay:render', { type: 'hide', cursorId });
  }

  /**
   * Drop cursors untouched past the TTL. Hides the whole window once none remain
   * so a cursor from an agent that died without calling hide() can't leave the
   * always-on-top overlay visible forever. `keepId` is never collected.
   */
  private collectStale(keepId?: string): void {
    const now = Date.now();
    for (const [id, at] of this.cursors) {
      if (id !== keepId && now - at > CURSOR_TTL_MS) this.removeCursor(id);
    }
    if (this.cursors.size === 0) this.window?.hide?.();
  }

  /** Start the periodic GC sweep once (idempotent). Unref'd so it never holds the process open. */
  private ensureGcTimer(): void {
    if (this.gcTimer) return;
    this.gcTimer = setInterval(() => this.collectStale(), CURSOR_GC_INTERVAL_MS);
    this.gcTimer.unref?.();
  }

  /**
   * Deterministic color for a cursorId: `'default'` uses the system accent; any
   * other id gets a stable palette entry derived from a hash of the id, so the
   * same agent keeps the same color across a session.
   */
  private colorFor(cursorId: string): string {
    if (cursorId === DEFAULT_CURSOR) return this.deps.getAccentColor?.() ?? DEFAULT_ACCENT;
    let hash = 0;
    for (let i = 0; i < cursorId.length; i++) hash = (hash * 31 + cursorId.charCodeAt(i)) >>> 0;
    return CURSOR_PALETTE[hash % CURSOR_PALETTE.length];
  }

  /** Live cursor ids (test/inspection helper). */
  get activeCursorIds(): string[] {
    return [...this.cursors.keys()];
  }

  /**
   * Register `overlay:*` IPC handlers so the renderer (or a server bridge that
   * forwards through IPC) can drive the cursor. Idempotent per IpcMain.
   */
  registerIpc(): void {
    const { ipcMain } = this.deps;
    ipcMain.handle('overlay:show', (_event: unknown, cursorId?: string) => this.show(cursorId));
    ipcMain.handle('overlay:hide', (_event: unknown, cursorId?: string) => this.hide(cursorId));
    ipcMain.handle('overlay:moveTo', (_event: unknown, point: OverlayPoint, cursorId?: string) => this.moveTo(point, cursorId));
    ipcMain.handle('overlay:animatePath', (_event: unknown, points: OverlayPoint[], cursorId?: string) => this.animatePath(points, cursorId));
    ipcMain.handle('overlay:state', (_event: unknown, state: OverlayState, cursorId?: string) => this.setState(state, cursorId));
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
        // Receive-only bridge (window.overlayApi). Without it the renderer can't
        // access ipcRenderer under contextIsolation, so no cursor would draw.
        ...(this.deps.preloadPath ? { preload: this.deps.preloadPath } : {}),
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

  show(cursorId: string = DEFAULT_CURSOR): void {
    const win = this.ensureWindow();
    win.showInactive?.();
    this.touch(cursorId);
    win.webContents.send('overlay:render', { type: 'show', cursorId, color: this.colorFor(cursorId) });
  }

  hide(cursorId: string = DEFAULT_CURSOR): void {
    if (!this.window) return;
    this.cursors.delete(cursorId);
    this.window.webContents.send('overlay:render', { type: 'hide', cursorId });
    // Only fully hide the window when no cursors remain visible.
    if (this.cursors.size === 0) this.window.hide?.();
  }

  moveTo(point: OverlayPoint, cursorId: string = DEFAULT_CURSOR): void {
    const win = this.ensureWindow();
    const bounds = this.computeUnifiedBounds();
    this.touch(cursorId);
    // Translate global screen coordinates into overlay-local coordinates.
    win.webContents.send('overlay:render', {
      type: 'moveTo',
      cursorId,
      color: this.colorFor(cursorId),
      x: point.x - bounds.x,
      y: point.y - bounds.y,
    });
  }

  animatePath(points: OverlayPoint[], cursorId: string = DEFAULT_CURSOR): void {
    const win = this.ensureWindow();
    const bounds = this.computeUnifiedBounds();
    this.touch(cursorId);
    win.webContents.send('overlay:render', {
      type: 'animatePath',
      cursorId,
      color: this.colorFor(cursorId),
      points: points.map((p) => ({ x: p.x - bounds.x, y: p.y - bounds.y })),
    });
  }

  setState(state: OverlayState, cursorId: string = DEFAULT_CURSOR): void {
    const win = this.ensureWindow();
    this.touch(cursorId);
    win.webContents.send('overlay:render', { type: 'state', cursorId, state });
  }

  /** Test/inspection helper. */
  get isCreated(): boolean {
    return this.window !== null;
  }

  destroy(): void {
    if (this.gcTimer) {
      clearInterval(this.gcTimer);
      this.gcTimer = null;
    }
    this.cursors.clear();
    this.window?.destroy?.();
    this.window = null;
  }
}

/**
 * The overlay renderer: a full-screen transparent canvas that draws one or more
 * virtual cursors, each identified by a `cursorId` so multiple agents can run in
 * parallel with distinct colors. It listens for `overlay:render` messages and
 * animates. Returned as a data: URL so no extra bundler entrypoint is needed.
 * Exported for testing. `accentColor` is the default color for the `'default'`
 * cursor; per-message `color` overrides it for other cursors.
 */
/**
 * Serializes a value to JSON safe for embedding inside an inline <script> tag: escapes `<`
 * (and `/` after it) so a payload containing `</script>` cannot break out of the script
 * context. See the HTML spec's restrictions on script content.
 */
function jsonForScript(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

export function buildOverlayHtml(accentColor: string): string {
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
    html,body{margin:0;padding:0;width:100%;height:100%;overflow:hidden;background:transparent;cursor:none}
    .lilka-cursor{position:fixed;left:0;top:0;width:22px;height:22px;pointer-events:none;
      transform:translate(-2px,-2px);transition:opacity .15s ease;opacity:0;
      filter:drop-shadow(0 1px 2px rgba(0,0,0,.35))}
    .lilka-cursor.visible{opacity:1}
    .lilka-cursor.thinking{animation:wiggle .5s ease-in-out infinite}
    @keyframes wiggle{0%,100%{rotate:0deg}25%{rotate:-8deg}75%{rotate:8deg}}
  </style></head><body>
    <div id="cursors"></div>
    <script>
      const DEFAULT_ACCENT = ${jsonForScript(accentColor)};
      const root = document.getElementById('cursors');
      // Each cursor: { el, x, y }. Keyed by cursorId so parallel agents are isolated.
      const cursors = new Map();
      function svgFor(color){
        const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
        svg.setAttribute('viewBox','0 0 22 22');
        svg.setAttribute('class','lilka-cursor');
        const path = document.createElementNS('http://www.w3.org/2000/svg','path');
        path.setAttribute('d','M2 2 L2 18 L7 13 L11 21 L14 20 L10 12 L17 12 Z');
        path.setAttribute('fill', color || DEFAULT_ACCENT);
        path.setAttribute('stroke','#ffffff');
        path.setAttribute('stroke-width','1.2');
        path.setAttribute('stroke-linejoin','round');
        svg.appendChild(path);
        root.appendChild(svg);
        return svg;
      }
      function ensure(id, color){
        let c = cursors.get(id);
        if (!c){ c = { el: svgFor(color), x: 0, y: 0 }; cursors.set(id, c); }
        else if (color){ c.el.firstChild.setAttribute('fill', color); }
        return c;
      }
      function place(c, x, y){ c.x = x; c.y = y; c.el.style.left = x + 'px'; c.el.style.top = y + 'px'; }
      function easeInOutQuad(t){ return t < .5 ? 2*t*t : 1 - Math.pow(-2*t+2, 2)/2; }
      function animateTo(c, points){
        c.el.classList.add('visible');
        const steps = points.slice();
        let i = 0;
        function next(){
          if (i >= steps.length) return;
          const from = { x: c.x, y: c.y };
          const to = steps[i++];
          const dur = 260; const start = performance.now();
          function frame(now){
            const t = Math.min(1, (now - start) / dur);
            const e = easeInOutQuad(t);
            place(c, from.x + (to.x - from.x) * e, from.y + (to.y - from.y) * e);
            if (t < 1) requestAnimationFrame(frame); else next();
          }
          requestAnimationFrame(frame);
        }
        next();
      }
      const overlayApi = window.overlayApi;
      if (overlayApi && typeof overlayApi.onRender === 'function') {
        overlayApi.onRender((msg) => {
          if (!msg) return;
          const id = msg.cursorId || 'default';
          if (msg.type === 'hide') {
            const c = cursors.get(id);
            if (c){ c.el.remove(); cursors.delete(id); }
            return;
          }
          const c = ensure(id, msg.color);
          if (msg.type === 'show') c.el.classList.add('visible');
          else if (msg.type === 'moveTo') { c.el.classList.add('visible'); place(c, msg.x, msg.y); }
          else if (msg.type === 'animatePath') animateTo(c, msg.points || []);
          else if (msg.type === 'state') c.el.classList.toggle('thinking', msg.state === 'thinking');
        });
      }
    </script>
  </body></html>`;
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
}
