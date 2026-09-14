import { expect, it } from 'bun:test';
import { buildHookHandlers, parseHookHandlers } from '@/client/lilka/features/projects/harness/sections/BehaviorHookEventPanel';

it('builds command-only handlers', () => {
  const handlers = buildHookHandlers('@lilka/behavior-hook run memory-extraction', true);
  expect(handlers).toEqual([{ type: 'command', command: '@lilka/behavior-hook run memory-extraction', async: true }]);
});

it('parses command handlers without agency prompts', () => {
  const parsed = parseHookHandlers([{ type: 'command', command: '@lilka/session-context', async: false }]);
  expect(parsed.command).toBe('@lilka/session-context');
  expect(parsed.async).toBe(false);
});
