import { type CSSProperties, createElement, useCallback, useEffect, useRef } from 'react';
import {
  clearExternalSelection,
  publishExternalSelection,
  type SelectionRect,
} from '@/client/lilka/features/chat/components/SelectionComment/universalSelectionEvents';
import { pickPageFavicon } from './workBrowserFavicon';
import { getWorkBrowserPartition } from './workBrowserPartition';
import { type ElectronWebviewElement, readWorkBrowserWebviewUrl, setWorkBrowserWebviewUrl } from './workBrowserWebviewNavigation';

export type { ElectronWebviewElement };

const WORK_BROWSER_WEB_PREFERENCES = 'contextIsolation=yes,disableHttpCache=no,nodeIntegration=no';

function workBrowserGuestPreloadPath(): string | undefined {
  return typeof window !== 'undefined' ? window.electronAPI?.workBrowserWebviewPreloadPath : undefined;
}

type WebviewNavigationEvent = Event & { url?: string; isMainFrame?: boolean };
type WebviewTitleEvent = Event & { title?: string };
type WebviewFaviconEvent = Event & { favicons?: string[] };
type WebviewIpcMessageEvent = Event & { channel?: string; args?: unknown[] };

interface GuestSelectionPayload {
  text?: unknown;
  rect?: Partial<SelectionRect> | null;
  url?: unknown;
  title?: unknown;
}

function translateGuestRect(webview: Element, guestRect: Partial<SelectionRect> | null | undefined): SelectionRect | null {
  if (!guestRect) return null;
  const left = typeof guestRect.left === 'number' && Number.isFinite(guestRect.left) ? guestRect.left : null;
  const top = typeof guestRect.top === 'number' && Number.isFinite(guestRect.top) ? guestRect.top : null;
  const bottom = typeof guestRect.bottom === 'number' && Number.isFinite(guestRect.bottom) ? guestRect.bottom : null;
  const right = typeof guestRect.right === 'number' && Number.isFinite(guestRect.right) ? guestRect.right : null;
  if (left === null || top === null || bottom === null || right === null) return null;
  const host = webview.getBoundingClientRect();
  const clampedLeft = Math.max(host.left, Math.min(host.left + left, host.right));
  const clampedRight = Math.max(clampedLeft, Math.min(host.left + right, host.right));
  const clampedTop = Math.max(host.top, Math.min(host.top + top, host.bottom));
  const clampedBottom = Math.max(clampedTop, Math.min(host.top + bottom, host.bottom));
  return {
    left: clampedLeft,
    top: clampedTop,
    right: clampedRight,
    bottom: clampedBottom,
    width: Math.max(1, clampedRight - clampedLeft),
    height: Math.max(1, clampedBottom - clampedTop),
  };
}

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
  const activeRef = useRef(active);
  activeRef.current = active;
  const urlRef = useRef(url);
  urlRef.current = url;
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
    if (!active) clearExternalSelection(`webview:${tabId}`);
  }, [active, tabId]);

  useEffect(() => {
    const webview = webviewRef.current;
    if (!webview) return;

    const selectionId = `webview:${tabId}`;
    const syncFromEvent = (event: Event) => {
      const detail = event as WebviewNavigationEvent;
      // Electron fires `did-navigate-in-page` for iframes too (e.g. silent OAuth / MSAL authv2 frames).
      // Updating tab state from a subframe URL would force-navigate the main frame into the auth iframe.
      if (detail.isMainFrame === false) return;
      clearExternalSelection(selectionId);
      const nextUrl = readWorkBrowserWebviewUrl(webview, detail.url, domReadyRef.current);
      if (nextUrl && nextUrl !== 'about:blank') callbacksRef.current.onUrlChange(tabId, nextUrl);
    };

    const onIpcMessage = (event: Event) => {
      const ipcEvent = event as WebviewIpcMessageEvent;
      if (ipcEvent.channel !== 'work-browser-guest-selection') return;
      if (!activeRef.current) {
        clearExternalSelection(selectionId);
        return;
      }
      const payload = (ipcEvent.args?.[0] ?? null) as GuestSelectionPayload | null;
      const text = typeof payload?.text === 'string' ? payload.text.trim() : '';
      if (!text) {
        clearExternalSelection(selectionId);
        return;
      }
      const rect = translateGuestRect(webview, payload?.rect);
      if (!rect) return;
      const pageUrl = typeof payload?.url === 'string' && payload.url.trim() ? payload.url.trim() : urlRef.current;
      const pageTitle = typeof payload?.title === 'string' ? payload.title.trim() : '';
      const sourceLabel = pageTitle && pageTitle !== pageUrl ? `${pageTitle} (${pageUrl})` : pageUrl;
      publishExternalSelection({
        id: selectionId,
        text,
        sourceLabel,
        sourceKind: 'web',
        rect,
      });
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
    webview.addEventListener('ipc-message', onIpcMessage);

    return () => {
      domReadyRef.current = false;
      clearExternalSelection(selectionId);
      webview.removeEventListener('did-navigate', syncFromEvent);
      webview.removeEventListener('did-navigate-in-page', syncFromEvent);
      webview.removeEventListener('page-title-updated', onTitleUpdated);
      webview.removeEventListener('page-favicon-updated', onFaviconUpdated);
      webview.removeEventListener('dom-ready', onDomReady);
      webview.removeEventListener('ipc-message', onIpcMessage);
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
