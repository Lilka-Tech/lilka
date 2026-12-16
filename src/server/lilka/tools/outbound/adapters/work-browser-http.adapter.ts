import { readFileSync } from 'node:fs';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { workBrowserStreamJournal } from '@/server/lilka/tools/application/services/work-browser-stream-journal.context';
import {
  type WorkBrowserCookieInput,
  type WorkBrowserEmulateInput,
  type WorkBrowserOpenTabOptions,
  WorkBrowserPort,
  type WorkBrowserTabSummary,
  type WorkBrowserTargetInput,
  type WorkBrowserWaitUntilOption,
} from '@/server/lilka/tools/domain/contracts/work-browser.port';
import { type WorkBrowserBridgeConfig, workBrowserBridgeConfigPath } from '@/server/lilka/tools/domain/contracts/work-browser-bridge-config';

type BridgeResponse = { ok: true; data: unknown } | { ok: false; error: string; code?: string };

const BRIDGE_UNAVAILABLE_CODE = 'bridge_unavailable';

function workBrowserBridgeError(message: string, code: string): Error {
  return Object.assign(new Error(message), { code });
}

@Injectable()
export class WorkBrowserHttpAdapter extends WorkBrowserPort {
  constructor(private readonly config: ConfigService) {
    super();
  }

  isAvailable(): boolean {
    return this.resolveConfig() !== null;
  }

  private resolveConfig(): WorkBrowserBridgeConfig | null {
    const host = this.config.get<string>('LILKA_WORK_BROWSER_HOST') ?? '127.0.0.1';
    const port = Number(this.config.get<number>('LILKA_WORK_BROWSER_PORT') ?? 0);
    const token = this.config.get<string>('LILKA_WORK_BROWSER_TOKEN') ?? '';
    if (port && token) return { host, port, token };

    try {
      const raw = readFileSync(workBrowserBridgeConfigPath(), 'utf8');
      const parsed = JSON.parse(raw) as Partial<WorkBrowserBridgeConfig>;
      if (parsed.port && parsed.token) {
        return { host: parsed.host ?? '127.0.0.1', port: parsed.port, token: parsed.token };
      }
    } catch {
      // Bridge unavailable outside desktop Electron.
    }
    return null;
  }

  private async post<T>(body: Record<string, unknown>, options?: { abortSignal?: AbortSignal; timeoutMs?: number }): Promise<T> {
    const cfg = this.resolveConfig();
    if (!cfg) {
      throw workBrowserBridgeError('Work Browser bridge is unavailable (requires Lilka desktop with an open project browser)', BRIDGE_UNAVAILABLE_CODE);
    }

    const timeoutSignal = AbortSignal.timeout(options?.timeoutMs ?? 60_000);
    const signal = options?.abortSignal ? AbortSignal.any([options.abortSignal, timeoutSignal]) : timeoutSignal;

    let response: Response;
    try {
      response = await fetch(`http://${cfg.host}:${cfg.port}/work-browser`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-lilka-work-browser-token': cfg.token,
        },
        body: JSON.stringify(body),
        signal,
      });
    } catch (error) {
      if (options?.abortSignal?.aborted) {
        throw workBrowserBridgeError('Work Browser command was cancelled', 'execution_failed');
      }
      if (error instanceof Error && error.name === 'TimeoutError') {
        throw workBrowserBridgeError('Work Browser bridge request timed out', 'execution_failed');
      }
      throw workBrowserBridgeError('Work Browser bridge is unreachable', BRIDGE_UNAVAILABLE_CODE);
    }

    if (!response.ok) {
      throw workBrowserBridgeError(`Work Browser bridge HTTP ${response.status}`, BRIDGE_UNAVAILABLE_CODE);
    }

    const parsed = (await response.json()) as BridgeResponse;
    const command = typeof body.command === 'string' ? body.command : 'unknown';
    const projectId = typeof body.projectId === 'string' ? body.projectId : '';
    const tabId = typeof body.tabId === 'string' ? body.tabId : undefined;
    if (projectId && command !== 'poll_collab' && command !== 'page_events') {
      await workBrowserStreamJournal.emitBridgeCommand({
        projectId,
        command,
        tabId,
        ok: parsed.ok,
        code: parsed.ok ? undefined : parsed.code,
      });
    }
    if (!parsed.ok) {
      throw workBrowserBridgeError(parsed.error || 'Work Browser command failed', parsed.code ?? 'execution_failed');
    }
    return parsed.data as T;
  }

  driverStatus(projectId: string) {
    return this.post({ command: 'driver_status', projectId });
  }

  listTabs(projectId: string, options?: { group?: string }) {
    return this.post<{ tabs: WorkBrowserTabSummary[] }>({ command: 'list_tabs', projectId, ...(options?.group ? { group: options.group } : {}) });
  }

  openTab(projectId: string, url: string, activateOrOptions?: boolean | WorkBrowserOpenTabOptions) {
    if (typeof activateOrOptions === 'object' && activateOrOptions !== null) {
      return this.post<{
        accepted: boolean;
        tabId?: string;
        alias?: string;
        url?: string;
        title?: string;
        active?: boolean;
        existed?: boolean;
        headless?: boolean;
      }>({
        command: 'open_tab',
        projectId,
        url,
        ...activateOrOptions,
      });
    }
    return this.post<{ accepted: boolean; tabId?: string }>({ command: 'open_tab', projectId, url, activate: activateOrOptions });
  }

  focusTab(projectId: string, tabId: string) {
    return this.post<{ accepted: boolean; tabId?: string }>({ command: 'focus_tab', projectId, tabId });
  }

  closeTab(projectId: string, tabIdOrOptions: string | { tabId?: string; tabs?: string[]; group?: string }) {
    if (typeof tabIdOrOptions === 'string') {
      return this.post<{ accepted?: boolean; closed?: boolean | string[]; tabId: string }>({ command: 'close_tab', projectId, tabId: tabIdOrOptions });
    }
    return this.post<{ accepted?: boolean; closed?: boolean | string[]; tabId: string }>({ command: 'close_tab', projectId, ...tabIdOrOptions });
  }

  navigate(projectId: string, url: string, tabIdOrOptions?: string | { tabId?: string; waitUntil?: WorkBrowserWaitUntilOption; timeoutMs?: number }) {
    if (typeof tabIdOrOptions === 'object' && tabIdOrOptions !== null) {
      return this.post<{ url: string; title?: string; tabId?: string }>({
        command: 'navigate',
        projectId,
        url,
        tabId: tabIdOrOptions.tabId,
        waitUntil: tabIdOrOptions.waitUntil,
        timeoutMs: tabIdOrOptions.timeoutMs,
      });
    }
    return this.post<{ url: string; title?: string; tabId?: string }>({ command: 'navigate', projectId, tabId: tabIdOrOptions, url });
  }

  reload(projectId: string, options?: { tabId?: string; ignoreCache?: boolean; waitUntil?: WorkBrowserWaitUntilOption }) {
    return this.post<{ reloaded: boolean; url: string }>({
      command: 'reload',
      projectId,
      tabId: options?.tabId,
      ignoreCache: options?.ignoreCache,
      waitUntil: options?.waitUntil,
    });
  }

  goBack(projectId: string, tabId?: string) {
    return this.post<{ navigated: boolean; url: string }>({ command: 'go_back', projectId, tabId });
  }

  goForward(projectId: string, tabId?: string) {
    return this.post<{ navigated: boolean; url: string }>({ command: 'go_forward', projectId, tabId });
  }

  screenshot(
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
  ) {
    return this.post<{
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
    }>({
      command: 'screenshot',
      projectId,
      ...options,
    });
  }

  screenshotDiff(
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
  ) {
    return this.post({ command: 'screenshot_diff', projectId, ...options });
  }

  printPdf(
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
  ) {
    return this.post({ command: 'print_pdf', projectId, ...options });
  }

  snapshot(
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
  ) {
    return this.post<{ tree: string; url: string; title: string; refs: string[]; generation?: string; mode?: string; diff?: string; tabId?: string }>({
      command: 'snapshot',
      projectId,
      ...options,
    });
  }

  getHtml(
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
  ) {
    return this.post({ command: 'get_html', projectId, ...options });
  }

  queryElements(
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
  ) {
    return this.post({ command: 'query_elements', projectId, ...options });
  }

  click(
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
  ) {
    if (typeof refOrOptions === 'string') {
      return this.post<Record<string, unknown>>({ command: 'click', projectId, tabId, ref: refOrOptions });
    }
    return this.post<Record<string, unknown>>({ command: 'click', projectId, ...refOrOptions });
  }

  hover(projectId: string, options: { tabId?: string; ref?: string; selector?: string; target?: WorkBrowserTargetInput; timeoutMs?: number }) {
    return this.post<Record<string, unknown>>({ command: 'hover', projectId, ...options });
  }

  type(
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
  ) {
    if (typeof refOrOptions === 'string') {
      return this.post<Record<string, unknown>>({
        command: 'type',
        projectId,
        tabId: options?.tabId,
        ref: refOrOptions,
        text: text ?? '',
        submit: options?.submit,
        clearFirst: options?.clearFirst,
        sequential: options?.sequential,
        delayMs: options?.delayMs,
        timeoutMs: options?.timeoutMs,
      });
    }
    return this.post<Record<string, unknown>>({ command: 'type', projectId, ...refOrOptions });
  }

  check(
    projectId: string,
    options: { tabId?: string; ref?: string; selector?: string; target?: WorkBrowserTargetInput; checked?: boolean; timeoutMs?: number },
  ) {
    return this.post<Record<string, unknown>>({ command: 'check', projectId, ...options });
  }

  drag(projectId: string, options: { tabId?: string; source: WorkBrowserTargetInput; target: WorkBrowserTargetInput; steps?: number; timeoutMs?: number }) {
    return this.post<Record<string, unknown>>({ command: 'drag', projectId, ...options });
  }

  mouse(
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
  ) {
    return this.post<Record<string, unknown>>({ command: 'mouse', projectId, ...options });
  }

  uploadFiles(
    projectId: string,
    options: { tabId?: string; ref?: string; selector?: string; target?: WorkBrowserTargetInput; files: string[]; timeoutMs?: number },
  ) {
    return this.post<Record<string, unknown>>({ command: 'upload_files', projectId, ...options });
  }

  handleDialog(projectId: string, options: { tabId?: string; action: 'status' | 'accept' | 'dismiss'; promptText?: string; next?: boolean }) {
    return this.post({ command: 'dialog', projectId, ...options });
  }

  listDownloads(projectId: string, options?: { limit?: number }) {
    return this.post({ command: 'downloads', projectId, limit: options?.limit });
  }

  pressKey(projectId: string, key: string, options?: { tabId?: string; modifiers?: string[] }) {
    return this.post<{ pressed: string; modifiers: string[] }>({
      command: 'press_key',
      projectId,
      tabId: options?.tabId,
      key,
      modifiers: options?.modifiers,
    });
  }

  scroll(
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
  ) {
    return this.post({ command: 'scroll', projectId, ...options });
  }

  selectOption(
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
  ) {
    if (typeof refOrOptions === 'string') {
      return this.post<Record<string, unknown>>({
        command: 'select_option',
        projectId,
        tabId: options?.tabId,
        ref: refOrOptions,
        value: options?.value,
        label: options?.label,
        index: options?.index,
        values: options?.values,
        timeoutMs: options?.timeoutMs,
      });
    }
    return this.post<Record<string, unknown>>({ command: 'select_option', projectId, ...refOrOptions });
  }

  waitFor(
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
  ) {
    return this.post<{ matched: boolean; url: string; loadState?: string }>({
      command: 'wait_for',
      projectId,
      ...options,
    });
  }

  emulate(projectId: string, options: WorkBrowserEmulateInput) {
    return this.post({ command: 'emulate', projectId, ...options });
  }

  networkCapture(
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
  ) {
    return this.post({ command: 'network_capture', projectId, ...options });
  }

  getTabState(projectId: string, tabId?: string) {
    return this.post<{ tabId: string; state: Record<string, unknown> }>({ command: 'get_tab_state', projectId, tabId });
  }

  setTabState(projectId: string, state: Record<string, unknown>, tabId?: string) {
    return this.post<{ tabId: string; state: Record<string, unknown> }>({ command: 'set_tab_state', projectId, tabId, state });
  }

  pageEvents(projectId: string, tabId?: string) {
    return this.post<Record<string, unknown>>({ command: 'page_events', projectId, tabId });
  }

  async handoff(projectId: string, options: { tabId?: string; message: string; timeoutMs?: number; abortSignal?: AbortSignal }) {
    return this.runCollab(projectId, 'handoff', options);
  }

  async demonstrate(projectId: string, options: { tabId?: string; message: string; timeoutMs?: number; abortSignal?: AbortSignal }) {
    return this.runCollab(projectId, 'demonstrate', options);
  }

  private async runCollab(
    projectId: string,
    mode: 'handoff' | 'demonstrate',
    options: { tabId?: string; message: string; timeoutMs?: number; abortSignal?: AbortSignal },
  ): Promise<Record<string, unknown>> {
    const started = await this.post<{ collabId: string; tabId: string; status: string }>({
      command: 'start_collab',
      projectId,
      tabId: options.tabId,
      mode,
      message: options.message,
      timeoutMs: options.timeoutMs,
    });

    const collabId = started.collabId;
    const deadline = Date.now() + Math.max(5_000, Math.min(options.timeoutMs ?? 5 * 60 * 1000, 15 * 60 * 1000)) + 5_000;

    try {
      while (Date.now() < deadline) {
        if (options.abortSignal?.aborted) {
          await this.post({ command: 'cancel_collab', projectId, collabId }).catch(() => undefined);
          throw workBrowserBridgeError(`${mode} cancelled by user abort`, 'handoff_cancelled');
        }
        const poll = await this.post<Record<string, unknown>>(
          { command: 'poll_collab', projectId, collabId, waitMs: 12_000 },
          { abortSignal: options.abortSignal, timeoutMs: 25_000 },
        );
        if (poll.status !== 'waiting') {
          if (poll.status === 'cancelled') {
            throw workBrowserBridgeError(`${mode} was cancelled by the user`, 'handoff_cancelled');
          }
          if (poll.status === 'timeout') {
            throw workBrowserBridgeError(`${mode} timed out waiting for user`, 'handoff_timeout');
          }
          return poll;
        }
      }
      await this.post({ command: 'cancel_collab', projectId, collabId }).catch(() => undefined);
      throw workBrowserBridgeError(`${mode} timed out waiting for user`, 'handoff_timeout');
    } catch (error) {
      if (options.abortSignal?.aborted) {
        await this.post({ command: 'cancel_collab', projectId, collabId }).catch(() => undefined);
      }
      throw error;
    }
  }

  listPageTools(projectId: string, tabId?: string) {
    return this.post({ command: 'list_page_tools', projectId, tabId });
  }

  callPageTool(projectId: string, name: string, args: Record<string, unknown>, options?: { tabId?: string; confirm?: boolean }) {
    return this.post({
      command: 'call_page_tool',
      projectId,
      tabId: options?.tabId,
      name,
      arguments: args,
      confirm: options?.confirm,
    });
  }

  getProfileInfo(projectId: string) {
    return this.post({ command: 'get_profile_info', projectId });
  }

  getCookies(projectId: string, options?: { url?: string; domain?: string; name?: string; includeHttpOnly?: boolean; includeValues?: boolean }) {
    return this.post({
      command: 'get_cookies',
      projectId,
      url: options?.url,
      domain: options?.domain,
      name: options?.name,
      includeHttpOnly: options?.includeHttpOnly,
      includeValues: options?.includeValues,
    });
  }

  setCookie(projectId: string, cookie: WorkBrowserCookieInput) {
    return this.post<{ set: boolean; url: string; name: string }>({
      command: 'set_cookie',
      projectId,
      ...cookie,
    });
  }

  deleteCookies(projectId: string, options?: { url?: string; domain?: string; name?: string }) {
    return this.post<{ removed: number }>({
      command: 'delete_cookies',
      projectId,
      url: options?.url,
      domain: options?.domain,
      name: options?.name,
    });
  }

  getStorage(projectId: string, options?: { tabId?: string; area?: 'local' | 'session' | 'both'; keys?: string[]; pattern?: string }) {
    return this.post({
      command: 'get_storage',
      projectId,
      tabId: options?.tabId,
      area: options?.area,
      keys: options?.keys,
      pattern: options?.pattern,
    });
  }

  setStorage(
    projectId: string,
    options?: { tabId?: string; area?: 'local' | 'session'; action?: 'set' | 'remove' | 'clear'; entries?: Record<string, string>; removeKeys?: string[] },
  ) {
    return this.post({
      command: 'set_storage',
      projectId,
      tabId: options?.tabId,
      area: options?.area,
      action: options?.action,
      entries: options?.entries,
      removeKeys: options?.removeKeys,
    });
  }

  extractAuthTokens(
    projectId: string,
    options?: {
      tabId?: string;
      url?: string;
      domain?: string;
      includeValues?: boolean;
      sources?: Array<'cookie' | 'localStorage' | 'sessionStorage' | 'network_header'>;
    },
  ) {
    return this.post({
      command: 'extract_auth_tokens',
      projectId,
      tabId: options?.tabId,
      url: options?.url,
      domain: options?.domain,
      includeValues: options?.includeValues,
      sources: options?.sources,
    });
  }

  sessionFetch(projectId: string, url: string, options?: { method?: string; headers?: Record<string, string>; body?: string; timeoutMs?: number }) {
    return this.post({
      command: 'session_fetch',
      projectId,
      url,
      method: options?.method,
      headers: options?.headers,
      body: options?.body,
      timeoutMs: options?.timeoutMs,
    });
  }

  networkRequests(projectId: string, options?: { urlPattern?: string; method?: string; status?: number; includeAuthHeaders?: boolean; limit?: number }) {
    return this.post({
      command: 'network_requests',
      projectId,
      urlPattern: options?.urlPattern,
      method: options?.method,
      status: options?.status,
      includeAuthHeaders: options?.includeAuthHeaders,
      limit: options?.limit,
    });
  }

  consoleLogs(projectId: string, options?: { tabId?: string; level?: 'verbose' | 'info' | 'warning' | 'error'; limit?: number }) {
    return this.post({
      command: 'console_logs',
      projectId,
      tabId: options?.tabId,
      level: options?.level,
      limit: options?.limit,
    });
  }

  evaluate(projectId: string, expression: string, options?: { tabId?: string; timeoutMs?: number }) {
    return this.post({
      command: 'evaluate',
      projectId,
      tabId: options?.tabId,
      expression,
      timeoutMs: options?.timeoutMs,
    });
  }

  deleteProfile(projectId: string) {
    return this.post<{ deleted: boolean; projectId: string }>({ command: 'delete_profile', projectId });
  }
}
