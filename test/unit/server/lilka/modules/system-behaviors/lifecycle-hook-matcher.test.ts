import { expect, test } from 'bun:test';
import { lifecycleHookMatches } from '@/server/lilka/system-behaviors/application/services/lifecycle-hook-matcher';

test('lifecycleHookMatches honors agent:<uuid> matcher on UserPromptSubmit', () => {
  const binding = { event: 'UserPromptSubmit' as const, matcher: 'agent:11111111-1111-4111-8111-111111111111' };
  expect(
    lifecycleHookMatches(binding, {
      hookEvent: 'UserPromptSubmit',
      projectId: '22222222-2222-4222-8222-222222222222',
      agentId: '11111111-1111-4111-8111-111111111111',
    }),
  ).toBe(true);
  expect(
    lifecycleHookMatches(binding, {
      hookEvent: 'UserPromptSubmit',
      projectId: '22222222-2222-4222-8222-222222222222',
      agentId: '33333333-3333-4333-8333-333333333333',
    }),
  ).toBe(false);
});
