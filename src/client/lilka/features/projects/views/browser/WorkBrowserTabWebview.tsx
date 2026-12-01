import { type CSSProperties, createElement, useCallback, useEffect, useRef } from 'react';
import { pickPageFavicon } from './workBrowserFavicon';
import { getWorkBrowserPartition } from './workBrowserPartition';
import { type ElectronWebviewElement, readWorkBrowserWebviewUrl, setWorkBrowserWebviewUrl } from './workBrowserWebviewNavigation';

export type { ElectronWebviewElement };

const WORK_BROWSER_WEB_PREFERENCES = 'contextIsolation=yes,disableHttpCache=no,nodeIntegration=no';

function workBrowserGuestPreloadPath(): string | undefined {
  return typeof window !== 'undefined' ? window.electronAPI?.workBrowserWebviewPreloadPath : undefined;
}

type WebviewNavigationEvent = Event & { url?: string };
type WebviewTitleEvent = Event & { title?: string };
type WebviewFaviconEvent = Event & { favicons?: string[] };

const hostStyle = (active: boolean): CSSProperties => ({
  position: 'absolute',
  inset: 0,
  display: active ? 'flex' : 'none',
  flex: 1,
  minWidth: 0,
  minHeight: 0,
});

export function WorkBrowserTabWebview({
  projectId,
  protectionReason,
  tabId,
  active,
  url,
  onUrlChange,
  onTitleChange,
  onFaviconChange,
  onWebviewReady,
  onGuestDomReady,
  onProtectionSnapshot,
}: {
  projectId: string;
  protectionReason?: string | null;
  tabId: string;
  active: boolean;
  url: string;
  onUrlChange: (tabId: string, url: string) => void;
  onTitleChange: (tabId: string, title: string) => void;
  onFaviconChange?: (tabId: string, faviconUrl: string) => void;
  onWebviewReady?: (tabId: string, webview: ElectronWebviewElement | null) => void;
  onProtectionSnapshot?: (state: import('@/client/lilka/electron/work-browser-guest-lifecycle').WorkBrowserGuestProtection) => void;
  onGuestDomReady?: (tabId: string, webview: ElectronWebviewElement) => void;
}) {
  const webviewRef = useRef<ElectronWebviewElement | null>(null);
  const domReadyRef = useRef(false);
  const callbacksRef = useRef({ onUrlChange, onTitleChange, onFaviconChange, onGuestDomReady, onProtectionSnapshot });
  callbacksRef.current = { onUrlChange, onTitleChange, onFaviconChange, onGuestDomReady, onProtectionSnapshot };
  const attachWebview = useCallback((node: ElectronWebviewElement | null) => {
    domReadyRef.current = false;
    webviewRef.current = node;
  }, []);

  useEffect(() => {
    onWebviewReady?.(tabId, webviewRef.current);
    return () => onWebviewReady?.(tabId, null);
  }, [onWebviewReady, tabId]);

  useEffect(() => {
    const webview = webviewRef.current;
    if (!webview || !url) return;
    setWorkBrowserWebviewUrl(webview, url, domReadyRef.current);
  }, [url]);

  useEffect(() => {
    const webview = webviewRef.current;
    if (!webview) return;

    const syncFromEvent = (event: Event) => {
      const detail = event as WebviewNavigationEvent;
      const nextUrl = readWorkBrowserWebviewUrl(webview, detail.url, domReadyRef.current);
      if (nextUrl && nextUrl !== 'about:blank') callbacksRef.current.onUrlChange(tabId, nextUrl);
    };

    const onTitleUpdated = (event: Event) => {
      const fromEvent = (event as WebviewTitleEvent).title?.trim();
      if (fromEvent) {
        callbacksRef.current.onTitleChange(tabId, fromEvent);
        return;
      }
      if (!domReadyRef.current) return;
      try {
        const title = webview.getTitle?.()?.trim();
        if (title) callbacksRef.current.onTitleChange(tabId, title);
      } catch {
        // Electron may have detached the guest during navigation or teardown.
      }
    };

    const onFaviconUpdated = (event: Event) => {
      const favicons = (event as WebviewFaviconEvent).favicons ?? [];
      const resolved = pickPageFavicon(favicons, readWorkBrowserWebviewUrl(webview, undefined, domReadyRef.current) || webview.getAttribute('src') || '');
      if (resolved) callbacksRef.current.onFaviconChange?.(tabId, resolved);
    };

    const onDomReady = () => {
      domReadyRef.current = true;
      try {
        const id = webview.getWebContentsId?.();
        if (id)
          void window.electronAPI?.getWorkBrowserGuestProtection?.(id).then((state) => {
            if (state) callbacksRef.current.onProtectionSnapshot?.(state);
          });
      } catch {
        /* Unknown remains protected. */
      }
      onTitleUpdated(new Event('dom-ready'));
      callbacksRef.current.onGuestDomReady?.(tabId, webview);
    };

    webview.addEventListener('did-navigate', syncFromEvent);
    webview.addEventListener('did-navigate-in-page', syncFromEvent);
    webview.addEventListener('page-title-updated', onTitleUpdated);
    webview.addEventListener('page-favicon-updated', onFaviconUpdated);
    webview.addEventListener('dom-ready', onDomReady);

    return () => {
      domReadyRef.current = false;
      webview.removeEventListener('did-navigate', syncFromEvent);
      webview.removeEventListener('did-navigate-in-page', syncFromEvent);
      webview.removeEventListener('page-title-updated', onTitleUpdated);
      webview.removeEventListener('page-favicon-updated', onFaviconUpdated);
      webview.removeEventListener('dom-ready', onDomReady);
    };
  }, [tabId]);

  return (
    <div style={hostStyle(active)} aria-hidden={!active} data-guest-protection={protectionReason ?? 'clean'}>
      {createElement('webview', {
        ref: attachWebview,
        partition: getWorkBrowserPartition(projectId),
        preload: workBrowserGuestPreloadPath(),
        webpreferences: WORK_BROWSER_WEB_PREFERENCES,
        allowpopups: '',
        style: { flex: 1, width: '100%', height: '100%', border: 0, backgroundColor: '#ffffff' },
      })}
    </div>
  );
}
