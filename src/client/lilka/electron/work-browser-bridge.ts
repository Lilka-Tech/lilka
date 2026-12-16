import { randomBytes, randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { BrowserWindow, WebContents } from 'electron';
import { listenOwnedLoopback } from '../../../shared/helpers/owned-loopback-endpoints';
import type { WorkBrowserAuditCategory } from '../features/projects/views/browser/workBrowserProfile.types';
import {
  WORK_BROWSER_BRIDGE_ERROR,
  type WorkBrowserBridgeCommand,
  type WorkBrowserBridgeErrorCode,
  type WorkBrowserBridgeResult,
  type WorkBrowserHost,
} from './work-browser-bridge.types';
import { getActiveWorkBrowserCollab } from './work-browser-collab';
import {
  listWorkBrowserDrivers,
  registerWorkBrowserDriver,
  resolveWorkBrowserDriver,
  type WorkBrowserDriver,
  type WorkBrowserTarget,
} from './work-browser-driver.types';
import { markGuestProtection } from './work-browser-guest-lifecycle';
import {
  closeAllHeadlessWorkBrowsers,
  createHeadlessWorkBrowserTab,
  ensureWorkBrowserWebContents,
  isHeadlessWorkBrowserTab,
  waitForWebContentsLoadState,
} from './work-browser-headless';
import { performClick, performFillOrType } from './work-browser-interaction';
import { handlePageBridgeCommand } from './work-browser-page-commands';
import { appendWorkBrowserAuditEntry, checkWorkBrowserAgentPolicy, extractDomainFromInput } from './work-browser-profile-store';
import { handleSessionBridgeCommand } from './work-browser-session-commands';
import { buildWorkBrowserSnapshot, computeSnapshotDiff } from './work-browser-snapshot';
import { findWorkBrowserTab, listWorkBrowserTabs, type RegisteredWorkBrowserTab, resolveWorkBrowserWebContents } from './work-browser-tab-registry';
import {
  checkTabOriginAllowed,
  configureTabState,
  getTabState,
  isTabReadOnly,
  recordTabSnapshot,
  resolveTabIdOrAlias,
  waitForTabRegistration,
} from './work-browser-tab-state';
import { captureWorkBrowserScreenshot } from './work-browser-visual';
import { effectiveWebMcpEnabled as isWorkBrowserWebMcpEnabled } from './work-browser-webmcp-preferences';

export { WORK_BROWSER_BRIDGE_ERROR, type WorkBrowserBridgeCommand, type WorkBrowserBridgeErrorCode, type WorkBrowserBridgeResult, type WorkBrowserHost };

export type WorkBrowserCommandLogger = (message: string, details: Record<string, unknown>) => void;

let workBrowserCommandLogger: WorkBrowserCommandLogger | null = null;

export function setWorkBrowserCommandLogger(logger: WorkBrowserCommandLogger | null): void {
  workBrowserCommandLogger = logger;
}

function readJsonBody(req: IncomingMessage, maxBytes: number): Promise<string> {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > maxBytes) reject(new Error('body too large'));
    });
    req.on('end', () => resolve(body));
    req.on('error', reject);
  });
}

function publicTab(tab: RegisteredWorkBrowserTab) {
  const state = getTabState(tab.projectId, tab.tabId);
  const headless = isHeadlessWorkBrowserTab(tab.projectId, tab.tabId);
  const collab = getActiveWorkBrowserCollab(tab.projectId);
  const tabCollab = collab && collab.tabId === tab.tabId ? { mode: collab.mode, message: collab.message, startedAt: collab.startedAt } : undefined;
  return {
    tabId: tab.tabId,
    url: tab.url,
    title: tab.title,
    active: tab.active,
    ...(state?.alias ? { alias: state.alias } : {}),
    ...(state?.group ? { group: state.group } : {}),
    ...(headless ? { headless: true } : {}),
    ...(state?.options.readOnly ? { readOnly: true } : {}),
    ...(state?.options.allowedOrigins?.length ? { allowedOrigins: state.options.allowedOrigins } : {}),
    ...(tabCollab ? { handoff: tabCollab } : {}),
  };
}

const SENSITIVE_WEBMCP_PATTERN = /checkout|pay|delete|submit|purchase/i;

function notifyAgentActivity(host: WorkBrowserHost, message: WorkBrowserBridgeCommand): void {
  host.notifyRenderer('work-browser-agent-activity', {
    projectId: message.projectId,
    command: message.command,
    tabId: 'tabId' in message ? message.tabId : undefined,
  });
}

function auditCategoryFor(command: WorkBrowserBridgeCommand['command']): WorkBrowserAuditCategory {
  if (command === 'get_cookies' || command === 'set_cookie' || command === 'delete_cookies') return 'cookies';
  if (command === 'get_storage' || command === 'set_storage') return 'storage';
  if (command === 'extract_auth_tokens') return 'auth_tokens';
  if (command === 'network_requests' || command === 'network_capture') return 'network';
  if (command === 'console_logs') return 'console';
  if (command === 'evaluate') return 'eval';
  if (command === 'session_fetch') return 'fetch';
  if (command === 'get_profile_info' || command === 'delete_profile' || command === 'driver_status') return 'profile';
  if (['list_tabs', 'open_tab', 'focus_tab', 'close_tab', 'navigate', 'reload', 'go_back', 'go_forward', 'wait_for', 'downloads'].includes(command))
    return 'navigation';
  return 'dom';
}

function targetDomainForAudit(message: WorkBrowserBridgeCommand): string | undefined {
  if ('url' in message && typeof message.url === 'string') return extractDomainFromInput(message.url) ?? undefined;
  if ('domain' in message && typeof message.domain === 'string') return extractDomainFromInput(message.domain) ?? undefined;
  const wc = resolveWorkBrowserWebContents(message.projectId, 'tabId' in message ? message.tabId : undefined);
  if (wc && !wc.isDestroyed() && typeof wc.getURL === 'function') return extractDomainFromInput(wc.getURL()) ?? undefined;
  return undefined;
}

function summarizeAuditCommand(message: WorkBrowserBridgeCommand): string {
  switch (message.command) {
    case 'get_cookies':
      return `Read cookies${message.domain ? ` (${message.domain})` : message.url ? ` (${extractDomainFromInput(message.url) ?? ''})` : ''}`;
    case 'set_cookie':
      return `Set cookie "${message.name}"`;
    case 'delete_cookies':
      return `Delete cookies${message.name ? ` "${message.name}"` : ''}`;
    case 'extract_auth_tokens':
      return `Extract auth/JWT tokens${message.domain ? ` (${message.domain})` : ''}`;
    case 'get_storage':
      return `Read ${message.area ?? 'both'} web storage`;
    case 'set_storage':
      return `${message.action ?? 'set'} ${message.area ?? 'local'}Storage`;
    case 'session_fetch':
      return `${(message.method ?? 'GET').toUpperCase()} ${extractDomainFromInput(message.url) ?? message.url}`;
    case 'network_requests':
      return `Inspect network requests${message.urlPattern ? ` (${message.urlPattern})` : ''}`;
    case 'network_capture':
      return `Network capture (${message.action})`;
    case 'console_logs':
      return 'Inspect console logs';
    case 'evaluate':
      return 'Evaluate page JavaScript';
    case 'get_html':
      return `Read page ${message.format ?? 'outer_html'}`;
    case 'screenshot':
      return `Capture screenshot${message.fullPage ? ' (fullPage)' : ''}${message.annotate ? ' (annotated)' : ''}`;
    case 'screenshot_diff':
      return 'Compare screenshots';
    case 'print_pdf':
      return 'Print page to PDF';
    case 'upload_files':
      return `Upload ${message.files.length} file(s)`;
    case 'emulate':
      return message.reset ? 'Reset browser emulation' : `Emulate${message.preset ? ` ${message.preset}` : ' device/media'}`;
    case 'start_collab':
      return `Start ${message.mode}`;
    case 'navigate':
    case 'open_tab':
      return `${message.command} ${extractDomainFromInput(message.url) ?? message.url}`;
    default:
      return message.command;
  }
}

function tabErrorResult(state: 'no_tab' | 'stale_webcontents'): WorkBrowserBridgeResult {
  if (state === 'no_tab') {
    return { ok: false, error: 'No work browser tab is registered for this project', code: WORK_BROWSER_BRIDGE_ERROR.NO_TAB };
  }
  return { ok: false, error: 'Work browser tab webContents is no longer available', code: WORK_BROWSER_BRIDGE_ERROR.STALE_WEBCONTENTS };
}

async function listWebMcpTools(wc: WebContents): Promise<unknown> {
  if (!isWorkBrowserWebMcpEnabled()) return { supported: false, reason: 'feature_disabled', enabled: false, tools: [] };
  return wc.executeJavaScript(
    `(async () => {
      const ctx = navigator.modelContextTesting;
      if (!navigator.modelContext) return { supported: false, reason: 'runtime_or_page_api_unavailable', enabled: true, tools: [] };
      if (!ctx || typeof ctx.listTools !== 'function' || typeof ctx.executeTool !== 'function') return { supported: false, reason: 'listing_api_unavailable', enabled: true, tools: [] };
      const registered = ctx.listTools();
      if (!Array.isArray(registered) || registered.length > 1000) throw new Error('Invalid native WebMCP tool list');
      const tools = registered.map(tool => {
        if (typeof tool.name !== 'string' || typeof tool.description !== 'string') throw new Error('Invalid native WebMCP metadata');
        const schema = tool.inputSchema ? JSON.parse(tool.inputSchema) : { type: 'object' };
        if (!schema || typeof schema !== 'object' || Array.isArray(schema)) throw new Error('Invalid native WebMCP input schema');
        return { name: tool.name, description: tool.description, inputSchema: schema };
      });
      return { supported: true, enabled: true, reason: tools.length ? 'tools_available' : 'no_page_tools', tools };
    })()`,
    true,
  );
}

async function callWebMcpTool(wc: WebContents, name: string, args: Record<string, unknown>): Promise<unknown> {
  if (!isWorkBrowserWebMcpEnabled()) throw new Error('WebMCP is disabled');
  const argsJson = JSON.stringify(args ?? {});
  return wc.executeJavaScript(
    `(async () => {
      const ctx = navigator.modelContextTesting;
      if (!navigator.modelContext || !ctx || typeof ctx.executeTool !== 'function' || typeof ctx.listTools !== 'function') throw new Error('Native WebMCP execution is unavailable');
      if (!ctx.listTools().some(tool => tool.name === ${JSON.stringify(name)})) throw new Error('WebMCP tool is no longer registered in this document');
      const result = await ctx.executeTool(${JSON.stringify(name)}, ${JSON.stringify(argsJson)});
      if (result === null) return { navigated: true, result: null };
      if (typeof result !== 'string' || result.length > 262144) throw new Error('Invalid or oversized native WebMCP result');
      return JSON.parse(result);
    })()`,
    true,
  );
}

function normalizeTarget(input: { ref?: string; selector?: string; target?: WorkBrowserTarget }): WorkBrowserTarget {
  return {
    ...(input.target ?? {}),
    ...(input.ref ? { ref: input.ref } : {}),
    ...(input.selector ? { selector: input.selector } : {}),
  };
}

async function handleCoreBridgeCommand(host: WorkBrowserHost, message: WorkBrowserBridgeCommand): Promise<WorkBrowserBridgeResult> {
  switch (message.command) {
    case 'driver_status':
      return {
        ok: true,
        data: {
          connected: true,
          activeDriver: message.driverId ?? 'electron',
          drivers: listWorkBrowserDrivers(),
          tabs: listWorkBrowserTabs(message.projectId).map(publicTab),
        },
      };

    case 'list_tabs': {
      const all = listWorkBrowserTabs(message.projectId).map(publicTab);
      const filtered = message.group ? all.filter((tab) => 'group' in tab && tab.group === message.group) : all;
      return { ok: true, data: { tabs: filtered } };
    }

    case 'open_tab': {
      // Reuse existing tab if a logical alias (`id`) already exists.
      if (message.id) {
        const existingId = resolveTabIdOrAlias(message.projectId, message.id);
        const existingTab = existingId ? findWorkBrowserTab(message.projectId, existingId) : null;
        if (existingTab) {
          return {
            ok: true,
            data: {
              accepted: true,
              existed: true,
              ...publicTab(existingTab),
            },
          };
        }
      }

      const wantsSyncOrOptions = Boolean(
        host.supportsAutoBoot ||
          message.id ||
          message.group ||
          message.readOnly ||
          message.allowedOrigins?.length ||
          message.keepOpen ||
          message.background ||
          message.waitUntil,
      );

      if (!wantsSyncOrOptions) {
        host.notifyRenderer('work-browser-agent-open-tab', {
          projectId: message.projectId,
          url: message.url,
          activate: message.activate !== false,
        });
        return { ok: true, data: { accepted: true } };
      }

      const tabId = `tab-${randomUUID().slice(0, 12)}`;
      configureTabState(message.projectId, tabId, {
        alias: message.id,
        group: message.group,
        readOnly: message.readOnly,
        allowedOrigins: message.allowedOrigins,
        keepOpen: message.keepOpen,
        background: message.background,
      });

      const originCheck = checkTabOriginAllowed(message.projectId, tabId, message.url);
      if (!originCheck.allowed) {
        return { ok: false, error: originCheck.error, code: WORK_BROWSER_BRIDGE_ERROR.ORIGIN_NOT_ALLOWED };
      }

      if (message.background) {
        const created = await createHeadlessWorkBrowserTab(message.projectId, {
          tabId,
          url: message.url,
          activate: message.activate === true,
          waitUntil: message.waitUntil ?? 'domcontentloaded',
          timeoutMs: message.timeoutMs,
        });
        if (!created) return { ok: false, error: 'Failed to open background tab', code: WORK_BROWSER_BRIDGE_ERROR.EXECUTION_FAILED };
        const reg = findWorkBrowserTab(message.projectId, created.tabId);
        return {
          ok: true,
          data: {
            accepted: true,
            existed: false,
            ...(reg ? publicTab(reg) : { tabId: created.tabId, url: message.url, title: message.url, active: message.activate === true, headless: true }),
          },
        };
      }

      const waitPromise = waitForTabRegistration(message.projectId, tabId, Math.min(message.timeoutMs ?? 4_000, 10_000));
      host.notifyRenderer('work-browser-agent-open-tab', {
        projectId: message.projectId,
        tabId,
        url: message.url,
        activate: message.activate !== false,
      });

      const mounted = await waitPromise;
      if (mounted) {
        const wc = resolveWorkBrowserWebContents(message.projectId, tabId);
        if (wc && !wc.isDestroyed()) {
          await waitForWebContentsLoadState(wc, message.waitUntil ?? 'domcontentloaded', message.timeoutMs ?? 15_000);
        }
        const reg = findWorkBrowserTab(message.projectId, tabId);
        return {
          ok: true,
          data: {
            accepted: true,
            existed: false,
            ...(reg ? publicTab(reg) : { tabId, url: message.url, title: message.url, active: message.activate !== false }),
          },
        };
      }

      // Renderer panel not open: transparently open a headless tab under the same tabId.
      if (host.supportsAutoBoot) {
        const created = await createHeadlessWorkBrowserTab(message.projectId, {
          tabId,
          url: message.url,
          activate: message.activate !== false,
          waitUntil: message.waitUntil ?? 'domcontentloaded',
          timeoutMs: message.timeoutMs,
        });
        if (created) {
          const reg = findWorkBrowserTab(message.projectId, created.tabId);
          return {
            ok: true,
            data: {
              accepted: true,
              existed: false,
              ...(reg ? publicTab(reg) : { tabId: created.tabId, url: message.url, title: message.url, active: message.activate !== false, headless: true }),
            },
          };
        }
      }

      return { ok: true, data: { accepted: true, tabId, url: message.url } };
    }

    case 'focus_tab': {
      const resolvedId = resolveTabIdOrAlias(message.projectId, message.tabId) ?? message.tabId;
      host.notifyRenderer('work-browser-agent-focus-tab', { projectId: message.projectId, tabId: resolvedId });
      return { ok: true, data: { accepted: true, tabId: resolvedId } };
    }

    case 'navigate': {
      const resolvedId = resolveTabIdOrAlias(message.projectId, message.tabId) ?? findWorkBrowserTab(message.projectId)?.tabId;
      if (isTabReadOnly(message.projectId, resolvedId)) {
        return { ok: false, error: `Tab "${resolvedId}" is readOnly; navigation is blocked.`, code: WORK_BROWSER_BRIDGE_ERROR.TAB_READ_ONLY };
      }
      const originCheck = checkTabOriginAllowed(message.projectId, resolvedId, message.url);
      if (!originCheck.allowed) {
        return { ok: false, error: originCheck.error, code: WORK_BROWSER_BRIDGE_ERROR.ORIGIN_NOT_ALLOWED };
      }

      const resolved = await ensureWorkBrowserWebContents(host, message.projectId, { tabId: message.tabId, initialUrl: message.url });
      if (typeof resolved === 'string') return tabErrorResult(resolved);
      await resolved.loadURL(message.url);
      if (message.waitUntil) {
        await waitForWebContentsLoadState(resolved, message.waitUntil, message.timeoutMs ?? 20_000);
      }
      const currentTab = findWorkBrowserTab(message.projectId, message.tabId);
      return {
        ok: true,
        data: {
          url: typeof resolved.getURL === 'function' ? resolved.getURL() || message.url : message.url,
          ...(typeof resolved.getTitle === 'function' ? { title: resolved.getTitle() } : {}),
          ...(currentTab ? { tabId: currentTab.tabId } : {}),
        },
      };
    }

    case 'screenshot': {
      const resolved = await ensureWorkBrowserWebContents(host, message.projectId, { tabId: message.tabId });
      if (typeof resolved === 'string') return tabErrorResult(resolved);
      const tab = findWorkBrowserTab(message.projectId, message.tabId);
      const data = await captureWorkBrowserScreenshot(resolved, message.projectId, tab?.tabId ?? message.tabId ?? 'default', {
        tabId: tab?.tabId,
        annotate: message.annotate,
        fullPage: message.fullPage,
        selector: message.selector,
        ref: message.ref,
        format: message.format,
        quality: message.quality,
        maxWidth: message.maxWidth,
        savePath: message.savePath,
      });
      return { ok: true, data };
    }

    case 'snapshot': {
      const resolved = await ensureWorkBrowserWebContents(host, message.projectId, { tabId: message.tabId });
      if (typeof resolved === 'string') return tabErrorResult(resolved);
      const tab = findWorkBrowserTab(message.projectId, message.tabId);
      const tabKey = tab?.tabId ?? message.tabId ?? 'default';
      const snapshot = await buildWorkBrowserSnapshot(resolved, {
        interactive: message.interactive,
        selector: message.selector,
        within: message.within,
        find: message.find,
        mode: message.mode,
        maxNodes: message.maxNodes,
        includeIframes: message.includeIframes,
      });
      const { previousTree } = recordTabSnapshot(message.projectId, tabKey, {
        generation: snapshot.generation,
        tree: snapshot.tree,
        url: snapshot.url,
        refsMeta: snapshot.refsMeta,
      });
      const { refsMeta: _omittedMeta, ...publicSnap } = snapshot;
      const data: Record<string, unknown> = { ...publicSnap, ...(tab ? { tabId: tab.tabId } : {}) };
      const baselineTree = message.previousTree ?? (message.diff || message.delta ? previousTree : undefined);
      if (baselineTree !== undefined) {
        data.diff = computeSnapshotDiff(baselineTree, snapshot.tree);
        if (message.delta) data.tree = data.diff;
      }
      return { ok: true, data };
    }

    case 'click': {
      const resolvedId = resolveTabIdOrAlias(message.projectId, message.tabId) ?? findWorkBrowserTab(message.projectId)?.tabId;
      if (isTabReadOnly(message.projectId, resolvedId)) {
        return { ok: false, error: `Tab "${resolvedId}" is readOnly; click is blocked.`, code: WORK_BROWSER_BRIDGE_ERROR.TAB_READ_ONLY };
      }
      const resolved = await ensureWorkBrowserWebContents(host, message.projectId, { tabId: message.tabId });
      if (typeof resolved === 'string') return tabErrorResult(resolved);
      markGuestProtection(resolved, 'dirty');
      const data = await performClick(resolved, message.projectId, resolvedId, {
        target: normalizeTarget(message),
        button: message.button,
        clickCount: message.clickCount,
        modifiers: message.modifiers,
        position: message.position,
        force: message.force,
        timeoutMs: message.timeoutMs,
      });
      return { ok: true, data };
    }

    case 'type': {
      const resolvedId = resolveTabIdOrAlias(message.projectId, message.tabId) ?? findWorkBrowserTab(message.projectId)?.tabId;
      if (isTabReadOnly(message.projectId, resolvedId)) {
        return { ok: false, error: `Tab "${resolvedId}" is readOnly; typing is blocked.`, code: WORK_BROWSER_BRIDGE_ERROR.TAB_READ_ONLY };
      }
      const resolved = await ensureWorkBrowserWebContents(host, message.projectId, { tabId: message.tabId });
      if (typeof resolved === 'string') return tabErrorResult(resolved);
      markGuestProtection(resolved, 'dirty');
      const data = await performFillOrType(resolved, message.projectId, resolvedId, {
        target: normalizeTarget(message),
        text: message.text,
        submit: message.submit,
        clearFirst: message.clearFirst,
        sequential: message.sequential,
        delayMs: message.delayMs,
        timeoutMs: message.timeoutMs,
      });
      return { ok: true, data };
    }

    case 'list_page_tools': {
      const resolved = await ensureWorkBrowserWebContents(host, message.projectId, { tabId: message.tabId });
      if (typeof resolved === 'string') return tabErrorResult(resolved);
      return { ok: true, data: await listWebMcpTools(resolved) };
    }

    case 'call_page_tool': {
      if (SENSITIVE_WEBMCP_PATTERN.test(message.name) && message.confirm !== true) {
        return {
          ok: false,
          error: 'This WebMCP tool may mutate production state. Retry with confirm=true after user approval.',
          code: WORK_BROWSER_BRIDGE_ERROR.WEBMCP_CONFIRM_REQUIRED,
        };
      }
      const resolved = await ensureWorkBrowserWebContents(host, message.projectId, { tabId: message.tabId });
      if (typeof resolved === 'string') return tabErrorResult(resolved);
      markGuestProtection(resolved, 'dirty');
      return { ok: true, data: await callWebMcpTool(resolved, message.name, message.arguments ?? {}) };
    }

    default:
      return { ok: false, error: 'Unknown command', code: 'unknown_command' };
  }
}

async function runElectronDriverCommand(host: WorkBrowserHost, message: WorkBrowserBridgeCommand): Promise<WorkBrowserBridgeResult> {
  const sessionResult = await handleSessionBridgeCommand(message);
  if (sessionResult) return sessionResult;

  const pageResult = await handlePageBridgeCommand(host, message);
  if (pageResult) return pageResult;

  return handleCoreBridgeCommand(host, message);
}

const ELECTRON_CDP_DRIVER: WorkBrowserDriver = {
  id: 'electron',
  displayName: 'Lilka Embedded Work Browser (Electron + CDP)',
  capabilities: {
    cdp: true,
    httpOnlyCookies: true,
    sessionFetch: true,
    handoff: true,
    demonstrate: true,
    emulation: true,
    pdf: true,
    frames: true,
  },
  execute: runElectronDriverCommand,
};

registerWorkBrowserDriver(ELECTRON_CDP_DRIVER);

async function runWorkBrowserCommand(host: WorkBrowserHost, message: WorkBrowserBridgeCommand): Promise<WorkBrowserBridgeResult> {
  if (message.command !== 'delete_profile' && (host.recordAudit || host.supportsAutoBoot || host.profileBaseDir)) {
    const target = 'url' in message ? message.url : 'domain' in message ? message.domain : undefined;
    const policy = checkWorkBrowserAgentPolicy(message.projectId, target, host.profileBaseDir);
    if (!policy.allowed) return { ok: false, error: policy.error, code: policy.code };
  }

  const driver = resolveWorkBrowserDriver(message.driverId);
  if (!driver) {
    return {
      ok: false,
      error: `Work Browser driver "${message.driverId ?? 'electron'}" is not registered`,
      code: WORK_BROWSER_BRIDGE_ERROR.BRIDGE_UNAVAILABLE,
    };
  }
  return driver.execute(host, message);
}

const RECOVERABLE_ERROR_CODES: readonly WorkBrowserBridgeErrorCode[] = [
  WORK_BROWSER_BRIDGE_ERROR.STALE_REF,
  WORK_BROWSER_BRIDGE_ERROR.TARGET_NOT_EDITABLE,
  WORK_BROWSER_BRIDGE_ERROR.TARGET_DISABLED,
  WORK_BROWSER_BRIDGE_ERROR.ELEMENT_NOT_FOUND,
  WORK_BROWSER_BRIDGE_ERROR.STRICT_MODE_VIOLATION,
  WORK_BROWSER_BRIDGE_ERROR.TARGET_NOT_VISIBLE,
  WORK_BROWSER_BRIDGE_ERROR.TAB_READ_ONLY,
  WORK_BROWSER_BRIDGE_ERROR.ORIGIN_NOT_ALLOWED,
  WORK_BROWSER_BRIDGE_ERROR.DIALOG_OPEN,
  WORK_BROWSER_BRIDGE_ERROR.HANDOFF_CANCELLED,
  WORK_BROWSER_BRIDGE_ERROR.HANDOFF_TIMEOUT,
  WORK_BROWSER_BRIDGE_ERROR.CDP_UNAVAILABLE,
  WORK_BROWSER_BRIDGE_ERROR.AGENT_ACCESS_PAUSED,
  WORK_BROWSER_BRIDGE_ERROR.DOMAIN_BLOCKED_BY_POLICY,
];

function extractErrorCode(error: unknown, messageText: string): WorkBrowserBridgeErrorCode {
  if (error && typeof error === 'object' && 'code' in error) {
    const rawCode = (error as { code?: unknown }).code;
    if (typeof rawCode === 'string' && RECOVERABLE_ERROR_CODES.includes(rawCode as WorkBrowserBridgeErrorCode)) {
      return rawCode as WorkBrowserBridgeErrorCode;
    }
  }
  const matched = RECOVERABLE_ERROR_CODES.find((code) => messageText.includes(`${code}:`) || messageText === code);
  return matched ?? WORK_BROWSER_BRIDGE_ERROR.EXECUTION_FAILED;
}

export async function executeWorkBrowserCommand(host: WorkBrowserHost, message: WorkBrowserBridgeCommand): Promise<WorkBrowserBridgeResult> {
  const started = Date.now();
  let finalResult: WorkBrowserBridgeResult = { ok: false, error: 'execution failed', code: WORK_BROWSER_BRIDGE_ERROR.EXECUTION_FAILED };
  try {
    finalResult = await runWorkBrowserCommand(host, message);
    if (finalResult.ok && message.command !== 'poll_collab' && message.command !== 'page_events') {
      notifyAgentActivity(host, message);
    }
    return finalResult;
  } catch (error) {
    const messageText = error instanceof Error ? error.message : String(error);
    finalResult = { ok: false, error: messageText, code: extractErrorCode(error, messageText) };
    return finalResult;
  } finally {
    const ms = Date.now() - started;
    const details = { projectId: message.projectId, command: message.command, ms };
    workBrowserCommandLogger?.('work-browser-command', details);
    console.info(JSON.stringify({ scope: 'work-browser.bridge', ...details }));
    if (host.recordAudit && message.command !== 'delete_profile' && message.command !== 'poll_collab' && message.command !== 'page_events') {
      try {
        appendWorkBrowserAuditEntry(
          message.projectId,
          {
            command: message.command,
            category: auditCategoryFor(message.command),
            tabId: 'tabId' in message ? message.tabId : undefined,
            domain: targetDomainForAudit(message),
            ok: finalResult.ok,
            code: finalResult.ok ? undefined : finalResult.code,
            summary: summarizeAuditCommand(message),
          },
          host.profileBaseDir,
        );
      } catch {
        /* never fail command on audit write error */
      }
    }
  }
}

export type StartedWorkBrowserBridge = {
  host: string;
  port: number;
  token: string;
  close: () => void;
};

export async function startWorkBrowserBridge(hostImpl: WorkBrowserHost, host = '127.0.0.1'): Promise<StartedWorkBrowserBridge> {
  const token = randomBytes(24).toString('hex');

  const server: Server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    if (req.method !== 'POST' || req.url !== '/work-browser') {
      res.writeHead(404).end();
      return;
    }
    if (req.headers['x-lilka-work-browser-token'] !== token) {
      res.writeHead(401).end();
      return;
    }
    try {
      const body = await readJsonBody(req, 4_194_304);
      const parsed = JSON.parse(body) as WorkBrowserBridgeCommand;
      const result = await executeWorkBrowserCommand(hostImpl, parsed);
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(result));
    } catch {
      res.writeHead(400).end();
    }
  });

  await listenOwnedLoopback(server, 'work-browser', host);
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  return {
    host,
    port,
    token,
    close: () => {
      closeAllHeadlessWorkBrowsers();
      server.close();
    },
  };
}

export function createWorkBrowserHost(getWindows: () => BrowserWindow[]): WorkBrowserHost {
  return {
    supportsAutoBoot: true,
    recordAudit: true,
    notifyRenderer(channel, payload) {
      for (const win of getWindows()) {
        if (win.isDestroyed()) continue;
        win.webContents.send(channel, payload);
      }
    },
  };
}
