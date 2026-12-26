import { readFile } from 'node:fs/promises';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { type WorkBrowserBridgeConfig, workBrowserBridgeConfigPath } from '@/server/lilka/tools/domain/contracts/work-browser-bridge-config';
import type { HandoffAction } from '@/shared/models/handoff.schema';
import type { DesktopActionResult } from '../../domain/contracts/desktop-control.port';
import type { HandoffActiveApp } from '../../domain/contracts/handoff-cognition.port';

const LILKA_BUNDLE_IDS = new Set(['com.lilka.desktop', 'com.lilka.app', 'app.lilka.desktop']);
const WORK_BROWSER_TIMEOUT_MS = 10_000;

export interface WorkBrowserShortcutOutcome {
  readonly handled: boolean;
  readonly result?: DesktopActionResult;
  readonly error?: string;
}

type BridgeResponse = { ok: true; data: unknown } | { ok: false; error: string; code?: string };
type BridgeCommandMapper = (action: HandoffAction, projectId: string) => Record<string, unknown> | null;

function mapClickCommand(action: HandoffAction, projectId: string): Record<string, unknown> | null {
  if (action.elementId) return { command: 'click', projectId, ref: action.elementId };
  if (typeof action.x === 'number' && typeof action.y === 'number') {
    return { command: 'mouse', projectId, action: 'click', x: action.x, y: action.y };
  }
  return null;
}

function mapTextCommand(action: HandoffAction, projectId: string): Record<string, unknown> | null {
  if (!action.text) return null;
  return {
    command: 'type',
    projectId,
    ...(action.elementId ? { ref: action.elementId } : {}),
    text: action.text,
    clearFirst: action.kind === 'set_value',
  };
}

function mapKeyCommand(action: HandoffAction, projectId: string): Record<string, unknown> | null {
  if (!action.key) return null;
  return {
    command: 'press_key',
    projectId,
    key: action.key,
    ...(action.modifiers?.length ? { modifiers: action.modifiers } : {}),
  };
}

const BRIDGE_COMMAND_MAPPERS = new Map<HandoffAction['kind'], BridgeCommandMapper>([
  ['click', mapClickCommand],
  ['type_text', mapTextCommand],
  ['set_value', mapTextCommand],
  ['press_key', mapKeyCommand],
  ['scroll', (action, projectId) => ({ command: 'scroll', projectId, deltaX: action.deltaX ?? 0, deltaY: action.deltaY ?? 0, wheel: true })],
  [
    'query',
    (action, projectId) => ({
      command: 'query_elements',
      projectId,
      ...(action.queryText ? { text: action.queryText } : {}),
      ...(action.queryRole ? { role: action.queryRole } : {}),
    }),
  ],
  ['get_app_state', (_action, projectId) => ({ command: 'snapshot', projectId, interactive: true })],
  [
    'work_browser_action',
    (action, projectId) =>
      action.queryText ? { command: 'navigate', projectId, url: action.queryText } : { command: 'snapshot', projectId, interactive: true },
  ],
]);

function parseBridgeOutcome(body: BridgeResponse): WorkBrowserShortcutOutcome {
  if (body.ok) {
    return {
      handled: true,
      result: {
        ok: true,
        data: body.data,
        rawText: typeof body.data === 'string' ? body.data : JSON.stringify(body.data),
      },
    };
  }
  if (body.code === 'bridge_unavailable' || body.code === 'no_active_tab') {
    return { handled: false, error: body.error };
  }
  return { handled: true, result: { ok: false, error: body.error || 'Work Browser action failed' } };
}

const OS_WINDOW_SHORTCUT_KEYS = new Set(['m', 'h', 'q']);

function isOsWindowShortcut(action: HandoffAction): boolean {
  if (action.kind !== 'press_key' || !action.key) return false;
  const mods = new Set((action.modifiers ?? []).map((m) => m.toLowerCase()));
  return (mods.has('command') || mods.has('cmd') || mods.has('meta')) && OS_WINDOW_SHORTCUT_KEYS.has(action.key.toLowerCase());
}

@Injectable()
export class WorkBrowserShortcutAdapter {
  constructor(@Optional() @Inject(ConfigService) private readonly config?: ConfigService) {}

  isLilkaWorkBrowserActive(activeApp?: HandoffActiveApp | null): boolean {
    if (!activeApp) return false;
    const bundle = activeApp.bundleId.trim().toLowerCase();
    const name = activeApp.appName.trim().toLowerCase();
    return LILKA_BUNDLE_IDS.has(bundle) || name.includes('lilka');
  }

  resolveBridgeConfig(): Promise<WorkBrowserBridgeConfig | null> {
    const envBridge = this.readEnvBridgeConfig();
    if (envBridge) return Promise.resolve(envBridge);
    return this.readFileBridgeConfig();
  }

  async tryDispatch(
    action: HandoffAction,
    context: { activeApp?: HandoffActiveApp | null; projectId?: string | null; signal?: AbortSignal },
  ): Promise<WorkBrowserShortcutOutcome> {
    if (isOsWindowShortcut(action)) return { handled: false };
    const eligible = action.kind === 'work_browser_action' || this.isLilkaWorkBrowserActive(context.activeApp);
    if (!eligible) return { handled: false };

    const mapper = BRIDGE_COMMAND_MAPPERS.get(action.kind);
    if (!mapper) return { handled: false };

    const bridge = await this.resolveBridgeConfig();
    const payload = bridge ? mapper(action, context.projectId ?? 'global') : null;
    if (!bridge || !payload) return { handled: false };

    return this.postBridgeCommand(bridge, payload, context.signal);
  }

  private readEnvBridgeConfig(): WorkBrowserBridgeConfig | null {
    const host = this.config?.get<string>('LILKA_WORK_BROWSER_HOST') ?? '127.0.0.1';
    const port = Number(this.config?.get<number>('LILKA_WORK_BROWSER_PORT') ?? 0);
    const token = this.config?.get<string>('LILKA_WORK_BROWSER_TOKEN') ?? '';
    return port > 0 && token ? { host, port, token } : null;
  }

  private async readFileBridgeConfig(): Promise<WorkBrowserBridgeConfig | null> {
    try {
      const raw = await readFile(workBrowserBridgeConfigPath(), 'utf8');
      const parsed = JSON.parse(raw) as Partial<WorkBrowserBridgeConfig>;
      return parsed.port && parsed.token ? { host: parsed.host ?? '127.0.0.1', port: parsed.port, token: parsed.token } : null;
    } catch {
      return null;
    }
  }

  private async postBridgeCommand(
    bridge: WorkBrowserBridgeConfig,
    payload: Record<string, unknown>,
    externalSignal?: AbortSignal,
  ): Promise<WorkBrowserShortcutOutcome> {
    const timeoutSignal = AbortSignal.timeout(WORK_BROWSER_TIMEOUT_MS);
    const signal = externalSignal ? AbortSignal.any([externalSignal, timeoutSignal]) : timeoutSignal;
    try {
      const response = await fetch(`http://${bridge.host}:${bridge.port}/work-browser`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-lilka-work-browser-token': bridge.token },
        body: JSON.stringify(payload),
        signal,
      });
      if (!response.ok) return { handled: false, error: `Work Browser bridge HTTP ${response.status}` };
      return parseBridgeOutcome((await response.json()) as BridgeResponse);
    } catch (error) {
      if (externalSignal?.aborted) throw error;
      return { handled: false, error: error instanceof Error ? error.message : String(error) };
    }
  }
}
