import { expect, it } from 'bun:test';
import { buildAgencyHookHandlers, buildSessionContextHandlers, parseAgencyHookHandlers } from '@/client/lilka/features/projects/harness/sections/BehaviorHookEventPanel';

it('builds agency-only handlers', () => {
  const handlers = buildAgencyHookHandlers(true);
  expect(handlers).toEqual([{ type: 'behavior', async: true }]);
});

it('parses agency handlers without command fields', () => {
  expect(parseAgencyHookHandlers([{ type: 'behavior', async: false }])).toEqual({ async: false });
});

it('builds session context command handlers', () => {
  const handlers = buildSessionContextHandlers('@lilka/session-context', false);
  expect(handlers).toEqual([{ type: 'command', command: '@lilka/session-context', async: false }]);
});
