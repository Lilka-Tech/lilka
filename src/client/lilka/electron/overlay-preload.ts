import { contextBridge, type IpcRendererEvent, ipcRenderer } from 'electron';

/**
 * Preload for the Computer Use cursor overlay window. The overlay renders under
 * `contextIsolation: true` + `nodeIntegration: false` (same hardening as the
 * main window), so the renderer cannot `require('electron')`. This preload is
 * the only bridge: it exposes a minimal, receive-only API that forwards
 * `overlay:render` messages to the page. No renderer→main channel is exposed —
 * the overlay is display-only and never sends anything back.
 */
contextBridge.exposeInMainWorld('overlayApi', {
  onRender: (callback: (message: unknown) => void) => {
    ipcRenderer.on('overlay:render', (_event: IpcRendererEvent, message: unknown) => callback(message));
  },
});
