import type { WebContents } from 'electron';
import { workBrowserContentsPartition } from './work-browser-session';
import { app } from 'electron';
import { isWorkBrowserPartition } from '../features/projects/views/browser/workBrowserPartition';

/** Opt-in WebMCP / `navigator.modelContext` for Work Browser guest webviews. */
export function isWorkBrowserWebMcpEnabled(): boolean {
  return process.env.LILKA_WORK_BROWSER_WEBMCP === '1';
}

let commandLineRegistered = false;

/** Must run before `app.whenReady()` (same timing as other `appendSwitch` calls). */
export function registerWorkBrowserWebMcpCommandLine(): void {
  if (!isWorkBrowserWebMcpEnabled() || commandLineRegistered) return;
  commandLineRegistered = true;
  app.commandLine.appendSwitch('enable-blink-features', 'ModelContext');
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
