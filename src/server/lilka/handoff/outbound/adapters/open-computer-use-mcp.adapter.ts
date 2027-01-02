import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { Inject, Injectable, type OnApplicationShutdown, Optional } from '@nestjs/common';
import { McpConnectionContract } from '@/server/lilka/mcps/domain/contracts/mcp-connection.contract';
import { QueryMcpByIdUseCase } from '@/server/lilka/mcps/domain/use-cases/query-mcp-by-id.use-case';
import { lazyModule } from '@/server/shared/helpers/lazy-module.helper';
import type { UUID } from '@/server/shared/types/uuid';
import {
  type DesktopActionResult,
  type DesktopAppInfo,
  type DesktopAppState,
  type DesktopAxElement,
  type DesktopBounds,
  type DesktopControlCallOptions,
  DesktopControlPort,
  type DesktopControlRuntimeConfig,
  type DesktopHealthProbe,
  type DesktopWindowInfo,
} from '../../domain/contracts/desktop-control.port';

const execFileAsync = promisify(execFile);

export const OPEN_COMPUTER_USE_OPTIONS = Symbol('OPEN_COMPUTER_USE_OPTIONS');

const DEFAULT_ACTION_TIMEOUT_MS = 15_000;
const DEFAULT_STATE_TIMEOUT_MS = 20_000;
const CONNECT_TIMEOUT_MS = 15_000;

const AX_LINE_PATTERN =
  /^(?:\[(?<id>[^\]]+)\]\s+)?(?<role>AX[A-Za-z0-9_]+|[A-Za-z]+)\s+"(?<label>[^"]*)"(?:\s+\(x=(?<x>-?\d+(?:\.\d+)?),\s*y=(?<y>-?\d+(?:\.\d+)?),\s*w=(?<w>\d+(?:\.\d+)?),\s*h=(?<h>\d+(?:\.\d+)?)\))?/;

const loadMcpSdk = lazyModule(async () => {
  const [clientMod, stdioMod] = await Promise.all([import('@modelcontextprotocol/sdk/client/index.js'), import('@modelcontextprotocol/sdk/client/stdio.js')]);
  return {
    clientCtor: clientMod.Client,
    stdioTransportCtor: stdioMod.StdioClientTransport,
    getDefaultEnvironment: stdioMod.getDefaultEnvironment,
  };
});

export interface ManagedMcpClientHandle {
  readonly pid: number | null;
  callTool(
    params: { name: string; arguments?: Record<string, unknown> },
    options?: { signal?: AbortSignal },
  ): Promise<{
    content?: unknown;
    structuredContent?: unknown;
    isError?: unknown;
  }>;
  listTools(): Promise<{ tools?: Array<{ name: string }> }>;
  close(): Promise<void>;
  setOnClose?(handler: () => void): void;
}

export abstract class OpenComputerUseAdapterOptions {
  readonly defaultActionTimeoutMs?: number;
  readonly defaultStateTimeoutMs?: number;
  readonly managedClientFactory?: (command: string, args: string[]) => Promise<ManagedMcpClientHandle>;
  readonly detectOcuCommand?: () => Promise<{
    command: string;
    args: string[];
  }>;
}

function createAbortError(message: string): Error {
  const error = new Error(message);
  error.name = 'AbortError';
  return error;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function optionalString(obj: Record<string, unknown>, ...keys: string[]): string | undefined {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === 'string') return val;
  }
  return undefined;
}

function optionalStringOrNumber(obj: Record<string, unknown>, ...keys: string[]): string | number | undefined {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === 'string' || typeof val === 'number') return val;
  }
  return undefined;
}

const OCU_SUBCOMMANDS = new Set([
  'mcp',
  'js',
  'repl',
  'config',
  'capabilities',
  'doctor',
  'locked-use',
  'list-apps',
  'snapshot',
  'call',
  'turn-ended',
  'help',
  'version',
]);

function embeddedComputerUseFilename(): string {
  return process.platform === 'win32' ? 'lilka-computer-use.exe' : 'lilka-computer-use';
}

function resolveEmbeddedComputerUsePath(): string | null {
  const configured = process.env.LILKA_COMPUTER_USE_PATH?.trim();
  if (configured && existsSync(configured)) return configured;

  const filename = embeddedComputerUseFilename();
  const candidates = [path.resolve(__dirname, '../native', filename), path.resolve(process.cwd(), 'output/native/computer-use', filename)];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

function isEmbeddedComputerUseBinary(command: string): boolean {
  const base = command.split(/[\\/]/).pop()?.toLowerCase() ?? '';
  return base === 'lilka-computer-use' || base === 'lilka-computer-use.exe';
}

export function buildManagedStdioEnv(command: string, baseEnv: Record<string, string>): Record<string, string> {
  if (!isEmbeddedComputerUseBinary(command)) return baseEnv;
  // Run in-process under Lilka's own TCC attribution instead of looking up or
  // proxying through an external "Open Computer Use.app" daemon.
  return {
    ...baseEnv,
    OPEN_COMPUTER_USE_DISABLE_APP_AGENT_PROXY: process.env.OPEN_COMPUTER_USE_DISABLE_APP_AGENT_PROXY ?? '1',
  };
}

function ensureMcpSubcommand(command: string, args: string[]): { command: string; args: string[] } {
  const base = command.split(/[\\/]/).pop()?.toLowerCase() ?? '';
  const hasSubcommand = args.some((arg) => OCU_SUBCOMMANDS.has(arg));
  if (hasSubcommand) return { command, args };
  const invokesOcu =
    isEmbeddedComputerUseBinary(command) ||
    base === 'ocu' ||
    base === 'open-computer-use' ||
    base === 'open-computer-use.exe' ||
    base === 'opencomputeruse' ||
    args.some((arg) => arg === 'open-computer-use' || arg.startsWith('open-computer-use@'));
  return invokesOcu ? { command, args: [...args, 'mcp'] } : { command, args };
}

function parseCommandOverride(override: string): {
  command: string;
  args: string[];
} {
  const [command, ...args] = override.trim().split(/\s+/).filter(Boolean);
  if (!command) return { command: 'bunx', args: ['open-computer-use', 'mcp'] };
  return ensureMcpSubcommand(command, args);
}

async function resolveBinaryInPath(name: string): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync('which', [name], { timeout: 2_000 });
    const resolved = stdout.trim().split(/\r?\n/)[0]?.trim();
    return resolved || null;
  } catch {
    return null;
  }
}

async function defaultDetectOcuCommand(): Promise<{
  command: string;
  args: string[];
}> {
  const embedded = resolveEmbeddedComputerUsePath();
  if (embedded) return { command: embedded, args: ['mcp'] };
  const ocuPath = (await resolveBinaryInPath('ocu')) ?? (await resolveBinaryInPath('open-computer-use'));
  if (ocuPath) return { command: ocuPath, args: ['mcp'] };
  const bunxPath = await resolveBinaryInPath('bunx');
  if (bunxPath) return { command: bunxPath, args: ['open-computer-use', 'mcp'] };
  return { command: 'npx', args: ['-y', 'open-computer-use', 'mcp'] };
}

function extractTextFromMcpPayload(payload: unknown): string {
  if (typeof payload === 'string') return payload;
  if (!payload || typeof payload !== 'object') return '';
  if (Array.isArray(payload)) {
    return payload
      .map((part) => (typeof part === 'string' ? part : (optionalString(asRecord(part) ?? {}, 'text') ?? '')))
      .filter(Boolean)
      .join('\n');
  }
  const obj = asRecord(payload);
  if (!obj) return '';
  if (typeof obj.text === 'string') return obj.text;
  return obj.content !== undefined ? extractTextFromMcpPayload(obj.content) : JSON.stringify(payload);
}

function collectContentBlocks(payload: unknown): unknown[] {
  if (Array.isArray(payload)) return payload;
  const obj = asRecord(payload);
  return obj && Array.isArray(obj.content) ? obj.content : [];
}

function extractImageFromMcpPayload(payload: unknown): { base64: string; mimeType: string } | null {
  for (const block of collectContentBlocks(payload)) {
    const item = asRecord(block);
    if (item?.type === 'image' && typeof item.data === 'string' && item.data.length > 0) {
      return {
        base64: item.data,
        mimeType: typeof item.mimeType === 'string' ? item.mimeType : 'image/png',
      };
    }
  }
  return null;
}

function tryParseJson(raw: string): unknown {
  const trimmed = raw.trim();
  if (!trimmed || (!trimmed.startsWith('{') && !trimmed.startsWith('['))) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    return null;
  }
}

function parseBounds(value: unknown): DesktopBounds | undefined {
  const obj = asRecord(value);
  if (!obj) return undefined;
  const x = Number(obj.x);
  const y = Number(obj.y);
  const width = Number(obj.width ?? obj.w);
  const height = Number(obj.height ?? obj.h);
  return [x, y, width, height].every((n) => Number.isFinite(n)) ? { x, y, width, height } : undefined;
}

function extractElementLabels(obj: Record<string, unknown>): Partial<DesktopAxElement> {
  const title = optionalString(obj, 'title', 'name');
  const label = optionalString(obj, 'label') ?? title ?? optionalString(obj, 'value', 'description', 'identifier');
  return { ...(title ? { title } : {}), ...(label ? { label } : {}) };
}

function extractOptionalElementMeta(obj: Record<string, unknown>): Partial<DesktopAxElement> {
  const value = optionalString(obj, 'value');
  const description = optionalString(obj, 'description');
  const bounds = parseBounds(obj.bounds ?? obj.frame ?? obj.rect ?? obj);
  return {
    ...extractElementLabels(obj),
    ...(value ? { value } : {}),
    ...(description ? { description } : {}),
    ...(bounds ? { bounds } : {}),
  };
}

function normalizeElement(raw: unknown, fallbackIndex: number): DesktopAxElement | null {
  const obj = asRecord(raw);
  if (!obj) return null;
  const id = String(optionalStringOrNumber(obj, 'index', 'id', 'element_id', 'elementId', 'ref') ?? `el_${fallbackIndex}`);
  const role = optionalString(obj, 'role', 'type') ?? 'AXUnknown';
  return {
    id,
    role,
    ...extractOptionalElementMeta(obj),
    ...(typeof obj.enabled === 'boolean' ? { enabled: obj.enabled } : {}),
    ...(typeof obj.focused === 'boolean' ? { focused: obj.focused } : {}),
  };
}

function parseBoundsFromRegexGroups(groups: Record<string, string | undefined>): DesktopBounds | undefined {
  const { x, y, w, h } = groups;
  if (x === undefined || y === undefined || w === undefined || h === undefined) return undefined;
  return { x: Number(x), y: Number(y), width: Number(w), height: Number(h) };
}

const OCU_TREE_LINE_PATTERN = /^(?<index>\d+)\s+(?<body>.+)$/;
const OCU_APP_HEADER_PATTERN = /^App=(?<bundleId>[^\s(]+)/m;
const OCU_WINDOW_HEADER_PATTERN = /^Window:\s+"(?<title>[^"]*)",\s+App:\s+(?<app>[^.\n]+)/m;

function parseOcuTreeLine(trimmed: string): DesktopAxElement | null {
  const match = OCU_TREE_LINE_PATTERN.exec(trimmed);
  if (!match?.groups) return null;
  const cleaned = match.groups.body.replace(/,?\s*Secondary Actions:.*$/i, '').trim();
  const [role, ...labelParts] = cleaned.split(/\s+/);
  const label = labelParts.join(' ').trim();
  return {
    id: match.groups.index,
    role: role || 'AXUnknown',
    ...(label ? { title: label, label } : {}),
  };
}

function parseElementsFromTextLines(rawText: string): DesktopAxElement[] {
  const elements: DesktopAxElement[] = [];
  for (const line of rawText.split(/\r?\n/)) {
    const trimmed = line.trim();
    const match = AX_LINE_PATTERN.exec(trimmed);
    if (match?.groups) {
      const bounds = parseBoundsFromRegexGroups(match.groups);
      elements.push({
        id: match.groups.id?.trim() || `el_${elements.length}`,
        role: match.groups.role,
        title: match.groups.label,
        label: match.groups.label,
        ...(bounds ? { bounds } : {}),
      });
      continue;
    }
    const treeElement = parseOcuTreeLine(trimmed);
    if (treeElement) elements.push(treeElement);
  }
  return elements;
}

function extractArrayField(raw: unknown, text: string, ...keys: string[]): unknown[] {
  const rawObj = asRecord(raw);
  for (const key of keys) {
    if (rawObj && Array.isArray(rawObj[key])) return rawObj[key] as unknown[];
  }
  const parsed = tryParseJson(text);
  if (Array.isArray(parsed)) return parsed;
  const parsedObj = asRecord(parsed);
  for (const key of keys) {
    if (parsedObj && Array.isArray(parsedObj[key])) return parsedObj[key] as unknown[];
  }
  return [];
}

function normalizeAppEntry(entry: unknown): DesktopAppInfo | null {
  if (typeof entry === 'string') return { name: entry };
  const obj = asRecord(entry);
  if (!obj) return null;
  const name = (optionalString(obj, 'name', 'app', 'title') ?? '').trim();
  if (!name) return null;
  return {
    name,
    bundleId: optionalString(obj, 'bundleId', 'bundle_id') ?? null,
    pid: typeof obj.pid === 'number' ? obj.pid : null,
    active: typeof obj.active === 'boolean' ? obj.active : undefined,
  };
}

const OCU_APP_LINE_PATTERN = /^(?<name>.+?)\s+[—-]\s+(?<bundleId>[A-Za-z0-9._-]+)(?:\s+\[(?<flags>[^\]]+)\])?$/;

function parseAppTextLine(rawLine: string): DesktopAppInfo | null {
  const cleaned = rawLine.replace(/^[-*•]\s*/, '').trim();
  if (!cleaned) return null;
  const match = OCU_APP_LINE_PATTERN.exec(cleaned);
  if (!match?.groups) return { name: cleaned };
  const flags = (match.groups.flags ?? '').toLowerCase();
  return {
    name: match.groups.name.trim(),
    bundleId: match.groups.bundleId.trim(),
    active: flags.includes('frontmost') || undefined,
  };
}

function parseAppsResponse(raw: unknown): DesktopAppInfo[] {
  const text = extractTextFromMcpPayload(raw);
  const list = extractArrayField(raw, text, 'apps');
  if (list.length > 0) {
    return list.map(normalizeAppEntry).filter((item): item is DesktopAppInfo => item !== null);
  }
  return text
    .split(/\r?\n/)
    .map(parseAppTextLine)
    .filter((item): item is DesktopAppInfo => item !== null);
}

function normalizeWindowEntry(entry: unknown): DesktopWindowInfo | null {
  const obj = asRecord(entry);
  if (!obj) return null;
  const id = optionalStringOrNumber(obj, 'id', 'window_id');
  const title = (optionalString(obj, 'title', 'name') ?? '').trim() || 'Untitled Window';
  const app = optionalString(obj, 'app');
  const bounds = parseBounds(obj.bounds ?? obj.frame);
  return {
    ...(id !== undefined ? { id } : {}),
    title,
    ...(app ? { app } : {}),
    ...(bounds ? { bounds } : {}),
    ...(typeof obj.focused === 'boolean' ? { focused: obj.focused } : {}),
  };
}

function parseWindowsResponse(raw: unknown): DesktopWindowInfo[] {
  const text = extractTextFromMcpPayload(raw);
  return extractArrayField(raw, text, 'windows')
    .map(normalizeWindowEntry)
    .filter((item): item is DesktopWindowInfo => item !== null);
}

function parseElementsResponse(raw: unknown): DesktopAxElement[] {
  const text = extractTextFromMcpPayload(raw);
  const list = extractArrayField(raw, text, 'matches', 'elements', 'nodes');
  if (list.length > 0) {
    return list.map((item, idx) => normalizeElement(item, idx)).filter((item): item is DesktopAxElement => item !== null);
  }
  return parseElementsFromTextLines(text);
}

function optionalDimensions(parsedObj: Record<string, unknown>): {
  width?: number;
  height?: number;
} {
  return {
    ...(typeof parsedObj.width === 'number' ? { width: parsedObj.width } : {}),
    ...(typeof parsedObj.height === 'number' ? { height: parsedObj.height } : {}),
  };
}

function extractStateScreenshot(raw: unknown, parsedObj: Record<string, unknown>): { screenshotBase64: string | null; screenshotMimeType: string | null } {
  const image = extractImageFromMcpPayload(raw);
  const screenshotBase64 = image?.base64 ?? optionalString(parsedObj, 'screenshotBase64') ?? null;
  return {
    screenshotBase64,
    screenshotMimeType: image?.mimeType ?? (screenshotBase64 ? 'image/png' : null),
  };
}

function buildAppStateFromRaw(raw: unknown, requestedApp?: string): DesktopAppState {
  const rawText = extractTextFromMcpPayload(raw);
  const parsedObj = asRecord(tryParseJson(rawText)) ?? {};
  const appHeader = OCU_APP_HEADER_PATTERN.exec(rawText);
  const winHeader = OCU_WINDOW_HEADER_PATTERN.exec(rawText);

  return {
    app: optionalString(parsedObj, 'app') ?? winHeader?.groups?.app?.trim() ?? requestedApp,
    bundleId: optionalString(parsedObj, 'bundleId', 'bundle_id') ?? appHeader?.groups?.bundleId?.trim() ?? null,
    windowTitle: optionalString(parsedObj, 'windowTitle', 'window_title') ?? winHeader?.groups?.title ?? null,
    elements: parseElementsResponse(raw),
    rawText,
    ...extractStateScreenshot(raw, parsedObj),
    ...optionalDimensions(parsedObj),
  };
}

function mapScrollDirectionAndPages(deltaX?: number, deltaY?: number): { direction: 'up' | 'down' | 'left' | 'right'; pages: number } {
  const dx = deltaX ?? 0;
  const dy = deltaY ?? 0;
  if (Math.abs(dx) > Math.abs(dy)) {
    const pages = Math.max(0.25, Math.min(10, Math.round((Math.abs(dx) / 240) * 100) / 100 || 1));
    return { direction: dx < 0 ? 'left' : 'right', pages };
  }
  const pages = Math.max(0.25, Math.min(10, Math.round((Math.abs(dy) / 240) * 100) / 100 || 1));
  return { direction: dy < 0 ? 'up' : 'down', pages };
}

function mapSelectTextMode(cursorMode?: 'select' | 'before' | 'after'): 'text' | 'cursor_before' | 'cursor_after' | undefined {
  if (cursorMode === 'before') return 'cursor_before';
  if (cursorMode === 'after') return 'cursor_after';
  return cursorMode === 'select' ? 'text' : undefined;
}

function formatKeyWithModifiers(key: string, modifiers?: string[]): string {
  if (!modifiers?.length) return key;
  const prefix = modifiers.map((mod) => mod.trim()).filter(Boolean);
  return prefix.length > 0 ? `${prefix.join('+')}+${key}` : key;
}

function assignDefined(target: Record<string, unknown>, pairs: ReadonlyArray<readonly [string, unknown]>): Record<string, unknown> {
  for (const [key, value] of pairs) {
    if (value !== undefined) target[key] = value;
  }
  return target;
}

@Injectable()
export class OpenComputerUseMcpAdapter extends DesktopControlPort implements OnApplicationShutdown {
  private runtimeConfig: DesktopControlRuntimeConfig = {
    mcpServerId: null,
    mcpCommandOverride: null,
  };
  private managedHandle: ManagedMcpClientHandle | null = null;
  private managedConnectPromise: Promise<ManagedMcpClientHandle> | null = null;
  private managedTools: string[] = [];
  private disposed = false;

  constructor(
    @Optional() @Inject(McpConnectionContract) private readonly mcpConnection?: McpConnectionContract,
    @Optional() @Inject(QueryMcpByIdUseCase) private readonly queryMcpById?: QueryMcpByIdUseCase,
    @Optional() @Inject(OPEN_COMPUTER_USE_OPTIONS) private readonly options?: OpenComputerUseAdapterOptions,
  ) {
    super();
  }

  configure(config: DesktopControlRuntimeConfig): void {
    const commandChanged = (config.mcpCommandOverride ?? null) !== (this.runtimeConfig.mcpCommandOverride ?? null);
    this.runtimeConfig = {
      mcpServerId: config.mcpServerId ?? null,
      mcpCommandOverride: config.mcpCommandOverride ?? null,
    };
    if (commandChanged && this.managedHandle) {
      void this.closeManagedHandle();
    }
  }

  getManagedServerPid(): number | null {
    return this.managedHandle?.pid ?? null;
  }

  async listApps(options?: DesktopControlCallOptions): Promise<DesktopAppInfo[]> {
    const raw = await this.invokeTool('list_apps', {}, this.actionTimeout(options), options?.signal);
    return parseAppsResponse(raw);
  }

  async listWindows(params?: { app?: string }, options?: DesktopControlCallOptions): Promise<DesktopWindowInfo[]> {
    const args = assignDefined({}, [['app', params?.app]]);
    const raw = await this.invokeTool('list_windows', args, this.actionTimeout(options), options?.signal);
    return parseWindowsResponse(raw);
  }

  async query(
    params: {
      app?: string;
      windowId?: string | number;
      text?: string;
      role?: string;
      limit?: number;
    },
    options?: DesktopControlCallOptions,
  ): Promise<DesktopAxElement[]> {
    const args = assignDefined({}, [
      ['app', params.app],
      ['window_id', params.windowId],
      ['text', params.text],
      ['role', params.role],
      ['limit', params.limit],
    ]);
    const raw = await this.invokeTool('query', args, this.actionTimeout(options), options?.signal);
    return parseElementsResponse(raw);
  }

  async getAppState(
    params?: {
      app?: string;
      windowId?: string | number;
      includeScreenshot?: boolean;
    },
    options?: DesktopControlCallOptions,
  ): Promise<DesktopAppState> {
    const args = this.buildAppStateArgs(params);
    const timeoutMs = this.stateTimeout(options);
    const raw = await this.invokeTool('get_app_state', args, timeoutMs, options?.signal);
    return buildAppStateFromRaw(raw, params?.app);
  }

  private buildAppStateArgs(params?: { app?: string; windowId?: string | number; includeScreenshot?: boolean }): Record<string, unknown> {
    return assignDefined({}, [
      ['app', params?.app],
      ['window_id', params?.windowId],
      ['include_screenshot', params?.includeScreenshot],
    ]);
  }

  private stateTimeout(options?: DesktopControlCallOptions): number {
    return options?.timeoutMs ?? this.options?.defaultStateTimeoutMs ?? DEFAULT_STATE_TIMEOUT_MS;
  }

  click(
    params: {
      elementId?: string;
      x?: number;
      y?: number;
      app?: string;
      windowId?: string | number;
      clicks?: number;
      button?: 'left' | 'right';
    },
    options?: DesktopControlCallOptions,
  ): Promise<DesktopActionResult> {
    const args = assignDefined({}, [
      ['element_index', params.elementId],
      ['x', params.x],
      ['y', params.y],
      ['app', params.app],
      ['click_count', params.clicks],
      ['mouse_button', params.button],
    ]);
    return this.invokeActionTool('click', args, options);
  }

  performSecondaryAction(
    params: {
      elementId?: string;
      x?: number;
      y?: number;
      app?: string;
      windowId?: string | number;
      action?: string;
    },
    options?: DesktopControlCallOptions,
  ): Promise<DesktopActionResult> {
    const args = assignDefined({}, [
      ['element_index', params.elementId],
      ['app', params.app],
      ['action', params.action ?? 'AXShowMenu'],
    ]);
    return this.invokeActionTool('perform_secondary_action', args, options);
  }

  scroll(
    params: {
      elementId?: string;
      x?: number;
      y?: number;
      deltaX?: number;
      deltaY?: number;
      app?: string;
    },
    options?: DesktopControlCallOptions,
  ): Promise<DesktopActionResult> {
    const { direction, pages } = mapScrollDirectionAndPages(params.deltaX, params.deltaY);
    const args = assignDefined({}, [
      ['element_index', params.elementId],
      ['x', params.x],
      ['y', params.y],
      ['direction', direction],
      ['pages', pages],
      ['app', params.app],
    ]);
    return this.invokeActionTool('scroll', args, options);
  }

  drag(
    params: {
      startX: number;
      startY: number;
      endX: number;
      endY: number;
      app?: string;
    },
    options?: DesktopControlCallOptions,
  ): Promise<DesktopActionResult> {
    const args = assignDefined({}, [
      ['from_x', params.startX],
      ['from_y', params.startY],
      ['to_x', params.endX],
      ['to_y', params.endY],
      ['app', params.app],
    ]);
    return this.invokeActionTool('drag', args, options);
  }

  typeText(params: { text: string; app?: string; elementId?: string }, options?: DesktopControlCallOptions): Promise<DesktopActionResult> {
    const args = assignDefined({}, [
      ['text', params.text],
      ['app', params.app],
    ]);
    return this.invokeActionTool('type_text', args, options);
  }

  pressKey(params: { key: string; modifiers?: string[]; app?: string }, options?: DesktopControlCallOptions): Promise<DesktopActionResult> {
    const args = assignDefined({}, [
      ['key', formatKeyWithModifiers(params.key, params.modifiers)],
      ['app', params.app],
    ]);
    return this.invokeActionTool('press_key', args, options);
  }

  setValue(params: { elementId?: string; text: string; app?: string }, options?: DesktopControlCallOptions): Promise<DesktopActionResult> {
    const args = assignDefined({}, [
      ['value', params.text],
      ['element_index', params.elementId],
      ['app', params.app],
    ]);
    return this.invokeActionTool('set_value', args, options);
  }

  selectText(
    params: {
      elementId?: string;
      text?: string;
      cursorMode?: 'select' | 'before' | 'after';
      app?: string;
    },
    options?: DesktopControlCallOptions,
  ): Promise<DesktopActionResult> {
    const args = assignDefined({}, [
      ['element_index', params.elementId],
      ['text', params.text],
      ['selection', mapSelectTextMode(params.cursorMode)],
      ['app', params.app],
    ]);
    return this.invokeActionTool('select_text', args, options);
  }

  async probeHealth(options?: DesktopControlCallOptions): Promise<DesktopHealthProbe> {
    const mode = this.shouldUseRegisteredMcp() ? 'registered_mcp' : 'managed_stdio';
    try {
      const tools = await this.discoverProbeTools(mode);
      const apps = await this.listApps(options);
      const probeTarget = apps.find((app) => app.active) ?? apps[0];
      if (probeTarget) {
        await this.verifyAccessibilityPermission(probeTarget.name, options);
      }
      return {
        ok: true,
        mode,
        pid: this.getManagedServerPid(),
        appCount: apps.length,
        tools,
      };
    } catch (error) {
      return {
        ok: false,
        mode,
        pid: this.getManagedServerPid(),
        appCount: 0,
        tools: this.managedTools,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  private async verifyAccessibilityPermission(appName: string, options?: DesktopControlCallOptions): Promise<void> {
    try {
      await this.getAppState({ app: appName, includeScreenshot: false }, { ...options, timeoutMs: options?.timeoutMs ?? 6_000 });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (/accessibility|permission|screen\s*recording|not\s*authorized|tcc/i.test(message)) {
        throw error;
      }
    }
  }

  async dispose(): Promise<void> {
    this.disposed = true;
    await this.closeManagedHandle();
  }

  async onApplicationShutdown(): Promise<void> {
    await this.dispose();
  }

  private async discoverProbeTools(mode: 'registered_mcp' | 'managed_stdio'): Promise<string[]> {
    if (mode === 'registered_mcp') return this.ensureRegisteredMcpConnected();
    const handle = await this.ensureManagedHandle();
    const listed = await handle.listTools();
    this.managedTools = (listed.tools ?? []).map((tool) => tool.name);
    return this.managedTools;
  }

  private actionTimeout(options?: DesktopControlCallOptions): number {
    return options?.timeoutMs ?? this.options?.defaultActionTimeoutMs ?? DEFAULT_ACTION_TIMEOUT_MS;
  }

  private shouldUseRegisteredMcp(): boolean {
    return Boolean(this.runtimeConfig.mcpServerId && this.mcpConnection);
  }

  private async invokeActionTool(toolName: string, args: Record<string, unknown>, options?: DesktopControlCallOptions): Promise<DesktopActionResult> {
    try {
      const raw = await this.invokeTool(toolName, args, this.actionTimeout(options), options?.signal);
      return { ok: true, rawText: extractTextFromMcpPayload(raw), data: raw };
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') throw error;
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  private async invokeTool(toolName: string, args: Record<string, unknown>, timeoutMs: number, externalSignal?: AbortSignal): Promise<unknown> {
    if (externalSignal?.aborted) throw createAbortError(`Desktop tool "${toolName}" aborted before execution.`);

    const controller = new AbortController();
    const onExternalAbort = () => controller.abort(externalSignal?.reason ?? createAbortError(`Desktop tool "${toolName}" aborted.`));
    externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort(new Error(`Desktop tool "${toolName}" timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    try {
      const execution = this.shouldUseRegisteredMcp()
        ? this.invokeRegisteredMcpTool(toolName, args, controller.signal)
        : this.invokeManagedTool(toolName, args, controller.signal);

      const abortPromise = new Promise<never>((_, reject) => {
        const rejectAborted = () =>
          reject(timedOut ? new Error(`Desktop tool "${toolName}" timed out after ${timeoutMs}ms`) : createAbortError(`Desktop tool "${toolName}" aborted.`));
        if (controller.signal.aborted) rejectAborted();
        else
          controller.signal.addEventListener('abort', rejectAborted, {
            once: true,
          });
      });

      return await Promise.race([execution, abortPromise]);
    } finally {
      clearTimeout(timer);
      externalSignal?.removeEventListener('abort', onExternalAbort);
    }
  }

  private async ensureRegisteredMcpConnected(): Promise<string[]> {
    const mcpId = this.runtimeConfig.mcpServerId as UUID;
    if (!this.mcpConnection) throw new Error('Registered MCP connection adapter is unavailable.');
    if (this.mcpConnection.isConnected(mcpId)) return [];
    if (!this.queryMcpById) throw new Error(`MCP server "${mcpId}" is not connected and cannot be looked up.`);
    const entity = await this.queryMcpById.execute(mcpId);
    if (!entity) throw new Error(`Configured Handoff MCP server "${mcpId}" was not found.`);
    const discovered = await this.mcpConnection.connect(entity);
    return discovered.map((tool) => tool.sourceName);
  }

  private async invokeRegisteredMcpTool(toolName: string, args: Record<string, unknown>, signal: AbortSignal): Promise<unknown> {
    const mcpId = this.runtimeConfig.mcpServerId as UUID;
    if (!this.mcpConnection) throw new Error('Registered MCP connection adapter is unavailable.');
    await this.ensureRegisteredMcpConnected();
    return this.mcpConnection.callTool(mcpId, toolName, args, signal);
  }

  private async invokeManagedTool(toolName: string, args: Record<string, unknown>, signal: AbortSignal): Promise<unknown> {
    const handle = await this.ensureManagedHandle();
    const result = await handle.callTool({ name: toolName, arguments: args }, { signal });
    if (result.isError) {
      const detail = extractTextFromMcpPayload(result.content);
      throw new Error(detail ? `open-computer-use "${toolName}" error: ${detail}` : `open-computer-use "${toolName}" reported an error.`);
    }
    return result.structuredContent ?? result.content;
  }

  private async ensureManagedHandle(): Promise<ManagedMcpClientHandle> {
    if (this.disposed) throw new Error('OpenComputerUseMcpAdapter has been disposed.');
    if (this.managedHandle) return this.managedHandle;
    if (!this.managedConnectPromise) {
      this.managedConnectPromise = this.connectManagedHandle().finally(() => {
        this.managedConnectPromise = null;
      });
    }
    return await this.managedConnectPromise;
  }

  private async connectManagedHandle(): Promise<ManagedMcpClientHandle> {
    const commandSpec = this.runtimeConfig.mcpCommandOverride
      ? parseCommandOverride(this.runtimeConfig.mcpCommandOverride)
      : await (this.options?.detectOcuCommand ?? defaultDetectOcuCommand)();

    const handle = this.options?.managedClientFactory
      ? await this.options.managedClientFactory(commandSpec.command, commandSpec.args)
      : await this.spawnRealStdioClient(commandSpec.command, commandSpec.args);

    handle.setOnClose?.(() => {
      if (this.managedHandle === handle) this.managedHandle = null;
    });

    this.managedHandle = handle;
    return handle;
  }

  private async spawnRealStdioClient(command: string, args: string[]): Promise<ManagedMcpClientHandle> {
    const { clientCtor: Client, stdioTransportCtor: StdioClientTransport, getDefaultEnvironment } = await loadMcpSdk();
    const transport = new StdioClientTransport({
      command,
      args,
      env: buildManagedStdioEnv(command, getDefaultEnvironment()),
      stderr: 'pipe',
    });
    const stderrChunks: string[] = [];
    transport.stderr?.on('data', (chunk: Buffer | string) => {
      if (stderrChunks.length < 16) stderrChunks.push(String(chunk));
    });
    const client = new Client({ name: 'lilka-handoff', version: '1.0.0' });

    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        client.connect(transport),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error(`Timed out connecting to open-computer-use (${command} ${args.join(' ')})`)), CONNECT_TIMEOUT_MS);
        }),
      ]);
    } catch (error) {
      await client.close().catch(() => {});
      const stderrSummary = stderrChunks.join('').trim().split(/\r?\n/).slice(-3).join(' | ');
      const baseMsg = error instanceof Error ? error.message : String(error);
      throw new Error(stderrSummary ? `${baseMsg} (${command} ${args.join(' ')}: ${stderrSummary})` : `${baseMsg} (${command} ${args.join(' ')})`);
    } finally {
      if (timer) clearTimeout(timer);
    }

    return {
      pid: transport.pid ?? null,
      callTool: async (params, callOpts) => {
        const res = await client.callTool(params, undefined, callOpts?.signal ? { signal: callOpts.signal } : undefined);
        return {
          content: res.content,
          structuredContent: 'structuredContent' in res ? res.structuredContent : undefined,
          isError: Boolean(res.isError),
        };
      },
      listTools: () => client.listTools(),
      close: () => client.close(),
      setOnClose: (handler) => {
        client.onclose = handler;
      },
    };
  }

  private async closeManagedHandle(): Promise<void> {
    const current = this.managedHandle;
    this.managedHandle = null;
    if (current) await current.close().catch(() => {});
  }
}
