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

// 18x18 monochrome template PNG icon (crisp circle+mic glyph for macOS Menu Bar).
const TRAY_ICON_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABIAAAASCAYAAABWzo5XAAAACXBIWXMAAAsTAAALEwEAmpwYAAAAZ0lEQVR4nO2Tyw2AMAxE30oK0AXTQBcswg40wRKYQBpIA7lL4B8gIfgQ8vK2Zcv25kSIAJ8C3iIAsQBs3uW12yEArwC8AtAD4C/g0x1e60D75C8h6q4z7Qngl5562wG8qL8hD7wA5K0Z8l1wV1AAAAAASUVORK5CYII=';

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
      { label: 'Biblioteca Global de Capturas', click: () => this.callbacks.onOpenCapturesLibrary() },
      { label: 'Configurações de Captura & Voz', click: () => this.callbacks.onOpenCaptureSettings() },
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
