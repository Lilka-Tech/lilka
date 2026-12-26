import type { Session, WebContents } from 'electron';
import { getWorkBrowserPartition, isWorkBrowserPartition } from '../features/projects/views/browser/workBrowserPartition';
import type { WorkBrowserProfileConfig } from '../features/projects/views/browser/workBrowserProfile.types';
import { attachWorkBrowserDownloadObserver } from './work-browser-cdp';
import { consumePendingLocalStorageSeed, readWorkBrowserProfileConfig, recordWorkBrowserHistory } from './work-browser-profile-store';
import { attachWorkBrowserGuestConsoleTelemetry, attachWorkBrowserSessionTelemetry } from './work-browser-telemetry';

// Electron Session has no public `partition` property. Remember the trusted
// attachment parameters by Session identity before the guest is created.
const partitions = new WeakMap<Session, string>();
const originalUserAgents = new WeakMap<Session, string>();
const observedGuests = new WeakSet<WebContents>();

export function rememberWorkBrowserSession(session: Session, partition: string): void {
  if (isWorkBrowserPartition(partition)) partitions.set(session, partition);
}

export function workBrowserContentsPartition(contents: Pick<WebContents, 'session'>): string {
  return partitions.get(contents.session) ?? '';
}

export function normalizeChromeCompatibleUserAgent(baseUserAgent: string): string {
  return baseUserAgent
    .replace(/\s+Lilka\/[^\s]+/gi, '')
    .replace(/\s+Electron\/[^\s]+/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function resolveEffectiveUserAgent(baseUserAgent: string, config: Pick<WorkBrowserProfileConfig, 'userAgentMode' | 'customUserAgent'>): string {
  if (config.userAgentMode === 'electron_default') return baseUserAgent;
  if (config.userAgentMode === 'custom' && config.customUserAgent.trim()) return config.customUserAgent.trim();
  return normalizeChromeCompatibleUserAgent(baseUserAgent);
}

export function applyWorkBrowserSessionConfig(targetSession: Session, projectId: string): void {
  const partition = getWorkBrowserPartition(projectId);
  rememberWorkBrowserSession(targetSession, partition);
  const config = readWorkBrowserProfileConfig(projectId);

  if (typeof targetSession.getUserAgent === 'function' && typeof targetSession.setUserAgent === 'function') {
    const original = originalUserAgents.get(targetSession) ?? targetSession.getUserAgent();
    if (!originalUserAgents.has(targetSession)) originalUserAgents.set(targetSession, original);
    const desired = resolveEffectiveUserAgent(original, config);
    if (desired && desired !== targetSession.getUserAgent()) {
      targetSession.setUserAgent(desired);
    }
  }

  attachWorkBrowserSessionTelemetry(targetSession, projectId, () => readWorkBrowserProfileConfig(projectId).defaultHeaders);
  attachWorkBrowserDownloadObserver(targetSession, projectId);
}

export function getConfiguredWorkBrowserSession(projectId: string): Session {
  const { session } = require('electron') as typeof import('electron');
  const targetSession = session.fromPartition(getWorkBrowserPartition(projectId));
  applyWorkBrowserSessionConfig(targetSession, projectId);
  return targetSession;
}

export function attachWorkBrowserGuestObservers(contents: WebContents, projectId: string): void {
  if (observedGuests.has(contents)) return;
  observedGuests.add(contents);

  attachWorkBrowserGuestConsoleTelemetry(contents, projectId);

  const seedPendingLocalStorage = () => {
    if (contents.isDestroyed()) return;
    const currentUrl = typeof contents.getURL === 'function' ? contents.getURL() : '';
    let origin = '';
    try {
      const parsed = new URL(currentUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return;
      origin = parsed.origin;
    } catch {
      return;
    }
    const entries = consumePendingLocalStorageSeed(projectId, origin);
    if (!entries) return;
    void contents
      .executeJavaScript(
        `(() => {
          const entries = ${JSON.stringify(entries)};
          let written = 0;
          for (const [k, v] of Object.entries(entries)) {
            try {
              if (localStorage.getItem(k) === null) {
                localStorage.setItem(k, v);
                written += 1;
              }
            } catch {}
          }
          return written;
        })()`,
        true,
      )
      .then((written) => {
        // Reload once on first-visit seed so early-boot SPAs (e.g. Teams MSAL, Slack) pick up the imported tokens.
        if (typeof written === 'number' && written > 0 && !contents.isDestroyed() && typeof contents.reload === 'function') {
          contents.reload();
        }
      })
      .catch(() => undefined);
  };

  contents.on('did-navigate', (_event, url) => {
    if (typeof url === 'string') recordWorkBrowserHistory(projectId, url, typeof contents.getTitle === 'function' ? contents.getTitle() : undefined);
  });
  contents.on('did-navigate-in-page', (_event, url, isMainFrame) => {
    if (isMainFrame === false) return;
    if (typeof url === 'string') recordWorkBrowserHistory(projectId, url, typeof contents.getTitle === 'function' ? contents.getTitle() : undefined);
  });
  contents.on('page-title-updated', (_event, title) => {
    const url = typeof contents.getURL === 'function' ? contents.getURL() : '';
    if (url) recordWorkBrowserHistory(projectId, url, title);
  });
  contents.on('dom-ready', seedPendingLocalStorage);
}
