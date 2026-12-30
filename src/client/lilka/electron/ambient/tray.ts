import { Menu, nativeImage, Tray } from 'electron';

export interface AmbientTrayCallbacks {
  onStartDictation: () => void;
  onStartAnnotate: () => void;
  onToggleMeeting: () => void;
  onToggleHandoff: () => void;
  onPasteLast: () => void;
  onOpenCapturesLibrary: () => void;
  onOpenCaptureSettings: () => void;
  onShowMainWindow: () => void;
}

// 18x18 monochrome template PNG icon (Lilka `lk` monogram for macOS Menu Bar).
const TRAY_ICON_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABIAAAASCAYAAABWzo5XAAAABHNCSVQICAgIfAhkiAAAAAFzUkdCAK7OHOkAAAD7SURBVDiNzdI/K8VhGMbxDzEoGcjgRRisUgbyLngJBoPFexAbA2UzSwYRZTkDq1UcddQJg78p/Sz3qbvT74djce56hue6r77P9dzPQ7fWEk6xl7RxnMSa+y1oEwUekzYVWoGFnwC9HWfvRtAknuLKlxiGvj9AjjCAK0zjodNEGVIPSLPV/A7USlvDXYI0AlIvM1dVDSvYD8gzduJapbURw2smbQyzeIveZ/pX81Wg9TC8xMkwEwmKeKXVBHrFRBloMZnOcZD27/HLYS3pNxhtBw3iNpla6zpBxOMcpv4Z+qEnmUawHJEbOMYuPtoOHcJ2zOweW7iomtn/1RdldUjwBg6EGQAAAABJRU5ErkJggg==';

export class AmbientMenuTray {
  private tray: Tray | null = null;
  private statusLabel = 'Pronto';

  constructor(private readonly callbacks: AmbientTrayCallbacks) {}

  start(): void {
    if (process.platform !== 'darwin' || this.tray) return;
    const img = nativeImage.createFromDataURL(TRAY_ICON_DATA_URL);
    img.setTemplateImage(true);
    this.tray = new Tray(img);
    this.tray.setToolTip('Lilka — Voz, Captura, Reuniões e Handoff');
    this.rebuildMenu();
  }

  setStatus(label: string): void {
    this.statusLabel = label;
    if (this.tray) {
      this.tray.setToolTip(`Lilka — ${label}`);
      this.rebuildMenu();
    }
  }

  private rebuildMenu(): void {
    if (!this.tray) return;
    const menu = Menu.buildFromTemplate([
      { label: `Lilka · ${this.statusLabel}`, enabled: false },
      { type: 'separator' },
      { label: 'Ditado por Voz (⌥ Space)', click: () => this.callbacks.onStartDictation() },
      { label: 'Captura de Tela Anotada (⌥⇧ A)', click: () => this.callbacks.onStartAnnotate() },
      { label: 'Gravar Reunião (⌥⇧ M)', click: () => this.callbacks.onToggleMeeting() },
      { label: 'Handoff — Controle ao Vivo (⌃ Space)', click: () => this.callbacks.onToggleHandoff() },
      { label: 'Colar Último Ditado (⌥⇧ V)', click: () => this.callbacks.onPasteLast() },
      { type: 'separator' },
      { label: 'Abrir Handoff', click: () => this.callbacks.onOpenCapturesLibrary() },
      { label: 'Configurações do Handoff', click: () => this.callbacks.onOpenCaptureSettings() },
      { label: 'Abrir Lilka', click: () => this.callbacks.onShowMainWindow() },
    ]);
    this.tray.setContextMenu(menu);
  }

  stop(): void {
    if (this.tray) {
      this.tray.destroy();
      this.tray = null;
    }
  }
}
