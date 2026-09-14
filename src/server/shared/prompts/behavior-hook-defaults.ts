import { LILKA_SESSION_CONTEXT_COMMAND } from '@/server/shared/constants/behavior-hook-commands';
import type { BehaviorHookKey, HookHandler, LifecycleHookEvent } from '@/server/shared/types/lifecycle-hook';
import { HOOKABLE_BEHAVIOR_KEYS, NATIVE_HOOK_CATALOG } from '@/server/shared/types/lifecycle-hook';

export const BEHAVIOR_HOOK_DEFAULTS_VERSION = 'behavior-hooks/2026-09-14.v3';

export type BehaviorHookDefault = {
  enabled?: boolean;
  cronExpression?: string | null;
  timezone?: string | null;
  command?: string;
  async?: boolean;
  matcher?: string | null;
  timeoutSec?: number;
};

const MEMORY_ENABLED_EVENTS = new Set(['codex.stop', 'codex.cron', 'codex.session-end']);
const IMPROVEMENT_ENABLED_EVENTS = new Set(['codex.stop', 'codex.cron']);
const CHRONICLE_ENABLED_EVENTS = new Set(['codex.cron']);

function buildDefaults(behaviorKey: BehaviorHookKey, enabledEvents: Set<string>): Record<string, BehaviorHookDefault> {
  const entries: Record<string, BehaviorHookDefault> = {};
  for (const native of NATIVE_HOOK_CATALOG) {
    if (native.uiOnly) continue;
    const enabled = enabledEvents.has(native.nativeKey);
    const base: BehaviorHookDefault = { enabled, async: native.nativeKey === 'codex.session-end' ? false : true };
    if (native.event === 'Cron') {
      if (behaviorKey === 'memory-extraction') base.cronExpression = '0 12 * * *';
      else if (behaviorKey === 'self-improvement') base.cronExpression = '0 13 * * *';
      else if (behaviorKey === 'chronicle') base.cronExpression = '*/30 * * * *';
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
const CHRONICLE_HOOK_DEFAULTS = buildDefaults('chronicle', CHRONICLE_ENABLED_EVENTS);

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
  chronicle: CHRONICLE_HOOK_DEFAULTS,
  'session-context': SESSION_CONTEXT_HOOK_DEFAULTS,
};

export function resolveBehaviorHookDefault(behaviorKey: BehaviorHookKey, nativeKey: string): BehaviorHookDefault | null {
  return BEHAVIOR_HOOK_DEFAULTS[behaviorKey]?.[nativeKey] ?? null;
}

export function buildDefaultBehaviorHookHandlers(behaviorKey: BehaviorHookKey, nativeKey: string): HookHandler[] {
  const defaults = resolveBehaviorHookDefault(behaviorKey, nativeKey);
  if (behaviorKey === 'session-context') {
    const command = defaults?.command?.trim() || LILKA_SESSION_CONTEXT_COMMAND;
    return [
      {
        type: 'command',
        command,
        async: defaults?.async ?? false,
        ...(defaults?.timeoutSec ? { timeoutSec: defaults.timeoutSec } : {}),
      },
    ];
  }
  if (HOOKABLE_BEHAVIOR_KEYS.includes(behaviorKey)) {
    return [{ type: 'behavior', async: defaults?.async ?? true }];
  }
  return [];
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

function isLegacyBehaviorHookHandler(handlers: HookHandler[]): boolean {
  return handlers.some((handler) => {
    if (handler.type === 'agency') return true;
    if (handler.type === 'behavior') return false;
    if (handler.type !== 'command') return false;
    const command = handler.command?.trim() ?? '';
    return command.startsWith('@lilka/behavior-hook run');
  });
}

export function shouldMigrateBehaviorHookHandlers(
  behaviorKey: BehaviorHookKey,
  nativeKey: string | null | undefined,
  handlers: HookHandler[] | null | undefined,
): boolean {
  if (!nativeKey) return false;
  const current = handlers ?? [];
  if (!current.length) return true;
  if (behaviorKey === 'session-context') {
    const expected = buildDefaultBehaviorHookHandlers(behaviorKey, nativeKey)[0]?.command ?? '';
    const actual = current.find((handler) => handler.type === 'command')?.command?.trim() ?? '';
    return !actual || actual !== expected;
  }
  if (!HOOKABLE_BEHAVIOR_KEYS.includes(behaviorKey)) return false;
  if (isLegacyBehaviorHookHandler(current)) return true;
  return !current.some((handler) => handler.type === 'behavior');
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
