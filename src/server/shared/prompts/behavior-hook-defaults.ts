import { behaviorHookRunCommand, LILKA_SESSION_CONTEXT_COMMAND } from '@/server/shared/constants/behavior-hook-commands';
import type { BehaviorHookKey, HookHandler, LifecycleHookEvent } from '@/server/shared/types/lifecycle-hook';
import { NATIVE_HOOK_CATALOG } from '@/server/shared/types/lifecycle-hook';

export const BEHAVIOR_HOOK_DEFAULTS_VERSION = 'behavior-hooks/2026-09-14.v2';

export type BehaviorHookDefault = {
  enabled?: boolean;
  cronExpression?: string | null;
  timezone?: string | null;
  command?: string;
  async?: boolean;
  matcher?: string | null;
  timeoutSec?: number;
};

const MEMORY_ENABLED_EVENTS = new Set(['codex.stop', 'codex.cron']);
const IMPROVEMENT_ENABLED_EVENTS = new Set(['codex.stop', 'codex.cron']);

function buildDefaults(behaviorKey: BehaviorHookKey, enabledEvents: Set<string>): Record<string, BehaviorHookDefault> {
  const entries: Record<string, BehaviorHookDefault> = {};
  for (const native of NATIVE_HOOK_CATALOG) {
    if (native.uiOnly) continue;
    const enabled = enabledEvents.has(native.nativeKey);
    const base: BehaviorHookDefault = { enabled, async: true };
    if (native.event === 'Cron') {
      base.cronExpression = behaviorKey === 'memory-extraction' ? '0 12 * * *' : '0 13 * * *';
    }
    if (native.event === 'PostToolUse') {
      base.matcher = 'Bash|Write|Edit|ApplyPatch|run_terminal_cmd';
    }
    entries[native.nativeKey] = base;
  }
  return entries;
}

const MEMORY_HOOK_DEFAULTS = buildDefaults('memory-extraction', MEMORY_ENABLED_EVENTS);
const IMPROVEMENT_HOOK_DEFAULTS = buildDefaults('self-improvement', IMPROVEMENT_ENABLED_EVENTS);

const SESSION_CONTEXT_HOOK_DEFAULTS: Record<string, BehaviorHookDefault> = {
  'codex.session-start': {
    enabled: true,
    command: LILKA_SESSION_CONTEXT_COMMAND,
    async: false,
    timeoutSec: 30,
  },
};

export const BEHAVIOR_HOOK_DEFAULTS: Record<BehaviorHookKey, Record<string, BehaviorHookDefault>> = {
  'memory-extraction': MEMORY_HOOK_DEFAULTS,
  'self-improvement': IMPROVEMENT_HOOK_DEFAULTS,
  'session-context': SESSION_CONTEXT_HOOK_DEFAULTS,
};

export function resolveBehaviorHookDefault(behaviorKey: BehaviorHookKey, nativeKey: string): BehaviorHookDefault | null {
  return BEHAVIOR_HOOK_DEFAULTS[behaviorKey]?.[nativeKey] ?? null;
}

export function buildDefaultBehaviorHookHandlers(behaviorKey: BehaviorHookKey, nativeKey: string): HookHandler[] {
  const defaults = resolveBehaviorHookDefault(behaviorKey, nativeKey);
  const command = defaults?.command?.trim() || behaviorHookRunCommand(behaviorKey);
  const handler: HookHandler = {
    type: 'command',
    command,
    async: defaults?.async ?? true,
    ...(defaults?.timeoutSec ? { timeoutSec: defaults.timeoutSec } : {}),
  };
  return [handler];
}

export function resolveBehaviorHookSeed(binding: {
  behaviorKey: BehaviorHookKey;
  nativeKey: string;
  event: LifecycleHookEvent;
  kind: 'native' | 'custom';
}): Pick<BehaviorHookDefault, 'enabled' | 'cronExpression' | 'timezone' | 'matcher'> & { handlers: HookHandler[] } {
  const catalog = NATIVE_HOOK_CATALOG.find((entry) => entry.nativeKey === binding.nativeKey);
  const defaults = resolveBehaviorHookDefault(binding.behaviorKey, binding.nativeKey);
  return {
    enabled: defaults?.enabled ?? false,
    cronExpression: defaults?.cronExpression ?? (binding.event === 'Cron' ? '0 9 * * *' : null),
    timezone: defaults?.timezone ?? null,
    matcher: defaults?.matcher ?? null,
    handlers: binding.kind === 'native' && !catalog?.uiOnly ? buildDefaultBehaviorHookHandlers(binding.behaviorKey, binding.nativeKey) : [],
  };
}

function handlerCommand(handlers: HookHandler[]): string {
  return handlers.find((handler) => handler.type === 'command')?.command?.trim() ?? '';
}

export function shouldMigrateBehaviorHookHandlers(
  behaviorKey: BehaviorHookKey,
  nativeKey: string | null | undefined,
  handlers: HookHandler[] | null | undefined,
): boolean {
  if (!nativeKey) return false;
  const expected = buildDefaultBehaviorHookHandlers(behaviorKey, nativeKey)[0]?.command ?? '';
  const current = handlerCommand(handlers ?? []);
  if (!current) return true;
  if ((handlers ?? []).some((handler) => handler.type === 'agency')) return true;
  return current !== expected;
}

export function applyBehaviorHookDefaults(
  binding: {
    behaviorKey: BehaviorHookKey;
    nativeKey: string | null | undefined;
    event: LifecycleHookEvent;
    kind: 'native' | 'custom';
    handlers: HookHandler[];
    matcher?: string | null;
    cronExpression?: string | null;
    timezone?: string | null;
  },
  options: { force?: boolean } = {},
): HookHandler[] {
  if (binding.kind !== 'native' || !binding.nativeKey) return binding.handlers;
  if (!options.force && !shouldMigrateBehaviorHookHandlers(binding.behaviorKey, binding.nativeKey, binding.handlers)) {
    return binding.handlers;
  }
  return resolveBehaviorHookSeed({
    behaviorKey: binding.behaviorKey,
    nativeKey: binding.nativeKey,
    event: binding.event,
    kind: binding.kind,
  }).handlers;
}

export function restoreBehaviorHookBinding(binding: {
  behaviorKey: BehaviorHookKey;
  nativeKey: string | null | undefined;
  event: LifecycleHookEvent;
  kind: 'native' | 'custom';
}): Pick<BehaviorHookDefault, 'enabled' | 'cronExpression' | 'timezone' | 'matcher'> & { handlers: HookHandler[] } {
  return resolveBehaviorHookSeed({
    behaviorKey: binding.behaviorKey,
    nativeKey: binding.nativeKey ?? '',
    event: binding.event,
    kind: binding.kind,
  });
}
