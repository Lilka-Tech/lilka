import path from 'node:path';
import { BrowserWindow, screen } from 'electron';
import type { HandoffOverlayTelemetry } from '@/shared/models/handoff.schema';

export class DrawingOverlayWindow {
  private win: BrowserWindow | null = null;
  private ready = false;
  private visible = false;
  private interactive = false;
  private pendingTelemetry: HandoffOverlayTelemetry | null = null;

  constructor(private readonly preloadPath: string) {}

  showOnActiveDisplay(): { displayId: number; bounds: Electron.Rectangle } {
    const cursor = screen.getCursorScreenPoint();
    const display = screen.getDisplayNearestPoint(cursor);
    const bounds = display.bounds;

    if (!this.win || this.win.isDestroyed()) {
      const win = new BrowserWindow({
        x: bounds.x,
        y: bounds.y,
        width: bounds.width,
        height: bounds.height,
        title: '',
        frame: false,
        transparent: true,
        backgroundColor: '#00000000',
        paintWhenInitiallyHidden: true,
        hasShadow: false,
        resizable: false,
        movable: false,
        closable: false,
        skipTaskbar: true,
        focusable: false,
        hiddenInMissionControl: true,
        show: false,
        ...(process.platform === 'darwin' ? { type: 'panel' as const } : {}),
        webPreferences: {
          nodeIntegration: false,
          contextIsolation: true,
          preload: this.preloadPath,
          backgroundThrottling: false,
        },
      });

      win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
      if (typeof win.setHiddenInMissionControl === 'function') {
        win.setHiddenInMissionControl(true);
      }
      // Keep strictly BELOW FloatingBarWindow ('screen-saver', 1), macOS Menu Bar, and Force Quit.
      win.setAlwaysOnTop(true, 'pop-up-menu', 0);
      win.setContentProtection(true);
      win.setIgnoreMouseEvents(true, { forward: true });

      const devServerUrl = process.env.VITE_DEV_SERVER_URL;
      if (devServerUrl) {
        const normalized = devServerUrl.replace(/\/+$/, '');
        void win.loadURL(`${normalized}/drawing-overlay`).catch(() => undefined);
      } else {
        void win
          .loadFile(path.join(__dirname, '../../../../dist/index.html'), {
            hash: '/drawing-overlay',
          })
          .catch(() => undefined);
      }

      this.ready = false;
      win.webContents.once('did-finish-load', () => {
        this.ready = true;
        if (win.isDestroyed()) return;
        win.webContents.send('ambient-overlay-config', {
          interactive: this.interactive,
        });
        if (this.pendingTelemetry) {
          win.webContents.send('handoff-overlay-telemetry', this.pendingTelemetry);
          this.pendingTelemetry = null;
        }
        if (this.visible) {
          win.setAlwaysOnTop(true, 'pop-up-menu', 0);
          win.showInactive();
        }
      });

      win.on('closed', () => {
        this.win = null;
        this.ready = false;
        this.visible = false;
      });
      this.win = win;
    }

    this.visible = true;
    this.win.setBounds(bounds, false);
    this.setInteractive(false);
    if (this.ready) {
      this.win.setAlwaysOnTop(true, 'pop-up-menu', 0);
      this.win.showInactive();
    }
    return { displayId: display.id, bounds };
  }

  setInteractive(interactive: boolean): void {
    this.interactive = interactive;
    if (!this.win || this.win.isDestroyed()) return;
    this.win.setIgnoreMouseEvents(!interactive, { forward: true });
    if (this.ready) {
      this.win.webContents.send('ambient-overlay-config', { interactive });
    }
  }

  clearCanvas(): void {
    if (!this.win || this.win.isDestroyed() || !this.ready) return;
    this.win.webContents.send('ambient-overlay-clear');
  }

  sendHandoffTelemetry(telemetry: HandoffOverlayTelemetry): void {
    if (!this.win || this.win.isDestroyed()) {
      this.pendingTelemetry = telemetry.kind === 'clear' ? null : telemetry;
      return;
    }
    if (!this.ready) {
      this.pendingTelemetry = telemetry;
      return;
    }
    this.win.webContents.send('handoff-overlay-telemetry', telemetry);
  }

  hide(): void {
    this.visible = false;
    this.interactive = false;
    this.pendingTelemetry = null;
    if (!this.win || this.win.isDestroyed()) return;
    this.win.setIgnoreMouseEvents(true, { forward: true });
    this.win.setAlwaysOnTop(false);
    if (this.ready) {
      this.win.webContents.send('ambient-overlay-config', {
        interactive: false,
      });
      this.win.webContents.send('handoff-overlay-telemetry', {
        kind: 'clear',
        tone: 'paused',
      });
    }
    this.win.hide();
  }

  destroy(): void {
    this.visible = false;
    this.pendingTelemetry = null;
    if (this.win && !this.win.isDestroyed()) {
      this.win.setIgnoreMouseEvents(true, { forward: true });
      this.win.setAlwaysOnTop(false);
      this.win.hide();
      this.win.destroy();
    }
    this.win = null;
    this.ready = false;
  }
}
