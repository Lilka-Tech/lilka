export type WorkBrowserTabSummary = {
  tabId: string;
  url: string;
  title: string;
  active: boolean;
  alias?: string;
  group?: string;
  headless?: boolean;
  readOnly?: boolean;
  allowedOrigins?: string[];
  handoff?: { mode: 'handoff' | 'demonstrate'; message: string; startedAt: string };
};

export type WorkBrowserTargetInput = {
  ref?: string;
  selector?: string;
  role?: string;
  name?: string;
  exact?: boolean;
  text?: string;
  label?: string;
  placeholder?: string;
  testId?: string;
  altText?: string;
  title?: string;
  nth?: number;
  frame?: string | string[];
  x?: number;
  y?: number;
  strict?: boolean;
};

export type WorkBrowserWaitUntilOption = 'commit' | 'domcontentloaded' | 'load' | 'networkidle';

export type WorkBrowserCookieInput = {
  url?: string;
  domain?: string;
  name: string;
  value: string;
  path?: string;
  secure?: boolean;
  httpOnly?: boolean;
  sameSite?: 'unspecified' | 'no_restriction' | 'lax' | 'strict';
  expirationDate?: number;
};

export type WorkBrowserOpenTabOptions = {
  activate?: boolean;
  id?: string;
  group?: string;
  readOnly?: boolean;
  allowedOrigins?: string[];
  keepOpen?: boolean;
  background?: boolean;
  waitUntil?: WorkBrowserWaitUntilOption;
  timeoutMs?: number;
};

export type WorkBrowserEmulateInput = {
  tabId?: string;
  preset?: 'desktop' | 'mobile_iphone' | 'mobile_android' | 'tablet_ipad';
  viewport?: { width: number; height: number; deviceScaleFactor?: number; mobile?: boolean; hasTouch?: boolean };
  colorScheme?: 'light' | 'dark' | 'no-preference';
  reducedMotion?: 'reduce' | 'no-preference';
  offline?: boolean;
  latencyMs?: number;
  downloadKbps?: number;
  uploadKbps?: number;
  geolocation?: { latitude: number; longitude: number; accuracy?: number } | null;
  timezoneId?: string;
  locale?: string;
  userAgent?: string;
  reset?: boolean;
};

export abstract class WorkBrowserPort {
  abstract isAvailable(): boolean;

  abstract driverStatus(projectId: string): Promise<unknown>;

  abstract listTabs(projectId: string, options?: { group?: string }): Promise<{ tabs: WorkBrowserTabSummary[] }>;

  abstract openTab(
    projectId: string,
    url: string,
    activateOrOptions?: boolean | WorkBrowserOpenTabOptions,
  ): Promise<{ accepted: boolean; tabId?: string; alias?: string; url?: string; title?: string; active?: boolean; existed?: boolean; headless?: boolean }>;

  abstract focusTab(projectId: string, tabId: string): Promise<{ accepted: boolean; tabId?: string }>;

  abstract closeTab(
    projectId: string,
    tabIdOrOptions: string | { tabId?: string; tabs?: string[]; group?: string },
  ): Promise<{ accepted?: boolean; closed?: boolean | string[]; tabId: string }>;

  abstract navigate(
    projectId: string,
    url: string,
    tabIdOrOptions?: string | { tabId?: string; waitUntil?: WorkBrowserWaitUntilOption; timeoutMs?: number },
  ): Promise<{ url: string; title?: string; tabId?: string }>;

  abstract reload(
    projectId: string,
    options?: { tabId?: string; ignoreCache?: boolean; waitUntil?: WorkBrowserWaitUntilOption },
  ): Promise<{ reloaded: boolean; url: string }>;

  abstract goBack(projectId: string, tabId?: string): Promise<{ navigated: boolean; url: string }>;

  abstract goForward(projectId: string, tabId?: string): Promise<{ navigated: boolean; url: string }>;

  abstract screenshot(
    projectId: string,
    options?: {
      tabId?: string;
      annotate?: boolean;
      fullPage?: boolean;
      selector?: string;
      ref?: string;
      format?: 'png' | 'jpeg' | 'webp';
      quality?: number;
      maxWidth?: number;
      savePath?: string;
    },
  ): Promise<{
    screenshotId?: string;
    mimeType: string;
    dataUrl: string;
    width?: number;
    height?: number;
    fullPage?: boolean;
    annotated?: boolean;
    savedPath?: string;
    generation?: string;
    refs?: string[];
    treeSummary?: string;
  }>;

  abstract screenshotDiff(
    projectId: string,
    options?: {
      tabId?: string;
      baselineId?: string;
      baselinePath?: string;
      currentId?: string;
      fullPage?: boolean;
      threshold?: number;
      savePath?: string;
    },
  ): Promise<unknown>;

  abstract printPdf(
    projectId: string,
    options?: {
      tabId?: string;
      landscape?: boolean;
      printBackground?: boolean;
      scale?: number;
      pageRanges?: string;
      preferCSSPageSize?: boolean;
      savePath?: string;
    },
  ): Promise<unknown>;

  abstract snapshot(
    projectId: string,
    options?: {
      tabId?: string;
      interactive?: boolean;
      selector?: string;
      within?: string;
      find?: string;
      mode?: 'aria' | 'dom' | 'text';
      maxNodes?: number;
      includeIframes?: boolean;
      previousTree?: string;
      diff?: boolean;
      delta?: boolean;
    },
  ): Promise<{ tree: string; url: string; title: string; refs?: string[]; generation?: string; mode?: string; diff?: string; tabId?: string }>;

  abstract getHtml(
    projectId: string,
    options?: {
      tabId?: string;
      selector?: string;
      ref?: string;
      format?: 'outer_html' | 'inner_html' | 'markdown' | 'text' | 'metadata';
      stripScriptsAndStyles?: boolean;
      maxChars?: number;
      offset?: number;
    },
  ): Promise<unknown>;

  abstract queryElements(
    projectId: string,
    options?: {
      tabId?: string;
      selector?: string;
      ref?: string;
      role?: string;
      text?: string;
      limit?: number;
      includeHtml?: boolean;
      styles?: string[];
    },
  ): Promise<unknown>;

  abstract click(
    projectId: string,
    refOrOptions:
      | string
      | {
          tabId?: string;
          ref?: string;
          selector?: string;
          target?: WorkBrowserTargetInput;
          button?: 'left' | 'right' | 'middle';
          clickCount?: number;
          modifiers?: Array<'shift' | 'control' | 'alt' | 'meta'>;
          position?: { x: number; y: number };
          force?: boolean;
          timeoutMs?: number;
        },
    tabId?: string,
  ): Promise<Record<string, unknown>>;

  abstract hover(
    projectId: string,
    options: { tabId?: string; ref?: string; selector?: string; target?: WorkBrowserTargetInput; timeoutMs?: number },
  ): Promise<Record<string, unknown>>;

  abstract type(
    projectId: string,
    refOrOptions:
      | string
      | {
          tabId?: string;
          ref?: string;
          selector?: string;
          target?: WorkBrowserTargetInput;
          text: string;
          submit?: boolean;
          clearFirst?: boolean;
          sequential?: boolean;
          delayMs?: number;
          timeoutMs?: number;
        },
    text?: string,
    options?: { tabId?: string; submit?: boolean; clearFirst?: boolean; sequential?: boolean; delayMs?: number; timeoutMs?: number },
  ): Promise<Record<string, unknown>>;

  abstract check(
    projectId: string,
    options: { tabId?: string; ref?: string; selector?: string; target?: WorkBrowserTargetInput; checked?: boolean; timeoutMs?: number },
  ): Promise<Record<string, unknown>>;

  abstract drag(
    projectId: string,
    options: { tabId?: string; source: WorkBrowserTargetInput; target: WorkBrowserTargetInput; steps?: number; timeoutMs?: number },
  ): Promise<Record<string, unknown>>;

  abstract mouse(
    projectId: string,
    options: {
      tabId?: string;
      action: 'move' | 'down' | 'up' | 'click' | 'dblclick' | 'wheel';
      x: number;
      y: number;
      button?: 'left' | 'right' | 'middle';
      deltaX?: number;
      deltaY?: number;
      modifiers?: Array<'shift' | 'control' | 'alt' | 'meta'>;
    },
  ): Promise<Record<string, unknown>>;

  abstract uploadFiles(
    projectId: string,
    options: { tabId?: string; ref?: string; selector?: string; target?: WorkBrowserTargetInput; files: string[]; timeoutMs?: number },
  ): Promise<Record<string, unknown>>;

  abstract handleDialog(
    projectId: string,
    options: { tabId?: string; action: 'status' | 'accept' | 'dismiss'; promptText?: string; next?: boolean },
  ): Promise<unknown>;

  abstract listDownloads(projectId: string, options?: { limit?: number }): Promise<unknown>;

  abstract pressKey(projectId: string, key: string, options?: { tabId?: string; modifiers?: string[] }): Promise<{ pressed: string; modifiers: string[] }>;

  abstract scroll(
    projectId: string,
    options?: {
      tabId?: string;
      direction?: 'up' | 'down' | 'left' | 'right' | 'top' | 'bottom';
      amount?: number;
      ref?: string;
      selector?: string;
      deltaX?: number;
      deltaY?: number;
      wheel?: boolean;
    },
  ): Promise<unknown>;

  abstract selectOption(
    projectId: string,
    refOrOptions:
      | string
      | {
          tabId?: string;
          ref?: string;
          selector?: string;
          target?: WorkBrowserTargetInput;
          value?: string;
          label?: string;
          index?: number;
          values?: string[];
          timeoutMs?: number;
        },
    options?: { tabId?: string; value?: string; label?: string; index?: number; values?: string[]; timeoutMs?: number },
  ): Promise<Record<string, unknown>>;

  abstract waitFor(
    projectId: string,
    options?: {
      tabId?: string;
      selector?: string;
      text?: string;
      urlIncludes?: string;
      hidden?: boolean;
      loadState?: WorkBrowserWaitUntilOption;
      fn?: string;
      timeoutMs?: number;
    },
  ): Promise<{ matched: boolean; url: string; loadState?: string }>;

  abstract emulate(projectId: string, options: WorkBrowserEmulateInput): Promise<unknown>;

  abstract networkCapture(
    projectId: string,
    options: {
      tabId?: string;
      action: 'start' | 'status' | 'stop' | 'get_body';
      urlPattern?: string;
      method?: string;
      status?: number;
      includeAuthHeaders?: boolean;
      clear?: boolean;
      limit?: number;
      requestId?: string;
      maxBytes?: number;
    },
  ): Promise<unknown>;

  abstract getTabState(projectId: string, tabId?: string): Promise<{ tabId: string; state: Record<string, unknown> }>;

  abstract setTabState(projectId: string, state: Record<string, unknown>, tabId?: string): Promise<{ tabId: string; state: Record<string, unknown> }>;

  abstract pageEvents(projectId: string, tabId?: string): Promise<Record<string, unknown>>;

  abstract handoff(
    projectId: string,
    options: { tabId?: string; message: string; timeoutMs?: number; abortSignal?: AbortSignal },
  ): Promise<Record<string, unknown>>;

  abstract demonstrate(
    projectId: string,
    options: { tabId?: string; message: string; timeoutMs?: number; abortSignal?: AbortSignal },
  ): Promise<Record<string, unknown>>;

  abstract listPageTools(projectId: string, tabId?: string): Promise<unknown>;

  abstract callPageTool(projectId: string, name: string, args: Record<string, unknown>, options?: { tabId?: string; confirm?: boolean }): Promise<unknown>;

  abstract getProfileInfo(projectId: string): Promise<unknown>;

  abstract getCookies(
    projectId: string,
    options?: { url?: string; domain?: string; name?: string; includeHttpOnly?: boolean; includeValues?: boolean },
  ): Promise<unknown>;

  abstract setCookie(projectId: string, cookie: WorkBrowserCookieInput): Promise<{ set: boolean; url: string; name: string }>;

  abstract deleteCookies(projectId: string, options?: { url?: string; domain?: string; name?: string }): Promise<{ removed: number }>;

  abstract getStorage(
    projectId: string,
    options?: { tabId?: string; area?: 'local' | 'session' | 'both'; keys?: string[]; pattern?: string },
  ): Promise<unknown>;

  abstract setStorage(
    projectId: string,
    options?: { tabId?: string; area?: 'local' | 'session'; action?: 'set' | 'remove' | 'clear'; entries?: Record<string, string>; removeKeys?: string[] },
  ): Promise<unknown>;

  abstract extractAuthTokens(
    projectId: string,
    options?: {
      tabId?: string;
      url?: string;
      domain?: string;
      includeValues?: boolean;
      sources?: Array<'cookie' | 'localStorage' | 'sessionStorage' | 'network_header'>;
    },
  ): Promise<unknown>;

  abstract sessionFetch(
    projectId: string,
    url: string,
    options?: { method?: string; headers?: Record<string, string>; body?: string; timeoutMs?: number },
  ): Promise<unknown>;

  abstract networkRequests(
    projectId: string,
    options?: { urlPattern?: string; method?: string; status?: number; includeAuthHeaders?: boolean; limit?: number },
  ): Promise<unknown>;

  abstract consoleLogs(projectId: string, options?: { tabId?: string; level?: 'verbose' | 'info' | 'warning' | 'error'; limit?: number }): Promise<unknown>;

  abstract evaluate(projectId: string, expression: string, options?: { tabId?: string; timeoutMs?: number }): Promise<unknown>;

  abstract deleteProfile(projectId: string): Promise<{ deleted: boolean; projectId: string }>;
}
