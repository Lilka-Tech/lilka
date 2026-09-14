import { expect, it } from 'bun:test';
import { buildAgencyHookHandlers, parseAgencyHookHandlers } from '@/client/lilka/features/projects/harness/sections/BehaviorHookEventPanel';

it('builds agency-only handlers', () => {
  const handlers = buildAgencyHookHandlers(true);
  expect(handlers).toEqual([{ type: 'behavior', async: true }]);
});

it('parses agency handlers without command fields', () => {
  expect(parseAgencyHookHandlers([{ type: 'behavior', async: false }])).toEqual({ async: false });
});

