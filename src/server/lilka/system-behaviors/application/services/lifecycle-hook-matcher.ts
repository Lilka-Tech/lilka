import type { BehaviorHookBindingEntity } from '@/server/lilka/system-behaviors/domain/entities/behavior-hook-binding.entity';
import type { LifecycleHookEvent, LifecycleHookPayload } from '@/server/shared/types/lifecycle-hook';

const TOOL_EVENTS = new Set<LifecycleHookEvent>(['PreToolUse', 'PostToolUse', 'PermissionRequest']);

export function lifecycleHookMatches(binding: Pick<BehaviorHookBindingEntity, 'event' | 'matcher'>, payload: LifecycleHookPayload): boolean {
  if (binding.event !== payload.hookEvent) return false;
  const matcher = binding.matcher?.trim();
  if (!matcher) return true;
  if (matcher.startsWith('agent:')) {
    const expectedAgentId = matcher.slice('agent:'.length).trim();
    return Boolean(payload.agentId?.trim()) && payload.agentId?.trim() === expectedAgentId;
  }
  if (TOOL_EVENTS.has(payload.hookEvent) && !payload.toolName?.trim()) return false;
  if (!TOOL_EVENTS.has(payload.hookEvent)) return true;
  try {
    return new RegExp(matcher).test(payload.toolName as string);
  } catch {
    return false;
  }
}
