import { join } from 'node:path';
import type { WebContents } from 'electron';
import { app, ipcMain } from 'electron';
import { isWorkBrowserPartition } from '../features/projects/views/browser/workBrowserPartition';
import { workBrowserContentsPartition } from './work-browser-session';
import { effectiveWebMcpEnabled, readWebMcpPreference, setEffectiveWebMcpEnabled, writeWebMcpPreference } from './work-browser-webmcp-preferences';

/** Opt-in WebMCP / `navigator.modelContext` for Work Browser guest webviews. */
export function isWorkBrowserWebMcpEnabled(): boolean {
  return effectiveWebMcpEnabled();
}

let commandLineRegistered = false;
let effectiveEnabled = false;

/** Must run before `app.whenReady()` (same timing as other `appendSwitch` calls). */
export function registerWorkBrowserWebMcpCommandLine(): void {
  if (commandLineRegistered) return;
  commandLineRegistered = true;
  const file = join(app.getPath('userData'), 'work-browser-webmcp.json');
  const environment = process.env.LILKA_WORK_BROWSER_WEBMCP;
  const environmentOverride = environment === '1' || environment === '0';
  effectiveEnabled = environmentOverride ? environment === '1' : readWebMcpPreference(file);
  setEffectiveWebMcpEnabled(effectiveEnabled);
  const status = () => ({
    enabled: effectiveEnabled,
    requested: readWebMcpPreference(file),
    environmentOverride,
    restartRequired: !environmentOverride && effectiveEnabled !== readWebMcpPreference(file),
  });
  ipcMain.handle('work-browser-webmcp-status', () => status());
  ipcMain.handle('work-browser-webmcp-preference', (event, enabled: unknown) => {
    if (event.sender.getType() === 'webview' || typeof enabled !== 'boolean') throw new Error('Invalid WebMCP preference request');
    writeWebMcpPreference(file, enabled);
    return status();
  });
  // Chromium 146: WebMCPTesting also enables the producer WebMCP API.
  // ModelContext is an interface name, not the Blink feature flag.
  if (effectiveEnabled) app.commandLine.appendSwitch('enable-blink-features', 'WebMCPTesting');
}

export function applyWorkBrowserWebMcpToGuest(contents: WebContents): void {
  if (!isWorkBrowserWebMcpEnabled()) return;
  const partition = workBrowserContentsPartition(contents);
  if (!isWorkBrowserPartition(partition)) return;
  contents.on('dom-ready', () => {
    if (contents.isDestroyed()) return;
    void contents.executeJavaScript('window.__lilkaWorkBrowserWebMcp=1', true).catch(() => undefined);
  });
}
