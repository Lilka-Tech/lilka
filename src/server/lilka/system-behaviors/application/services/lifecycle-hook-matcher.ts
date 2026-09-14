import type { BehaviorHookBindingEntity } from '@/server/lilka/system-behaviors/domain/entities/behavior-hook-binding.entity';
import type { LifecycleHookEvent, LifecycleHookPayload } from '@/server/shared/types/lifecycle-hook';

const EVENTS_WITHOUT_MATCHER: LifecycleHookEvent[] = ['UserPromptSubmit', 'Stop', 'Interrupt', 'ComputerHistoryBatch'];

export function lifecycleHookMatches(binding: Pick<BehaviorHookBindingEntity, 'event' | 'matcher'>, payload: LifecycleHookPayload): boolean {
  if (binding.event !== payload.hookEvent) return false;
  if (EVENTS_WITHOUT_MATCHER.includes(binding.event)) return true;
  const matcher = binding.matcher?.trim();
  if (!matcher) return true;

  const value = resolveMatcherValue(binding.event, payload);
  if (!value) return false;
  try {
    return new RegExp(matcher).test(value);
  } catch {
    return value.includes(matcher);
  }
}

function resolveMatcherValue(event: LifecycleHookEvent, payload: LifecycleHookPayload): string | null {
  switch (event) {
    case 'PreToolUse':
    case 'PostToolUse':
    case 'PermissionRequest':
      return payload.toolName ?? null;
    case 'PreCompact':
    case 'PostCompact':
      return payload.compactionTrigger ?? null;
    case 'SessionStart':
      return payload.sessionStartSource ?? null;
    case 'SessionEnd':
      return 'other';
    case 'SubagentStart':
    case 'SubagentStop':
      return payload.subagentType ?? null;
    case 'Cron':
      return null;
    default:
      return null;
  }
}
