export type ElectronWebviewElement = HTMLElement & {
  getURL?: () => string;
  getTitle?: () => string;
  getWebContentsId?: () => number;
  canGoBack?: () => boolean;
  canGoForward?: () => boolean;
  goBack?: () => void;
  goForward?: () => void;
  reload?: () => void;
};

function canonicalWebviewUrl(url: string): string {
  try {
    return new URL(url.trim()).href;
  } catch {
    return url.trim();
  }
}

/** Electron guest APIs (e.g. loadURL) require dom-ready; `src` works as soon as the tag is in the DOM. */
export function setWorkBrowserWebviewUrl(webview: ElectronWebviewElement, url: string, domReady = false): void {
  const trimmed = url.trim();
  if (!trimmed) return;

  const next = canonicalWebviewUrl(trimmed);
  const currentAttr = webview.getAttribute('src')?.trim();
  if (currentAttr && canonicalWebviewUrl(currentAttr) === next) return;

  if (domReady) {
    const fromGuest = readGuestUrl(webview);
    if (fromGuest && fromGuest !== 'about:blank' && canonicalWebviewUrl(fromGuest) === next) return;
  }

  webview.setAttribute('src', trimmed);
}

export function readWorkBrowserWebviewUrl(webview: ElectronWebviewElement, eventUrl: string | undefined, domReady: boolean): string {
  const fromEvent = eventUrl?.trim();
  if (fromEvent && fromEvent !== 'about:blank') return fromEvent;
  if (domReady) {
    const fromGuest = readGuestUrl(webview);
    if (fromGuest && fromGuest !== 'about:blank') return fromGuest;
  }
  return webview.getAttribute('src')?.trim() ?? '';
}

function readGuestUrl(webview: ElectronWebviewElement): string | undefined {
  try {
    return webview.getURL?.();
  } catch {
    // A guest can detach between its last dom-ready event and this read.
    return undefined;
  }
}
