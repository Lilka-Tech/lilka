import path from 'node:path';
import { app, BrowserWindow, screen } from 'electron';

export type FloatingBarMode =
  | 'idle'
  | 'dictating'
  | 'processing'
  | 'annotating'
  | 'meeting_offer'
  | 'meeting_recording'
  | 'save_destination'
  | 'result_toast'
  | 'error_toast'
  | 'handoff_ready'
  | 'handoff_listening'
  | 'handoff_thinking'
  | 'handoff_acting'
  | 'handoff_confirm'
  | 'handoff_paused';

export interface FloatingBarPayload {
  mode: FloatingBarMode;
  detail?: Record<string, unknown>;
}

interface ModeLayout {
  width: number;
  height: number;
  anchor: 'top-right' | 'top-center';
}

const COMPACT_SILENT_HANDOFF_LAYOUT: ModeLayout = {
  width: 296,
  height: 54,
  anchor: 'top-center',
};

const NON_FOCUSABLE_HANDOFF_MODES = new Set<FloatingBarMode>(['handoff_acting', 'handoff_thinking', 'handoff_listening']);

const MODE_LAYOUT = new Map<Exclude<FloatingBarMode, 'idle'>, ModeLayout>([
  ['dictating', { width: 254, height: 52, anchor: 'top-center' }],
  ['processing', { width: 236, height: 52, anchor: 'top-center' }],
  ['annotating', { width: 232, height: 52, anchor: 'top-center' }],
  ['meeting_offer', { width: 384, height: 184, anchor: 'top-right' }],
  ['meeting_recording', { width: 224, height: 52, anchor: 'top-right' }],
  ['save_destination', { width: 404, height: 222, anchor: 'top-right' }],
  ['result_toast', { width: 380, height: 52, anchor: 'top-right' }],
  ['error_toast', { width: 432, height: 54, anchor: 'top-right' }],
  ['handoff_ready', { width: 416, height: 126, anchor: 'top-center' }],
  ['handoff_listening', { width: 416, height: 126, anchor: 'top-center' }],
  ['handoff_thinking', { width: 416, height: 128, anchor: 'top-center' }],
  ['handoff_acting', { width: 416, height: 128, anchor: 'top-center' }],
  ['handoff_confirm', { width: 436, height: 174, anchor: 'top-center' }],
  ['handoff_paused', { width: 416, height: 128, anchor: 'top-center' }],
]);

function isCompactSilentHandoff(payload: FloatingBarPayload): boolean {
  return payload.mode.startsWith('handoff_') && payload.mode !== 'handoff_confirm' && payload.detail?.outputMode === 'silent';
}

function resolveModeLayout(payload: FloatingBarPayload): ModeLayout {
  if (payload.mode === 'idle') return { width: 200, height: 52, anchor: 'top-right' };
  if (isCompactSilentHandoff(payload)) return COMPACT_SILENT_HANDOFF_LAYOUT;
  return (
    MODE_LAYOUT.get(payload.mode) ?? {
      width: 200,
      height: 52,
      anchor: 'top-right',
    }
  );
}

export class FloatingBarWindow {
  private win: BrowserWindow | null = null;
  private ready = false;
  private pendingPayload: FloatingBarPayload | null = null;
  private temporaryFocus = false;

  constructor(private readonly preloadPath: string) {}

  private ensureWindow(): BrowserWindow {
    if (this.win && !this.win.isDestroyed()) return this.win;
    const win = new BrowserWindow({
      width: 192,
      height: 52,
      title: '',
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      paintWhenInitiallyHidden: true,
      hasShadow: false,
      resizable: false,
      movable: true,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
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
    // Always above DrawingOverlayWindow ('pop-up-menu', 0) so controls stay clickable while drawing.
    win.setAlwaysOnTop(true, 'screen-saver', 1);
    win.setContentProtection(true);

    const devServerUrl = process.env.VITE_DEV_SERVER_URL;
    if (devServerUrl) {
      const normalized = devServerUrl.replace(/\/+$/, '');
      void win.loadURL(`${normalized}/floating-bar`).catch(() => undefined);
    } else {
      void win
        .loadFile(path.join(__dirname, '../../../../dist/index.html'), {
          hash: '/floating-bar',
        })
        .catch(() => undefined);
    }

    this.ready = false;
    win.webContents.once('did-finish-load', () => {
      this.ready = true;
      if (win.isDestroyed() || !this.pendingPayload) return;
      win.webContents.send('ambient-floating-state', this.pendingPayload);
      if (this.pendingPayload.mode !== 'idle') {
        const needsFocus = this.resolveKeyboardFocus(this.pendingPayload.mode);
        win.setFocusable(needsFocus);
        win.setAlwaysOnTop(true, 'screen-saver', 1);
        this.presentWindow(win, needsFocus);
      }
    });

    win.on('closed', () => {
      this.win = null;
      this.ready = false;
    });

    this.win = win;
    return win;
  }

  private computeBounds(layout: ModeLayout): Electron.Rectangle {
    const workArea = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
    const x =
      layout.anchor === 'top-center'
        ? Math.round(workArea.x + (workArea.width - layout.width) / 2)
        : Math.round(workArea.x + workArea.width - layout.width - 18);
    return {
      x,
      y: Math.round(workArea.y + 10),
      width: layout.width,
      height: layout.height,
    };
  }

  private presentWindow(win: BrowserWindow, needsKeyboardFocus: boolean): void {
    if (needsKeyboardFocus) {
      win.show();
      if (app.isPackaged) win.focus();
    } else if (!win.isVisible()) {
      win.showInactive();
    }
    win.moveTop();
  }

  private syncPendingPayload(win: BrowserWindow, payload: FloatingBarPayload): void {
    this.pendingPayload = payload;
    if (this.ready && !win.isDestroyed()) {
      win.webContents.send('ambient-floating-state', payload);
    }
  }

  private resolveKeyboardFocus(mode: FloatingBarMode): boolean {
    if (NON_FOCUSABLE_HANDOFF_MODES.has(mode)) {
      this.temporaryFocus = false;
      return false;
    }
    const baseFocus = mode === 'save_destination' || mode === 'meeting_offer' || mode === 'handoff_confirm';
    const tempFocus = this.temporaryFocus && (mode === 'handoff_ready' || mode === 'handoff_paused');
    return baseFocus || tempFocus;
  }

  showState(payload: FloatingBarPayload): void {
    if (payload.mode === 'idle') {
      this.hide();
      return;
    }

    const win = this.ensureWindow();
    const needsKeyboardFocus = this.resolveKeyboardFocus(payload.mode);
    const layout = resolveModeLayout(payload);

    win.setFocusable(needsKeyboardFocus);
    win.setAlwaysOnTop(true, 'screen-saver', 1);
    win.setBounds(this.computeBounds(layout), false);
    this.syncPendingPayload(win, payload);
    if (this.ready) {
      this.presentWindow(win, needsKeyboardFocus);
    }
  }

  setFocusableTemporarily(focusable: boolean): void {
    this.temporaryFocus = focusable;
    if (!this.win || this.win.isDestroyed()) return;
    if (focusable) {
      this.win.setFocusable(true);
      this.win.show();
      this.win.focus();
      this.win.moveTop();
      return;
    }
    this.win.blur();
    this.win.setFocusable(false);
  }

  sendMeter(data: { micRms: number; sourceRms?: number; elapsedMs?: number }): void {
    if (!this.win || this.win.isDestroyed() || !this.ready || !this.win.isVisible()) return;
    this.win.webContents.send('ambient-floating-meter', data);
  }

  sendCommand(command: string, payload?: Record<string, unknown>): void {
    if (!this.win || this.win.isDestroyed() || !this.ready) return;
    this.win.webContents.send('ambient-floating-command', {
      command,
      ...(payload ?? {}),
    });
  }

  hide(): void {
    this.temporaryFocus = false;
    this.pendingPayload = { mode: 'idle' };
    if (!this.win || this.win.isDestroyed()) return;
    if (this.ready) {
      this.win.webContents.send('ambient-floating-state', { mode: 'idle' });
    }
    this.win.setAlwaysOnTop(false);
    this.win.setFocusable(false);
    this.win.hide();
  }

  destroy(): void {
    this.temporaryFocus = false;
    this.pendingPayload = null;
    if (this.win && !this.win.isDestroyed()) {
      this.win.setAlwaysOnTop(false);
      this.win.hide();
      this.win.destroy();
    }
    this.win = null;
    this.ready = false;
  }
}
