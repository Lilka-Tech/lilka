import { randomUUID } from 'node:crypto';
import type { BrowserWindow, WebContents } from 'electron';
import { getWorkBrowserPartition } from '../features/projects/views/browser/workBrowserPartition';
import type { WorkBrowserHost } from './work-browser-bridge.types';
import type { WorkBrowserWaitUntil } from './work-browser-driver.types';
import { readWorkBrowserProfileConfig } from './work-browser-profile-store';
import { applyWorkBrowserSessionConfig, attachWorkBrowserGuestObservers } from './work-browser-session';
import {
  findWorkBrowserTab,
  listWorkBrowserTabs,
  registerWorkBrowserTab,
  resolveWorkBrowserWebContents,
  unregisterWorkBrowserTab,
} from './work-browser-tab-registry';
import { getTabState, resolveTabIdOrAlias } from './work-browser-tab-state';

const RENDERER_BOOT_WAIT_MS = 2200;
const RENDERER_POLL_INTERVAL_MS = 100;
const HEADLESS_IDLE_TTL_MS = 5 * 60 * 1000;

type HeadlessEntry = {
  projectId: string;
  tabId: string;
  win: BrowserWindow;
  timer: ReturnType<typeof setTimeout>;
};

const headlessByKey = new Map<string, HeadlessEntry>();

function headlessKey(projectId: string, tabId: string): string {
  return `${projectId}::${tabId}`;
}

function resetIdleTimer(entry: HeadlessEntry): void {
  clearTimeout(entry.timer);
  const keepOpen = getTabState(entry.projectId, entry.tabId)?.options.keepOpen === true;
  if (keepOpen) return;
  entry.timer = setTimeout(() => {
    closeHeadlessWorkBrowser(entry.projectId, entry.tabId);
  }, HEADLESS_IDLE_TTL_MS);
}

export function closeHeadlessWorkBrowser(projectId: string, tabId?: string): void {
  const keys = [...headlessByKey.keys()].filter((key) => {
    const entry = headlessByKey.get(key);
    if (!entry || entry.projectId !== projectId) return false;
    return tabId ? entry.tabId === tabId : true;
  });

  for (const key of keys) {
    const entry = headlessByKey.get(key);
    if (!entry) continue;
    clearTimeout(entry.timer);
    headlessByKey.delete(key);
    unregisterWorkBrowserTab(entry.projectId, entry.tabId);
    try {
      if (!entry.win.isDestroyed()) entry.win.destroy();
    } catch {
      /* already closed */
    }
  }
}

export function closeAllHeadlessWorkBrowsers(): void {
  for (const entry of [...headlessByKey.values()]) {
    closeHeadlessWorkBrowser(entry.projectId, entry.tabId);
  }
}

export function isHeadlessWorkBrowserTab(projectId: string, tabId: string): boolean {
  return headlessByKey.has(headlessKey(projectId, tabId));
}

export async function waitForWebContentsLoadState(wc: WebContents, waitUntil: WorkBrowserWaitUntil = 'domcontentloaded', timeoutMs = 15_000): Promise<void> {
  if (wc.isDestroyed() || waitUntil === 'commit') return;
  const bounded = Math.max(200, Math.min(timeoutMs, 60_000));

  if (waitUntil === 'domcontentloaded' || waitUntil === 'load') {
    const readyState = (await wc.executeJavaScript('document.readyState', true).catch(() => '')) as string;
    if (waitUntil === 'domcontentloaded' && (readyState === 'interactive' || readyState === 'complete')) return;
    if (waitUntil === 'load' && readyState === 'complete') return;

    await new Promise<void>((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (!wc.isDestroyed()) {
          wc.removeListener('dom-ready', onDomReady);
          wc.removeListener('did-finish-load', onLoad);
          wc.removeListener('did-fail-load', finish);
        }
        resolve();
      };
      const onDomReady = () => {
        if (waitUntil === 'domcontentloaded') finish();
      };
      const onLoad = () => finish();
      const timer = setTimeout(finish, bounded);
      wc.on('dom-ready', onDomReady);
      wc.on('did-finish-load', onLoad);
      wc.on('did-fail-load', finish);
    });
    return;
  }

  // networkidle: wait for load first, then quiet window of 450ms without pending fetch/XHR or document loading
  await waitForWebContentsLoadState(wc, 'load', Math.min(bounded, 12_000));
  await new Promise((resolve) => setTimeout(resolve, 450));
}

export async function createHeadlessWorkBrowserTab(
  projectId: string,
  options: { tabId?: string; url?: string; activate?: boolean; waitUntil?: WorkBrowserWaitUntil; timeoutMs?: number } = {},
): Promise<{ wc: WebContents; tabId: string } | null> {
  try {
    const { BrowserWindow: ElectronBrowserWindow, session } = require('electron') as typeof import('electron');
    if (typeof ElectronBrowserWindow !== 'function') return null;

    const partition = getWorkBrowserPartition(projectId);
    const targetSession = session.fromPartition(partition);
    applyWorkBrowserSessionConfig(targetSession, projectId);

    const win = new ElectronBrowserWindow({
      show: false,
      width: 1280,
      height: 800,
      webPreferences: {
        partition,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    const wc = win.webContents;
    attachWorkBrowserGuestObservers(wc, projectId);

    const tabId = options.tabId?.trim() || `headless-${projectId.slice(0, 8)}-${randomUUID().slice(0, 6)}`;
    const startUrl = options.url?.trim() || 'about:blank';

    registerWorkBrowserTab({
      projectId,
      tabId,
      webContentsId: wc.id,
      url: startUrl,
      title: startUrl,
      active: options.activate !== false,
    });

    const entry: HeadlessEntry = {
      projectId,
      tabId,
      win,
      timer: setTimeout(() => closeHeadlessWorkBrowser(projectId, tabId), HEADLESS_IDLE_TTL_MS),
    };
    headlessByKey.set(headlessKey(projectId, tabId), entry);
    resetIdleTimer(entry);

    win.once('closed', () => {
      const current = headlessByKey.get(headlessKey(projectId, tabId));
      if (current?.win === win) {
        clearTimeout(current.timer);
        headlessByKey.delete(headlessKey(projectId, tabId));
        unregisterWorkBrowserTab(projectId, tabId);
      }
    });

    if (startUrl && startUrl !== 'about:blank') {
      await wc.loadURL(startUrl).catch(() => undefined);
      await waitForWebContentsLoadState(wc, options.waitUntil ?? 'domcontentloaded', options.timeoutMs ?? 15_000);
    }
    return { wc, tabId };
  } catch {
    return null;
  }
}

export async function ensureWorkBrowserWebContents(
  host: WorkBrowserHost,
  projectId: string,
  options: { tabId?: string; initialUrl?: string } = {},
): Promise<WebContents | 'no_tab' | 'stale_webcontents'> {
  const resolvedTabId = resolveTabIdOrAlias(projectId, options.tabId);
  const existing = resolveWorkBrowserWebContents(projectId, resolvedTabId);
  if (existing && !existing.isDestroyed()) {
    const matchedTab = findWorkBrowserTab(projectId, resolvedTabId);
    if (matchedTab) {
      const headless = headlessByKey.get(headlessKey(projectId, matchedTab.tabId));
      if (headless && existing.id === headless.win.webContents.id) resetIdleTimer(headless);
    }
    return existing;
  }

  // If a specific tabId was requested and other tabs exist, don't mask a stale tab reference.
  if (resolvedTabId && listWorkBrowserTabs(projectId).length > 0) {
    return 'stale_webcontents';
  }

  if (!host.supportsAutoBoot) {
    return listWorkBrowserTabs(projectId).length === 0 ? 'no_tab' : 'stale_webcontents';
  }

  const profile = readWorkBrowserProfileConfig(projectId);
  const startUrl = options.initialUrl ?? profile.homeUrl ?? 'about:blank';

  // Step 1: Ask an open Lilka window to boot the project's WorkBrowserPanel tabs so
  // the user sees live navigation when the project is open.
  host.notifyRenderer('work-browser-agent-ensure-panel', {
    projectId,
    ...(options.initialUrl ? { url: options.initialUrl } : {}),
  });

  const deadline = Date.now() + RENDERER_BOOT_WAIT_MS;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, RENDERER_POLL_INTERVAL_MS));
    const booted = resolveWorkBrowserWebContents(projectId, resolvedTabId);
    if (booted && !booted.isDestroyed()) return booted;
  }

  // Step 2: Transparently spawn a hidden project-partitioned BrowserWindow when no
  // visible WorkBrowserPanel for this project is mounted.
  const created = await createHeadlessWorkBrowserTab(projectId, {
    tabId: resolvedTabId ?? `headless-${projectId.slice(0, 12)}`,
    url: startUrl,
    activate: true,
  });
  return created?.wc ?? 'no_tab';
}
