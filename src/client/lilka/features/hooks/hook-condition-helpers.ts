import type { HookCondition } from '@/server/shared/hooks';

export function parseHookCondition(raw: string): HookCondition | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return JSON.parse(trimmed) as HookCondition;
}

export function formatHookCondition(condition: HookCondition | null): string {
  if (!condition) return '';
  return JSON.stringify(condition, null, 2);
}
