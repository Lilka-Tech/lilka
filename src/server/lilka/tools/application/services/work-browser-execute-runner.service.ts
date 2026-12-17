import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Injectable } from '@nestjs/common';
import { extractImageMedia } from '@/server/shared/helpers/multimodal-tool-output.helper';
import { WorkBrowserPort } from '../../domain/contracts/work-browser.port';

export type WorkBrowserExecuteFileBridge = {
  validateRead: (filePath: string) => Promise<string>;
  validateWrite: (filePath: string) => Promise<string>;
};

export type WorkBrowserExecuteInput = {
  projectId: string;
  code: string;
  tabId?: string;
  timeoutMs?: number;
  abortSignal?: AbortSignal;
  files?: WorkBrowserExecuteFileBridge;
};

const DEFAULT_TIMEOUT_MS = 90_000;
const MAX_TIMEOUT_MS = 300_000;
const MAX_CODE_BYTES = 512 * 1024;
const MAX_PROTOCOL_BYTES = 12 * 1024 * 1024;
const MAX_FINAL_TEXT_BYTES = 64 * 1024;
const MAX_LOG_ENTRIES = 80;
const RUNNER_FILE = 'browser-script.ts';

type ChildMsg =
  | { type: 'log'; level: 'log' | 'warn' | 'error'; text: string }
  | { type: 'rpc'; id: number; op: string; args: Record<string, unknown> }
  | { type: 'done'; value: unknown; state: Record<string, unknown>; activeTabId?: string }
  | { type: 'error'; message?: string; stack?: string };

/**
 * Sandboxed Bun subprocess runner for `work_browser_execute`.
 * Provides a Playwright-like `page` + `locator` + `snapshot()` + `ref()` + `state`
 * + `handoff()` + `demonstrate()` + Lilka session APIs (`cookies`, `storage`,
 * `auth`, `session`, `profile`) in a single agent call while pausing the script
 * timeout clock during human-in-the-loop waits.
 */
@Injectable()
export class WorkBrowserExecuteRunnerService {
  constructor(private readonly workBrowser: WorkBrowserPort) {}

  async run(input: WorkBrowserExecuteInput): Promise<Record<string, unknown>> {
    const code = input.code ?? '';
    if (!code.trim()) throw new Error('work_browser_execute requires non-empty code.');
    if (Buffer.byteLength(code, 'utf8') > MAX_CODE_BYTES) throw new Error(`Script exceeds ${MAX_CODE_BYTES} bytes.`);

    const projectId = input.projectId;
    let activeTabId = input.tabId?.trim() || undefined;
    let initialState: Record<string, unknown> = {};

    try {
      const stateRes = await this.workBrowser.getTabState(projectId, activeTabId);
      if (stateRes?.tabId && !activeTabId && stateRes.tabId !== 'default') activeTabId = stateRes.tabId;
      if (stateRes?.state && typeof stateRes.state === 'object') initialState = stateRes.state;
    } catch {
      /* tab may not exist yet until first goto() */
    }

    const root = await mkdtemp(join(tmpdir(), 'lilka-wb-exec-'));
    const runnerPath = join(root, RUNNER_FILE);
    await writeFile(runnerPath, buildRunnerSource(code, initialState, activeTabId), 'utf8');

    const child = Bun.spawn(['bun', 'run', runnerPath], {
      cwd: root,
      env: Object.fromEntries(['PATH', 'HOME', 'LANG', 'TMPDIR', 'TZ'].flatMap((key) => (process.env[key] ? [[key, process.env[key] as string]] : []))),
      stdin: 'pipe',
      stdout: 'pipe',
      stderr: 'pipe',
    });

    const controller = new AbortController();
    const totalBudgetMs = Math.min(Math.max(input.timeoutMs ?? DEFAULT_TIMEOUT_MS, 1_000), MAX_TIMEOUT_MS);
    let remainingMs = totalBudgetMs;
    let timerStartedAt = Date.now();
    let timer: ReturnType<typeof setTimeout> | null = null;
    let failure: Error | null = null;

    const killChild = (err: Error) => {
      failure ??= err;
      controller.abort();
      if (timer) clearTimeout(timer);
      try {
        child.kill('SIGKILL');
      } catch {
        /* already dead */
      }
    };

    const startClock = () => {
      if (timer) clearTimeout(timer);
      timerStartedAt = Date.now();
      timer = setTimeout(() => killChild(new Error(`work_browser_execute timed out after ${totalBudgetMs}ms`)), Math.max(500, remainingMs));
    };

    const pauseClock = () => {
      if (!timer) return;
      clearTimeout(timer);
      timer = null;
      remainingMs = Math.max(1_000, remainingMs - (Date.now() - timerStartedAt));
    };

    startClock();
    const onAbort = () => killChild(new Error('work_browser_execute was cancelled.'));
    input.abortSignal?.addEventListener('abort', onAbort, { once: true });
    if (input.abortSignal?.aborted) onAbort();

    const logs: Array<{ level: string; text: string }> = [];
    let stderr = '';
    const stderrDone = collectStream(child.stderr).then((txt) => {
      stderr = txt;
    });

    const sendReply = async (msg: unknown) => {
      try {
        child.stdin.write(`${JSON.stringify(msg)}\n`);
        await child.stdin.flush();
      } catch {
        /* child exited */
      }
    };

    const outcome: {
      donePayload: { value: unknown; state: Record<string, unknown>; activeTabId?: string } | null;
      scriptError: Error | null;
    } = { donePayload: null, scriptError: null };

    try {
      const reader = child.stdout.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      const handleLine = async (line: string) => {
        const msg = JSON.parse(line) as ChildMsg;
        if (msg.type === 'log') {
          if (logs.length < MAX_LOG_ENTRIES) logs.push({ level: msg.level, text: msg.text.slice(0, 4000) });
          return;
        }
        if (msg.type === 'done') {
          outcome.donePayload = { value: msg.value, state: msg.state ?? {}, activeTabId: msg.activeTabId };
          return;
        }
        if (msg.type === 'error') {
          outcome.scriptError = new Error(msg.message || 'Browser script failed');
          if (msg.stack) outcome.scriptError.stack = msg.stack;
          return;
        }
        if (msg.type === 'rpc') {
          const isHumanWait = msg.op === 'handoff' || msg.op === 'demonstrate';
          if (isHumanWait) pauseClock();
          try {
            const value = await this.dispatchRpc(projectId, msg.op, msg.args ?? {}, {
              activeTabId,
              setActiveTabId: (id) => {
                activeTabId = id;
              },
              abortSignal: controller.signal,
              files: input.files,
            });
            await sendReply({ type: 'reply', id: msg.id, ok: true, value });
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            const code = error && typeof error === 'object' && 'code' in error ? String((error as { code: unknown }).code) : undefined;
            await sendReply({ type: 'reply', id: msg.id, ok: false, error: message, code });
          } finally {
            if (isHumanWait && !failure) startClock();
          }
        }
      };

      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        if (buffer.length > MAX_PROTOCOL_BYTES) {
          killChild(new Error('Browser script emitted an oversized IPC message.'));
          break;
        }
        let nl = buffer.indexOf('\n');
        while (nl >= 0) {
          const line = buffer.slice(0, nl).trim();
          buffer = buffer.slice(nl + 1);
          if (line) await handleLine(line);
          nl = buffer.indexOf('\n');
        }
        if (outcome.donePayload || outcome.scriptError) break;
      }
      if (buffer.trim() && !outcome.donePayload && !outcome.scriptError) {
        await handleLine(buffer.trim());
      }
      reader.releaseLock();

      if (failure) throw failure;
      if (outcome.scriptError) throw outcome.scriptError;
      if (!outcome.donePayload) {
        const exitCode = await child.exited;
        await stderrDone;
        throw new Error(`Browser script exited unexpectedly (${exitCode}).${stderr.trim() ? ` ${stderr.trim().slice(0, 2000)}` : ''}`);
      }

      const { donePayload } = outcome;
      const finalTabId = donePayload.activeTabId || activeTabId;
      if (donePayload.state && typeof donePayload.state === 'object' && Object.keys(donePayload.state).length > 0) {
        await this.workBrowser.setTabState(projectId, donePayload.state, finalTabId).catch(() => undefined);
      }

      const pageEvents = await this.workBrowser.pageEvents(projectId, finalTabId).catch(() => undefined);
      const { images, sanitizedPayload } = extractImageMedia(donePayload.value);
      const resultValue = truncateJson(sanitizedPayload, MAX_FINAL_TEXT_BYTES);

      return {
        ...(finalTabId ? { tabId: finalTabId } : {}),
        result: resultValue,
        ...(logs.length > 0 ? { logs } : {}),
        ...(pageEvents ? { pageEvents } : {}),
        ...(donePayload.state && Object.keys(donePayload.state).length > 0 ? { stateKeys: Object.keys(donePayload.state) } : {}),
        ...(images.length > 0 ? { __lilkaMedia: images } : {}),
      };
    } finally {
      if (timer) clearTimeout(timer);
      input.abortSignal?.removeEventListener('abort', onAbort);
      controller.abort();
      try {
        child.stdin.end();
      } catch {
        /* ignore */
      }
      if (child.exitCode === null) child.kill('SIGKILL');
      await child.exited.catch(() => undefined);
      await rm(root, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  private async dispatchRpc(
    projectId: string,
    op: string,
    args: Record<string, unknown>,
    ctx: {
      activeTabId?: string;
      setActiveTabId: (id: string) => void;
      abortSignal: AbortSignal;
      files?: WorkBrowserExecuteFileBridge;
    },
  ): Promise<unknown> {
    const tabId = typeof args.tabId === 'string' && args.tabId.trim() ? args.tabId.trim() : ctx.activeTabId;
    const wb = this.workBrowser;

    switch (op) {
      case 'list_tabs':
        return wb.listTabs(projectId, { group: typeof args.group === 'string' ? args.group : undefined });
      case 'open_tab': {
        const res = await wb.openTab(projectId, String(args.url ?? 'about:blank'), {
          activate: args.activate as boolean | undefined,
          id: typeof args.id === 'string' ? args.id : undefined,
          group: typeof args.group === 'string' ? args.group : undefined,
          readOnly: typeof args.readOnly === 'boolean' ? args.readOnly : undefined,
          allowedOrigins: Array.isArray(args.allowedOrigins) ? (args.allowedOrigins as string[]) : undefined,
          keepOpen: typeof args.keepOpen === 'boolean' ? args.keepOpen : undefined,
          background: typeof args.background === 'boolean' ? args.background : undefined,
          waitUntil: args.waitUntil as never,
          timeoutMs: typeof args.timeoutMs === 'number' ? args.timeoutMs : undefined,
        });
        if (res.tabId && !ctx.activeTabId) ctx.setActiveTabId(res.tabId);
        return res;
      }
      case 'focus_tab':
        return wb.focusTab(projectId, String(args.tabId ?? tabId ?? ''));
      case 'close_tab':
        return wb.closeTab(projectId, {
          tabId: typeof args.tabId === 'string' ? args.tabId : tabId,
          tabs: Array.isArray(args.tabs) ? (args.tabs as string[]) : undefined,
          group: typeof args.group === 'string' ? args.group : undefined,
        });
      case 'navigate': {
        const res = await wb.navigate(projectId, String(args.url ?? ''), {
          tabId,
          waitUntil: args.waitUntil as never,
          timeoutMs: typeof args.timeoutMs === 'number' ? args.timeoutMs : undefined,
        });
        if (res.tabId && !ctx.activeTabId) ctx.setActiveTabId(res.tabId);
        return res;
      }
      case 'reload':
        return wb.reload(projectId, { tabId, ignoreCache: Boolean(args.ignoreCache), waitUntil: args.waitUntil as never });
      case 'go_back':
        return wb.goBack(projectId, tabId);
      case 'go_forward':
        return wb.goForward(projectId, tabId);
      case 'snapshot':
        return wb.snapshot(projectId, { ...(args as Record<string, unknown>), tabId });
      case 'get_html':
        return wb.getHtml(projectId, { ...(args as Record<string, unknown>), tabId });
      case 'query_elements':
        return wb.queryElements(projectId, { ...(args as Record<string, unknown>), tabId });
      case 'screenshot': {
        const savePath = typeof args.savePath === 'string' && args.savePath.trim() ? await this.validateWritePath(ctx.files, args.savePath) : undefined;
        return wb.screenshot(projectId, { ...(args as Record<string, unknown>), tabId, ...(savePath ? { savePath } : {}) });
      }
      case 'screenshot_diff': {
        const baselinePath =
          typeof args.baselinePath === 'string' && args.baselinePath.trim() ? await this.validateReadPath(ctx.files, args.baselinePath) : undefined;
        const savePath = typeof args.savePath === 'string' && args.savePath.trim() ? await this.validateWritePath(ctx.files, args.savePath) : undefined;
        return wb.screenshotDiff(projectId, {
          ...(args as Record<string, unknown>),
          tabId,
          ...(baselinePath ? { baselinePath } : {}),
          ...(savePath ? { savePath } : {}),
        });
      }
      case 'print_pdf': {
        const savePath = typeof args.savePath === 'string' && args.savePath.trim() ? await this.validateWritePath(ctx.files, args.savePath) : undefined;
        return wb.printPdf(projectId, { ...(args as Record<string, unknown>), tabId, ...(savePath ? { savePath } : {}) });
      }
      case 'click':
        return wb.click(projectId, { ...(args as Record<string, unknown>), tabId });
      case 'hover':
        return wb.hover(projectId, { ...(args as Record<string, unknown>), tabId });
      case 'type':
        return wb.type(projectId, { ...(args as Record<string, unknown>), text: String(args.text ?? ''), tabId });
      case 'check':
        return wb.check(projectId, { ...(args as Record<string, unknown>), tabId });
      case 'drag':
        return wb.drag(projectId, { ...(args as Record<string, unknown>), tabId } as never);
      case 'mouse':
        return wb.mouse(projectId, { ...(args as Record<string, unknown>), tabId } as never);
      case 'press_key':
        return wb.pressKey(projectId, String(args.key ?? ''), { tabId, modifiers: Array.isArray(args.modifiers) ? (args.modifiers as string[]) : undefined });
      case 'scroll':
        return wb.scroll(projectId, { ...(args as Record<string, unknown>), tabId });
      case 'select_option':
        return wb.selectOption(projectId, { ...(args as Record<string, unknown>), tabId });
      case 'upload_files': {
        const rawFiles = Array.isArray(args.files) ? (args.files as string[]) : [];
        const validated: string[] = [];
        for (const filePath of rawFiles) {
          validated.push(await this.validateReadPath(ctx.files, String(filePath)));
        }
        return wb.uploadFiles(projectId, { ...(args as Record<string, unknown>), files: validated, tabId });
      }
      case 'wait_for':
        return wb.waitFor(projectId, { ...(args as Record<string, unknown>), tabId });
      case 'dialog':
        return wb.handleDialog(projectId, { ...(args as Record<string, unknown>), tabId } as never);
      case 'downloads':
        return wb.listDownloads(projectId, { limit: typeof args.limit === 'number' ? args.limit : undefined });
      case 'emulate':
        return wb.emulate(projectId, { ...(args as Record<string, unknown>), tabId });
      case 'network_capture':
        return wb.networkCapture(projectId, { ...(args as Record<string, unknown>), tabId } as never);
      case 'network_requests':
        return wb.networkRequests(projectId, args as never);
      case 'console_logs':
        return wb.consoleLogs(projectId, { ...(args as Record<string, unknown>), tabId });
      case 'evaluate':
        return wb.evaluate(projectId, String(args.expression ?? ''), { tabId, timeoutMs: typeof args.timeoutMs === 'number' ? args.timeoutMs : undefined });
      case 'handoff':
        return wb.handoff(projectId, {
          tabId,
          message: String(args.message ?? 'User action required'),
          timeoutMs: typeof args.timeoutMs === 'number' ? args.timeoutMs : undefined,
          abortSignal: ctx.abortSignal,
        });
      case 'demonstrate':
        return wb.demonstrate(projectId, {
          tabId,
          message: String(args.message ?? 'Demonstrate the workflow in the browser'),
          timeoutMs: typeof args.timeoutMs === 'number' ? args.timeoutMs : undefined,
          abortSignal: ctx.abortSignal,
        });
      case 'list_page_tools':
        return wb.listPageTools(projectId, tabId);
      case 'call_page_tool':
        return wb.callPageTool(projectId, String(args.name ?? ''), (args.arguments ?? {}) as Record<string, unknown>, {
          tabId,
          confirm: Boolean(args.confirm),
        });
      case 'get_profile_info':
        return wb.getProfileInfo(projectId);
      case 'get_cookies':
        return wb.getCookies(projectId, args as never);
      case 'set_cookie':
        return wb.setCookie(projectId, args as never);
      case 'delete_cookies':
        return wb.deleteCookies(projectId, args as never);
      case 'get_storage':
        return wb.getStorage(projectId, { ...(args as Record<string, unknown>), tabId });
      case 'set_storage':
        return wb.setStorage(projectId, { ...(args as Record<string, unknown>), tabId });
      case 'extract_auth_tokens':
        return wb.extractAuthTokens(projectId, { ...(args as Record<string, unknown>), tabId });
      case 'session_fetch':
        return wb.sessionFetch(projectId, String(args.url ?? ''), args as never);
      case 'files_read': {
        const validated = await this.validateReadPath(ctx.files, String(args.path ?? ''));
        const encoding = args.encoding === 'base64' ? 'base64' : 'utf8';
        return readFile(validated, encoding);
      }
      case 'files_write': {
        const validated = await this.validateWritePath(ctx.files, String(args.path ?? ''));
        const data = typeof args.data === 'string' ? args.data : JSON.stringify(args.data ?? '');
        await writeFile(validated, data, args.encoding === 'base64' ? 'base64' : 'utf8');
        return { path: validated, written: true };
      }
      default:
        throw new Error(`Unknown browser RPC operation: ${op}`);
    }
  }

  private async validateReadPath(files: WorkBrowserExecuteFileBridge | undefined, filePath: string): Promise<string> {
    if (!files) throw new Error('Workspace file validation is required for file access.');
    return await files.validateRead(filePath);
  }

  private async validateWritePath(files: WorkBrowserExecuteFileBridge | undefined, filePath: string): Promise<string> {
    if (!files) throw new Error('Workspace file validation is required for file writes.');
    return await files.validateWrite(filePath);
  }
}

async function collectStream(stream: ReadableStream<Uint8Array>): Promise<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let text = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      text += decoder.decode(value, { stream: true });
      if (text.length > 32_768) text = text.slice(0, 32_768);
    }
  } finally {
    reader.releaseLock();
  }
  return text;
}

function truncateJson(value: unknown, maxBytes: number): unknown {
  if (value === undefined) return null;
  try {
    const text = JSON.stringify(value) ?? 'null';
    if (Buffer.byteLength(text, 'utf8') <= maxBytes) return JSON.parse(text) as unknown;
    return { __truncated: true, bytes: Buffer.byteLength(text, 'utf8'), preview: text.slice(0, maxBytes) };
  } catch {
    return String(value);
  }
}

function buildRunnerSource(code: string, initialState: Record<string, unknown>, initialTabId?: string): string {
  return `type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void };
const __pending = new Map<number, Pending>();
let __nextId = 1;
let __activeTabId: string | undefined = ${JSON.stringify(initialTabId ?? null)} || undefined;
const state: Record<string, unknown> = ${JSON.stringify(initialState ?? {})};
const __rawWrite = process.stdout.write.bind(process.stdout);
const __send = (msg: unknown) => { __rawWrite(JSON.stringify(msg) + '\\n'); };
const __fmt = (v: unknown) => {
  if (typeof v === 'string') return v;
  try { return JSON.stringify(v) ?? String(v); } catch { return String(v); }
};
const console = {
  log: (...a: unknown[]) => __send({ type: 'log', level: 'log', text: a.map(__fmt).join(' ') }),
  info: (...a: unknown[]) => __send({ type: 'log', level: 'log', text: a.map(__fmt).join(' ') }),
  warn: (...a: unknown[]) => __send({ type: 'log', level: 'warn', text: a.map(__fmt).join(' ') }),
  error: (...a: unknown[]) => __send({ type: 'log', level: 'error', text: a.map(__fmt).join(' ') }),
};
const __rpc = (op: string, args: Record<string, unknown> = {}) =>
  new Promise<any>((resolve, reject) => {
    const id = __nextId++;
    __pending.set(id, { resolve, reject });
    __send({ type: 'rpc', id, op, args: { ...(args.tabId === undefined && __activeTabId ? { tabId: __activeTabId } : {}), ...args } });
  });

void (async () => {
  const decoder = new TextDecoder();
  let buf = '';
  for await (const chunk of Bun.stdin.stream()) {
    buf += decoder.decode(chunk, { stream: true });
    let nl = buf.indexOf('\\n');
    while (nl >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line) {
        const msg = JSON.parse(line) as { id?: number; ok?: boolean; value?: unknown; error?: string; code?: string };
        const p = msg.id !== undefined ? __pending.get(msg.id) : undefined;
        if (p) {
          __pending.delete(msg.id!);
          if (msg.ok) p.resolve(msg.value);
          else p.reject(Object.assign(new Error(msg.error || 'Browser RPC failed'), msg.code ? { code: msg.code } : {}));
        }
      }
      nl = buf.indexOf('\\n');
    }
  }
})();

const __toTarget = (sel: string | Record<string, unknown>, base: Record<string, unknown> = {}) =>
  typeof sel === 'string' ? { ...base, selector: sel } : { ...base, ...sel };

const __fnExpr = (fnOrStr: unknown, arg?: unknown) => {
  if (typeof fnOrStr === 'function') {
    return '(' + fnOrStr.toString() + ')(' + JSON.stringify(arg) + ')';
  }
  return String(fnOrStr ?? '');
};

function __createLocator(target: Record<string, unknown>, tabId?: string) {
  const withTab = (extra: Record<string, unknown> = {}) => ({ ...(tabId ? { tabId } : {}), target, ...extra });
  const loc = {
    click: (opts: Record<string, unknown> = {}) => __rpc('click', withTab(opts)),
    dblclick: (opts: Record<string, unknown> = {}) => __rpc('click', withTab({ ...opts, clickCount: 2 })),
    rightClick: (opts: Record<string, unknown> = {}) => __rpc('click', withTab({ ...opts, button: 'right' })),
    hover: (opts: Record<string, unknown> = {}) => __rpc('hover', withTab(opts)),
    fill: (text: string, opts: Record<string, unknown> = {}) => __rpc('type', withTab({ ...opts, text: String(text), clearFirst: true, sequential: false })),
    clear: (opts: Record<string, unknown> = {}) => __rpc('type', withTab({ ...opts, text: '', clearFirst: true, sequential: false })),
    type: (text: string, opts: Record<string, unknown> = {}) => __rpc('type', withTab({ ...opts, text: String(text), clearFirst: false, sequential: true })),
    pressSequentially: (text: string, opts: Record<string, unknown> = {}) => __rpc('type', withTab({ ...opts, text: String(text), clearFirst: false, sequential: true })),
    press: async (key: string, opts: Record<string, unknown> = {}) => {
      await __rpc('click', withTab({}));
      return __rpc('press_key', { ...(tabId ? { tabId } : {}), key, ...opts });
    },
    check: (opts: Record<string, unknown> = {}) => __rpc('check', withTab({ ...opts, checked: true })),
    uncheck: (opts: Record<string, unknown> = {}) => __rpc('check', withTab({ ...opts, checked: false })),
    selectOption: (val: string | string[] | Record<string, unknown>) => {
      const payload = typeof val === 'string' ? { value: val } : Array.isArray(val) ? { values: val } : val;
      return __rpc('select_option', withTab(payload));
    },
    setInputFiles: (files: string | string[]) => __rpc('upload_files', withTab({ files: Array.isArray(files) ? files : [files] })),
    dragTo: (other: { __target?: Record<string, unknown> } | Record<string, unknown>, opts: Record<string, unknown> = {}) => {
      const dst = (other as { __target?: Record<string, unknown> })?.__target ?? other;
      return __rpc('drag', { ...(tabId ? { tabId } : {}), source: target, target: dst, ...opts });
    },
    scrollIntoView: () => __rpc('scroll', { ...(tabId ? { tabId } : {}), ...(target.ref ? { ref: target.ref } : {}), ...(target.selector ? { selector: target.selector } : {}) }),
    screenshot: (opts: Record<string, unknown> = {}) =>
      __rpc('screenshot', { ...(tabId ? { tabId } : {}), ...(target.ref ? { ref: target.ref } : {}), ...(target.selector ? { selector: target.selector } : {}), ...opts }),
    waitFor: (opts: Record<string, unknown> = {}) =>
      __rpc('wait_for', { ...(tabId ? { tabId } : {}), ...(target.selector ? { selector: target.selector } : {}), ...(target.text ? { text: target.text } : {}), ...opts }),
    _inspect: async (extra: Record<string, unknown> = {}) => {
      const res = await __rpc('query_elements', {
        ...(tabId ? { tabId } : {}),
        ...(target.ref ? { ref: target.ref } : {}),
        ...(target.selector ? { selector: target.selector } : {}),
        ...(target.role ? { role: target.role } : {}),
        ...(target.text ? { text: target.text } : {}),
        ...extra,
      });
      return res?.elements ?? [];
    },
    count: async () => (await loc._inspect({ limit: 100 })).length,
    textContent: async () => (await loc._inspect({ limit: 1 }))[0]?.text ?? null,
    innerText: async () => (await loc._inspect({ limit: 1 }))[0]?.text ?? '',
    innerHTML: async () => (await __rpc('get_html', { ...(tabId ? { tabId } : {}), ...(target.ref ? { ref: target.ref } : {}), ...(target.selector ? { selector: target.selector } : {}), format: 'inner_html' }))?.content ?? '',
    outerHTML: async () => (await __rpc('get_html', { ...(tabId ? { tabId } : {}), ...(target.ref ? { ref: target.ref } : {}), ...(target.selector ? { selector: target.selector } : {}), format: 'outer_html' }))?.content ?? '',
    inputValue: async () => (await loc._inspect({ limit: 1 }))[0]?.value ?? '',
    getAttribute: async (name: string) => (await loc._inspect({ limit: 1 }))[0]?.attributes?.[name] ?? null,
    isVisible: async () => Boolean((await loc._inspect({ limit: 1 }))[0]?.visible),
    isHidden: async () => !Boolean((await loc._inspect({ limit: 1 }))[0]?.visible),
    isEnabled: async () => Boolean((await loc._inspect({ limit: 1 }))[0]?.enabled),
    isDisabled: async () => !Boolean((await loc._inspect({ limit: 1 }))[0]?.enabled),
    isChecked: async () => Boolean((await loc._inspect({ limit: 1 }))[0]?.checked),
    boundingBox: async () => (await loc._inspect({ limit: 1 }))[0]?.boundingBox ?? null,
    first: () => __createLocator({ ...target, nth: 0 }, tabId),
    last: () => __createLocator({ ...target, nth: -1 }, tabId),
    nth: (n: number) => __createLocator({ ...target, nth: n }, tabId),
    locator: (childSel: string) => __createLocator({ ...target, selector: target.selector ? target.selector + ' >> ' + childSel : childSel }, tabId),
    getByRole: (role: string, opts: Record<string, unknown> = {}) => __createLocator({ ...target, role, ...opts }, tabId),
    getByText: (text: string, opts: Record<string, unknown> = {}) => __createLocator({ ...target, text, ...opts }, tabId),
    getByLabel: (label: string, opts: Record<string, unknown> = {}) => __createLocator({ ...target, label, ...opts }, tabId),
    getByPlaceholder: (placeholder: string, opts: Record<string, unknown> = {}) => __createLocator({ ...target, placeholder, ...opts }, tabId),
    getByTestId: (testId: string) => __createLocator({ ...target, testId }, tabId),
    __target: target,
  };
  return loc;
}

function __createPage(boundTabId?: string) {
  const tid = () => boundTabId ?? __activeTabId;
  const p = {
    goto: async (url: string, opts: Record<string, unknown> = {}) => {
      if (!tid()) {
        const opened = await __rpc('open_tab', { url, waitUntil: opts.waitUntil ?? 'domcontentloaded', timeoutMs: opts.timeout ?? opts.timeoutMs });
        if (opened?.tabId) {
          if (!boundTabId) __activeTabId = opened.tabId;
        }
        return opened;
      }
      return __rpc('navigate', { tabId: tid(), url, waitUntil: opts.waitUntil ?? 'domcontentloaded', timeoutMs: opts.timeout ?? opts.timeoutMs });
    },
    reload: (opts: Record<string, unknown> = {}) => __rpc('reload', { tabId: tid(), ...opts }),
    goBack: () => __rpc('go_back', { tabId: tid() }),
    goForward: () => __rpc('go_forward', { tabId: tid() }),
    close: () => __rpc('close_tab', { tabId: tid() }),
    url: async () => (await __rpc('evaluate', { tabId: tid(), expression: 'location.href' }))?.value ?? '',
    title: async () => (await __rpc('evaluate', { tabId: tid(), expression: 'document.title' }))?.value ?? '',
    content: async (opts: Record<string, unknown> = {}) => (await __rpc('get_html', { tabId: tid(), format: 'outer_html', ...opts }))?.content ?? '',
    markdown: async (opts: Record<string, unknown> = {}) => (await __rpc('get_html', { tabId: tid(), format: 'markdown', ...opts }))?.content ?? '',
    text: async (selector?: string) => (await __rpc('get_html', { tabId: tid(), format: 'text', ...(selector ? { selector } : {}) }))?.content ?? '',
    metadata: () => __rpc('get_html', { tabId: tid(), format: 'metadata' }),
    evaluate: async (fnOrExpr: unknown, arg?: unknown) => (await __rpc('evaluate', { tabId: tid(), expression: __fnExpr(fnOrExpr, arg) }))?.value,
    $eval: async (selector: string, fnOrExpr: unknown, arg?: unknown) => {
      const expr = typeof fnOrExpr === 'function'
        ? '((' + fnOrExpr.toString() + ')(document.querySelector(' + JSON.stringify(selector) + '), ' + JSON.stringify(arg) + '))'
        : String(fnOrExpr);
      return (await __rpc('evaluate', { tabId: tid(), expression: expr }))?.value;
    },
    $$eval: async (selector: string, fnOrExpr: unknown, arg?: unknown) => {
      const expr = typeof fnOrExpr === 'function'
        ? '((' + fnOrExpr.toString() + ')(Array.from(document.querySelectorAll(' + JSON.stringify(selector) + ')), ' + JSON.stringify(arg) + '))'
        : String(fnOrExpr);
      return (await __rpc('evaluate', { tabId: tid(), expression: expr }))?.value;
    },
    waitForTimeout: (ms: number) => new Promise((r) => setTimeout(r, Math.max(0, Math.min(ms, 30000)))),
    waitForSelector: (selector: string, opts: Record<string, unknown> = {}) => __rpc('wait_for', { tabId: tid(), selector, ...opts }),
    waitForURL: (urlIncludes: string, opts: Record<string, unknown> = {}) => __rpc('wait_for', { tabId: tid(), urlIncludes, ...opts }),
    waitForLoadState: (loadState = 'load', opts: Record<string, unknown> = {}) => __rpc('wait_for', { tabId: tid(), loadState, ...opts }),
    waitForFunction: (fnOrExpr: unknown, opts: Record<string, unknown> = {}) => __rpc('wait_for', { tabId: tid(), fn: typeof fnOrExpr === 'function' ? fnOrExpr.toString() : String(fnOrExpr), ...opts }),
    click: (sel: string | Record<string, unknown>, opts: Record<string, unknown> = {}) => __rpc('click', { tabId: tid(), target: __toTarget(sel), ...opts }),
    dblclick: (sel: string | Record<string, unknown>, opts: Record<string, unknown> = {}) => __rpc('click', { tabId: tid(), target: __toTarget(sel), clickCount: 2, ...opts }),
    rightClick: (sel: string | Record<string, unknown>, opts: Record<string, unknown> = {}) => __rpc('click', { tabId: tid(), target: __toTarget(sel), button: 'right', ...opts }),
    hover: (sel: string | Record<string, unknown>, opts: Record<string, unknown> = {}) => __rpc('hover', { tabId: tid(), target: __toTarget(sel), ...opts }),
    fill: (sel: string | Record<string, unknown>, text: string, opts: Record<string, unknown> = {}) => __rpc('type', { tabId: tid(), target: __toTarget(sel), text: String(text), clearFirst: true, sequential: false, ...opts }),
    type: (sel: string | Record<string, unknown>, text: string, opts: Record<string, unknown> = {}) => __rpc('type', { tabId: tid(), target: __toTarget(sel), text: String(text), clearFirst: false, sequential: true, ...opts }),
    press: async (selOrKey: string, maybeKey?: string) => {
      if (maybeKey !== undefined) {
        await __rpc('click', { tabId: tid(), target: __toTarget(selOrKey) });
        return __rpc('press_key', { tabId: tid(), key: maybeKey });
      }
      return __rpc('press_key', { tabId: tid(), key: selOrKey });
    },
    check: (sel: string | Record<string, unknown>, opts: Record<string, unknown> = {}) => __rpc('check', { tabId: tid(), target: __toTarget(sel), checked: true, ...opts }),
    uncheck: (sel: string | Record<string, unknown>, opts: Record<string, unknown> = {}) => __rpc('check', { tabId: tid(), target: __toTarget(sel), checked: false, ...opts }),
    selectOption: (sel: string | Record<string, unknown>, val: string | string[] | Record<string, unknown>) => {
      const payload = typeof val === 'string' ? { value: val } : Array.isArray(val) ? { values: val } : val;
      return __rpc('select_option', { tabId: tid(), target: __toTarget(sel), ...payload });
    },
    setInputFiles: (sel: string | Record<string, unknown>, files: string | string[]) =>
      __rpc('upload_files', { tabId: tid(), target: __toTarget(sel), files: Array.isArray(files) ? files : [files] }),
    locator: (selector: string) => __createLocator({ selector }, tid()),
    getByRole: (role: string, opts: Record<string, unknown> = {}) => __createLocator({ role, ...opts }, tid()),
    getByText: (text: string, opts: Record<string, unknown> = {}) => __createLocator({ text, ...opts }, tid()),
    getByLabel: (label: string, opts: Record<string, unknown> = {}) => __createLocator({ label, ...opts }, tid()),
    getByPlaceholder: (placeholder: string, opts: Record<string, unknown> = {}) => __createLocator({ placeholder, ...opts }, tid()),
    getByTestId: (testId: string) => __createLocator({ testId }, tid()),
    getByAltText: (altText: string, opts: Record<string, unknown> = {}) => __createLocator({ altText, ...opts }, tid()),
    getByTitle: (title: string, opts: Record<string, unknown> = {}) => __createLocator({ title, ...opts }, tid()),
    frameLocator: (frameSelector: string) => ({
      locator: (selector: string) => __createLocator({ frame: [frameSelector], selector }, tid()),
      getByRole: (role: string, opts: Record<string, unknown> = {}) => __createLocator({ frame: [frameSelector], role, ...opts }, tid()),
      getByText: (text: string, opts: Record<string, unknown> = {}) => __createLocator({ frame: [frameSelector], text, ...opts }, tid()),
      getByLabel: (label: string, opts: Record<string, unknown> = {}) => __createLocator({ frame: [frameSelector], label, ...opts }, tid()),
    }),
    keyboard: {
      press: (key: string, opts: Record<string, unknown> = {}) => __rpc('press_key', { tabId: tid(), key, ...opts }),
      type: async (text: string) => {
        for (const ch of String(text)) await __rpc('press_key', { tabId: tid(), key: ch });
      },
    },
    mouse: {
      move: (x: number, y: number) => __rpc('mouse', { tabId: tid(), action: 'move', x, y }),
      down: (x: number, y: number, opts: Record<string, unknown> = {}) => __rpc('mouse', { tabId: tid(), action: 'down', x, y, ...opts }),
      up: (x: number, y: number, opts: Record<string, unknown> = {}) => __rpc('mouse', { tabId: tid(), action: 'up', x, y, ...opts }),
      click: (x: number, y: number, opts: Record<string, unknown> = {}) => __rpc('mouse', { tabId: tid(), action: 'click', x, y, ...opts }),
      dblclick: (x: number, y: number, opts: Record<string, unknown> = {}) => __rpc('mouse', { tabId: tid(), action: 'dblclick', x, y, ...opts }),
      wheel: (deltaX: number, deltaY: number, x = 400, y = 400) => __rpc('mouse', { tabId: tid(), action: 'wheel', x, y, deltaX, deltaY }),
    },
    screenshot: (opts: Record<string, unknown> = {}) => __rpc('screenshot', { tabId: tid(), ...opts }),
    screenshotWithLabels: (opts: Record<string, unknown> = {}) => __rpc('screenshot', { tabId: tid(), annotate: true, ...opts }),
    screenshotDiff: (opts: Record<string, unknown> = {}) => __rpc('screenshot_diff', { tabId: tid(), ...opts }),
    pdf: (opts: Record<string, unknown> = {}) => __rpc('print_pdf', { tabId: tid(), ...opts }),
    setViewportSize: ({ width, height }: { width: number; height: number }) => __rpc('emulate', { tabId: tid(), viewport: { width, height } }),
    emulate: (opts: Record<string, unknown>) => __rpc('emulate', { tabId: tid(), ...opts }),
  };
  return p;
}

const page = __createPage();
const snapshot = (opts: Record<string, unknown> = {}) => __rpc('snapshot', opts);
const ref = (refId: string) => __createLocator({ ref: refId }, __activeTabId);
const screenshotWithLabels = (opts: Record<string, unknown> = {}) => __rpc('screenshot', { annotate: true, ...opts });
const screenshotDiff = (opts: Record<string, unknown> = {}) => __rpc('screenshot_diff', opts);
const handoff = (message: string, opts: Record<string, unknown> = {}) => __rpc('handoff', { message, ...opts });
const demonstrate = (message: string, opts: Record<string, unknown> = {}) => __rpc('demonstrate', { message, ...opts });
const tabs = {
  list: (opts: Record<string, unknown> = {}) => __rpc('list_tabs', opts),
  new: async (opts: string | Record<string, unknown> = {}) => {
    const payload = typeof opts === 'string' ? { url: opts } : opts;
    return __rpc('open_tab', payload);
  },
  focus: (tabId: string) => __rpc('focus_tab', { tabId }),
  close: (tabIdOrOpts: string | Record<string, unknown>) =>
    __rpc('close_tab', typeof tabIdOrOpts === 'string' ? { tabId: tabIdOrOpts } : tabIdOrOpts),
};
const context = {
  newPage: async (opts: Record<string, unknown> = {}) => {
    const opened = await __rpc('open_tab', { url: 'about:blank', ...opts });
    return __createPage(opened?.tabId);
  },
  pages: async () => ((await __rpc('list_tabs', {}))?.tabs ?? []).map((t: { tabId: string }) => __createPage(t.tabId)),
};
const network = {
  start: (opts: Record<string, unknown> = {}) => __rpc('network_capture', { action: 'start', ...opts }),
  status: (opts: Record<string, unknown> = {}) => __rpc('network_capture', { action: 'status', ...opts }),
  stop: (opts: Record<string, unknown> = {}) => __rpc('network_capture', { action: 'stop', ...opts }),
  getBody: (requestId: string, opts: Record<string, unknown> = {}) => __rpc('network_capture', { action: 'get_body', requestId, ...opts }),
  list: (opts: Record<string, unknown> = {}) => __rpc('network_requests', opts),
};
const pageConsole = {
  read: (opts: Record<string, unknown> = {}) => __rpc('console_logs', opts),
};
const dialogs = {
  status: () => __rpc('dialog', { action: 'status' }),
  accept: (promptText?: string) => __rpc('dialog', { action: 'accept', ...(promptText !== undefined ? { promptText } : {}) }),
  dismiss: () => __rpc('dialog', { action: 'dismiss' }),
  onNext: (action: 'accept' | 'dismiss', promptText?: string) => __rpc('dialog', { action, next: true, ...(promptText !== undefined ? { promptText } : {}) }),
};
const downloads = {
  list: (limit?: number) => __rpc('downloads', limit !== undefined ? { limit } : {}),
};
const webmcp = {
  list: () => __rpc('list_page_tools', {}),
  call: (name: string, args: Record<string, unknown> = {}, opts: Record<string, unknown> = {}) => __rpc('call_page_tool', { name, arguments: args, ...opts }),
};
const cookies = {
  get: (opts: Record<string, unknown> = {}) => __rpc('get_cookies', opts),
  set: (cookie: Record<string, unknown>) => __rpc('set_cookie', cookie),
  delete: (opts: Record<string, unknown> = {}) => __rpc('delete_cookies', opts),
};
const storage = {
  get: (opts: Record<string, unknown> = {}) => __rpc('get_storage', opts),
  set: (opts: Record<string, unknown> = {}) => __rpc('set_storage', opts),
};
const auth = {
  extractTokens: (opts: Record<string, unknown> = {}) => __rpc('extract_auth_tokens', opts),
};
const session = {
  fetch: (url: string, opts: Record<string, unknown> = {}) => __rpc('session_fetch', { url, ...opts }),
};
const profile = {
  info: () => __rpc('get_profile_info', {}),
};
const files = {
  read: (filePath: string, encoding: 'utf8' | 'base64' = 'utf8') => __rpc('files_read', { path: filePath, encoding }),
  write: (filePath: string, data: unknown, encoding: 'utf8' | 'base64' = 'utf8') => __rpc('files_write', { path: filePath, data, encoding }),
};
const browser = new Proxy({} as Record<string, (args?: Record<string, unknown>) => Promise<unknown>>, {
  get(_t, prop) {
    if (typeof prop !== 'string') return undefined;
    return (args: Record<string, unknown> = {}) => __rpc(prop, args);
  },
});

const __safe = (v: unknown): unknown => {
  if (v === undefined) return null;
  try { return JSON.parse(JSON.stringify(v, (_k, item) => (typeof item === 'bigint' ? String(item) : item))); }
  catch { return String(v); }
};

try {
  const __result = await (async () => {
${code}
  })();
  __send({ type: 'done', value: __safe(__result), state: __safe(state), activeTabId: __activeTabId });
} catch (__err) {
  __send({
    type: 'error',
    message: __err instanceof Error ? __err.message : String(__err),
    stack: __err instanceof Error ? (__err.stack ?? undefined) : undefined,
  });
}
`;
}
