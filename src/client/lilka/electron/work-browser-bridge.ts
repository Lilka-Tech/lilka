import { listenOwnedLoopback } from '../../../shared/helpers/owned-loopback-endpoints';
import { markGuestProtection } from './work-browser-guest-lifecycle';
import { effectiveWebMcpEnabled as isWorkBrowserWebMcpEnabled } from './work-browser-webmcp-preferences';
import { actOnWorkBrowserRef } from './work-browser-ref-action';
import { randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { BrowserWindow, WebContents } from 'electron';
import { listWorkBrowserTabs, resolveWorkBrowserWebContents, type RegisteredWorkBrowserTab } from './work-browser-tab-registry';
import { buildWorkBrowserSnapshot, computeSnapshotDiff, hideRefAnnotationOverlay, showRefAnnotationOverlay } from './work-browser-snapshot';

export type WorkBrowserBridgeCommand =
  | { command: 'list_tabs'; projectId: string }
  | { command: 'navigate'; projectId: string; tabId?: string; url: string }
  | { command: 'screenshot'; projectId: string; tabId?: string; annotate?: boolean }
  | { command: 'open_tab'; projectId: string; url: string; activate?: boolean }
  | { command: 'focus_tab'; projectId: string; tabId: string }
  | {
      command: 'snapshot';
      projectId: string;
      tabId?: string;
      interactive?: boolean;
      selector?: string;
      previousTree?: string;
    }
  | { command: 'click'; projectId: string; tabId?: string; ref: string }
  | { command: 'type'; projectId: string; tabId?: string; ref: string; text: string; submit?: boolean }
  | { command: 'list_page_tools'; projectId: string; tabId?: string }
  | {
      command: 'call_page_tool';
      projectId: string;
      tabId?: string;
      name: string;
      arguments?: Record<string, unknown>;
      confirm?: boolean;
    };

export const WORK_BROWSER_BRIDGE_ERROR = {
  NO_TAB: 'no_tab',
  STALE_WEBCONTENTS: 'stale_webcontents',
  BRIDGE_UNAVAILABLE: 'bridge_unavailable',
  EXECUTION_FAILED: 'execution_failed',
  STALE_REF: 'stale_ref',
  TARGET_NOT_EDITABLE: 'target_not_editable',
  TARGET_DISABLED: 'target_disabled',
  WEBMCP_CONFIRM_REQUIRED: 'webmcp_confirm_required',
} as const;

export type WorkBrowserBridgeErrorCode = (typeof WORK_BROWSER_BRIDGE_ERROR)[keyof typeof WORK_BROWSER_BRIDGE_ERROR] | 'unknown_command';

export type WorkBrowserBridgeResult = { ok: true; data: unknown } | { ok: false; error: string; code: WorkBrowserBridgeErrorCode };

export type WorkBrowserCommandLogger = (message: string, details: Record<string, unknown>) => void;

let workBrowserCommandLogger: WorkBrowserCommandLogger | null = null;

export function setWorkBrowserCommandLogger(logger: WorkBrowserCommandLogger | null): void {
  workBrowserCommandLogger = logger;
}

export type WorkBrowserHost = {
  notifyRenderer: (channel: string, payload: Record<string, unknown>) => void;
};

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
  return {
    tabId: tab.tabId,
    url: tab.url,
    title: tab.title,
    active: tab.active,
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

function resolveTabWebContents(projectId: string, tabId?: string): WebContents | 'no_tab' | 'stale_webcontents' {
  const wc = resolveWorkBrowserWebContents(projectId, tabId);
  if (!wc) return listWorkBrowserTabs(projectId).length === 0 ? 'no_tab' : 'stale_webcontents';
  if (wc.isDestroyed()) return 'stale_webcontents';
  return wc;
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

async function runWorkBrowserCommand(host: WorkBrowserHost, message: WorkBrowserBridgeCommand): Promise<WorkBrowserBridgeResult> {
  switch (message.command) {
    case 'list_tabs': {
      const tabs = listWorkBrowserTabs(message.projectId).map(publicTab);
      return { ok: true, data: { tabs } };
    }
    case 'open_tab': {
      host.notifyRenderer('work-browser-agent-open-tab', {
        projectId: message.projectId,
        url: message.url,
        activate: message.activate !== false,
      });
      return { ok: true, data: { accepted: true } };
    }
    case 'focus_tab': {
      host.notifyRenderer('work-browser-agent-focus-tab', {
        projectId: message.projectId,
        tabId: message.tabId,
      });
      return { ok: true, data: { accepted: true } };
    }
    case 'navigate': {
      const resolved = resolveTabWebContents(message.projectId, message.tabId);
      if (resolved === 'no_tab') {
        return {
          ok: false,
          error: 'No work browser tab is registered for this project',
          code: WORK_BROWSER_BRIDGE_ERROR.NO_TAB,
        };
      }
      if (resolved === 'stale_webcontents') {
        return {
          ok: false,
          error: 'Work browser tab webContents is no longer available',
          code: WORK_BROWSER_BRIDGE_ERROR.STALE_WEBCONTENTS,
        };
      }
      await resolved.loadURL(message.url);
      return { ok: true, data: { url: message.url } };
    }
    case 'screenshot': {
      const resolved = resolveTabWebContents(message.projectId, message.tabId);
      if (resolved === 'no_tab') {
        return {
          ok: false,
          error: 'No work browser tab is registered for this project',
          code: WORK_BROWSER_BRIDGE_ERROR.NO_TAB,
        };
      }
      if (resolved === 'stale_webcontents') {
        return {
          ok: false,
          error: 'Work browser tab webContents is no longer available',
          code: WORK_BROWSER_BRIDGE_ERROR.STALE_WEBCONTENTS,
        };
      }
      const annotate = message.annotate === true;
      if (annotate) {
        await buildWorkBrowserSnapshot(resolved, { interactive: true, maxNodes: 200 });
        await showRefAnnotationOverlay(resolved);
      }
      try {
        const image = await resolved.capturePage();
        return { ok: true, data: { mimeType: 'image/png', dataUrl: image.toDataURL(), annotated: annotate } };
      } finally {
        if (annotate) await hideRefAnnotationOverlay(resolved);
      }
    }
    case 'snapshot': {
      const resolved = resolveTabWebContents(message.projectId, message.tabId);
      if (resolved === 'no_tab') {
        return {
          ok: false,
          error: 'No work browser tab is registered for this project',
          code: WORK_BROWSER_BRIDGE_ERROR.NO_TAB,
        };
      }
      if (resolved === 'stale_webcontents') {
        return {
          ok: false,
          error: 'Work browser tab webContents is no longer available',
          code: WORK_BROWSER_BRIDGE_ERROR.STALE_WEBCONTENTS,
        };
      }
      const snapshot = await buildWorkBrowserSnapshot(resolved, {
        interactive: message.interactive,
        selector: message.selector,
      });
      const data: Record<string, unknown> = { ...snapshot };
      if (message.previousTree !== undefined) {
        data.diff = computeSnapshotDiff(message.previousTree, snapshot.tree);
      }
      return { ok: true, data };
    }
    case 'click': {
      const resolved = resolveTabWebContents(message.projectId, message.tabId);
      if (resolved === 'no_tab') {
        return {
          ok: false,
          error: 'No work browser tab is registered for this project',
          code: WORK_BROWSER_BRIDGE_ERROR.NO_TAB,
        };
      }
      if (resolved === 'stale_webcontents') {
        return {
          ok: false,
          error: 'Work browser tab webContents is no longer available',
          code: WORK_BROWSER_BRIDGE_ERROR.STALE_WEBCONTENTS,
        };
      }
      markGuestProtection(resolved, 'dirty');
      await actOnWorkBrowserRef(resolved, message.ref);
      return { ok: true, data: { clicked: message.ref } };
    }
    case 'type': {
      const resolved = resolveTabWebContents(message.projectId, message.tabId);
      if (resolved === 'no_tab') {
        return {
          ok: false,
          error: 'No work browser tab is registered for this project',
          code: WORK_BROWSER_BRIDGE_ERROR.NO_TAB,
        };
      }
      if (resolved === 'stale_webcontents') {
        return {
          ok: false,
          error: 'Work browser tab webContents is no longer available',
          code: WORK_BROWSER_BRIDGE_ERROR.STALE_WEBCONTENTS,
        };
      }
      markGuestProtection(resolved, 'dirty');
      await actOnWorkBrowserRef(resolved, message.ref, message.text, message.submit);
      return { ok: true, data: { typed: message.ref } };
    }
    case 'list_page_tools': {
      const resolved = resolveTabWebContents(message.projectId, message.tabId);
      if (resolved === 'no_tab') {
        return {
          ok: false,
          error: 'No work browser tab is registered for this project',
          code: WORK_BROWSER_BRIDGE_ERROR.NO_TAB,
        };
      }
      if (resolved === 'stale_webcontents') {
        return {
          ok: false,
          error: 'Work browser tab webContents is no longer available',
          code: WORK_BROWSER_BRIDGE_ERROR.STALE_WEBCONTENTS,
        };
      }
      const tools = await listWebMcpTools(resolved);
      return { ok: true, data: tools };
    }
    case 'call_page_tool': {
      if (SENSITIVE_WEBMCP_PATTERN.test(message.name) && message.confirm !== true) {
        return {
          ok: false,
          error: 'This WebMCP tool may mutate production state. Retry with confirm=true after user approval.',
          code: WORK_BROWSER_BRIDGE_ERROR.WEBMCP_CONFIRM_REQUIRED,
        };
      }
      const resolved = resolveTabWebContents(message.projectId, message.tabId);
      if (resolved === 'no_tab') {
        return {
          ok: false,
          error: 'No work browser tab is registered for this project',
          code: WORK_BROWSER_BRIDGE_ERROR.NO_TAB,
        };
      }
      if (resolved === 'stale_webcontents') {
        return {
          ok: false,
          error: 'Work browser tab webContents is no longer available',
          code: WORK_BROWSER_BRIDGE_ERROR.STALE_WEBCONTENTS,
        };
      }
      markGuestProtection(resolved, 'dirty');
      const result = await callWebMcpTool(resolved, message.name, message.arguments ?? {});
      return { ok: true, data: result };
    }
    default:
      return { ok: false, error: 'Unknown command', code: 'unknown_command' };
  }
}

export async function executeWorkBrowserCommand(host: WorkBrowserHost, message: WorkBrowserBridgeCommand): Promise<WorkBrowserBridgeResult> {
  const started = Date.now();
  try {
    const result = await runWorkBrowserCommand(host, message);
    if (result.ok) notifyAgentActivity(host, message);
    return result;
  } catch (error) {
    const messageText = error instanceof Error ? error.message : String(error);
    const recoverable = (
      [WORK_BROWSER_BRIDGE_ERROR.STALE_REF, WORK_BROWSER_BRIDGE_ERROR.TARGET_NOT_EDITABLE, WORK_BROWSER_BRIDGE_ERROR.TARGET_DISABLED] as const
    ).find((code) => messageText.includes(`${code}:`) || messageText === code);
    return { ok: false, error: messageText, code: recoverable ?? WORK_BROWSER_BRIDGE_ERROR.EXECUTION_FAILED };
  } finally {
    const ms = Date.now() - started;
    const details = { projectId: message.projectId, command: message.command, ms };
    workBrowserCommandLogger?.('work-browser-command', details);
    console.info(JSON.stringify({ scope: 'work-browser.bridge', ...details }));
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
      const body = await readJsonBody(req, 256_000);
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
  return { host, port, token, close: () => server.close() };
}

export function createWorkBrowserHost(getWindows: () => BrowserWindow[]): WorkBrowserHost {
  return {
    notifyRenderer(channel, payload) {
      for (const win of getWindows()) {
        if (win.isDestroyed()) continue;
        win.webContents.send(channel, payload);
      }
    },
  };
}
