import { expect, it } from 'bun:test';
import { lifecycleHookMatches } from '@/server/lilka/system-behaviors/application/services/lifecycle-hook-matcher';

it('matches hooks by event type', () => {
  expect(lifecycleHookMatches({ event: 'PostToolUse', matcher: null }, { hookEvent: 'PostToolUse', projectId: 'p1', toolName: 'git_status' })).toBe(true);
});

it('rejects mismatched events', () => {
  expect(lifecycleHookMatches({ event: 'Stop', matcher: null }, { hookEvent: 'UserPromptSubmit', projectId: 'p1' })).toBe(false);
});

it('applies matcher regex to tool names', () => {
  expect(
    lifecycleHookMatches({ event: 'PostToolUse', matcher: 'Bash|Write' }, { hookEvent: 'PostToolUse', projectId: 'p1', toolName: 'Write' }),
  ).toBe(true);
  expect(
    lifecycleHookMatches({ event: 'PostToolUse', matcher: 'Bash|Write' }, { hookEvent: 'PostToolUse', projectId: 'p1', toolName: 'Read' }),
  ).toBe(false);
});

it('ignores matcher on non-tool events', () => {
  expect(lifecycleHookMatches({ event: 'Stop', matcher: 'Write' }, { hookEvent: 'Stop', projectId: 'p1' })).toBe(true);
});

it('rejects tool events with matcher but no tool name', () => {
  expect(lifecycleHookMatches({ event: 'PostToolUse', matcher: 'Write' }, { hookEvent: 'PostToolUse', projectId: 'p1' })).toBe(false);
});

it('treats invalid matcher regex as non-matching for tool events', () => {
  expect(
    lifecycleHookMatches({ event: 'PostToolUse', matcher: '[' }, { hookEvent: 'PostToolUse', projectId: 'p1', toolName: 'Write' }),
  ).toBe(false);
});
