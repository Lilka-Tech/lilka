export type BrowserWebview = HTMLWebViewElement & {
  src: string;
  executeJavaScript: (script: string) => Promise<unknown>;
  getWebContentsId: () => number;
  canGoBack: () => boolean;
  canGoForward: () => boolean;
  goBack: () => void;
  goForward: () => void;
  reload: () => void;
};

export interface BrowserTab {
  id: string;
  title: string;
  url: string;
  loading: boolean;
  favicon?: string;
}

export interface BrowserRuntime {
  getActiveTabId: () => string;
  getTabs: () => BrowserTab[];
  getWebview: (tabId: string) => BrowserWebview | null;
  isWebviewReady: (tabId: string) => boolean;
  waitForWebviewReady: (tabId: string, timeoutMs?: number) => Promise<boolean>;
  setTabs: (updater: (tabs: BrowserTab[]) => BrowserTab[]) => void;
  setActiveTabId: (id: string) => void;
  isAgentControlActive: () => boolean;
}

let runtime: BrowserRuntime | null = null;

export function registerBrowserRuntime(next: BrowserRuntime) {
  runtime = next;
}

export function unregisterBrowserRuntime() {
  runtime = null;
}

export function getBrowserRuntime(): BrowserRuntime | null {
  return runtime;
}

export function isBrowserRuntimeRegistered(): boolean {
  return runtime !== null;
}
