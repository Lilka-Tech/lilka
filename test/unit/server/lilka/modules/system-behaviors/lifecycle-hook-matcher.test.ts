import { expect, it } from 'bun:test';
import { lifecycleHookMatches } from '@/server/lilka/system-behaviors/application/services/lifecycle-hook-matcher';

it('matches PostToolUse when tool name matches regex', () => {
  expect(
    lifecycleHookMatches(
      { event: 'PostToolUse', matcher: 'Bash|Write|Edit' },
      { hookEvent: 'PostToolUse', projectId: 'p1', toolName: 'Write' },
    ),
  ).toBe(true);
});

it('ignores matcher for Stop events', () => {
  expect(
    lifecycleHookMatches(
      { event: 'Stop', matcher: 'should-not-matter' },
      { hookEvent: 'Stop', projectId: 'p1' },
    ),
  ).toBe(true);
});

it('rejects mismatched events', () => {
  expect(
    lifecycleHookMatches(
      { event: 'Stop', matcher: null },
      { hookEvent: 'UserPromptSubmit', projectId: 'p1' },
    ),
  ).toBe(false);
});
