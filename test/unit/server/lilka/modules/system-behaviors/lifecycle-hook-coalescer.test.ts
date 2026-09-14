import { afterEach, expect, it } from 'bun:test';
import { LifecycleHookCoalescer } from '@/server/lilka/system-behaviors/application/services/lifecycle-hook-coalescer.service';

afterEach(() => {
  // Bun test isolation: timers from prior tests should not leak.
});

it('coalesces repeated PreToolUse dispatches for the same binding', async () => {
  const coalescer = new LifecycleHookCoalescer();
  let runs = 0;
  const payload = { hookEvent: 'PreToolUse' as const, projectId: 'p1', toolName: 'Bash' };
  coalescer.schedule('binding-1', 'memory-extraction', payload, () => {
    runs += 1;
  });
  coalescer.schedule('binding-1', 'memory-extraction', payload, () => {
    runs += 1;
  });
  await new Promise((resolve) => setTimeout(resolve, 2_100));
  expect(runs).toBe(1);
});

it('does not coalesce Stop events', () => {
  const coalescer = new LifecycleHookCoalescer();
  expect(coalescer.shouldCoalesce('Stop')).toBe(false);
  expect(coalescer.shouldCoalesce('PreToolUse')).toBe(true);
});
