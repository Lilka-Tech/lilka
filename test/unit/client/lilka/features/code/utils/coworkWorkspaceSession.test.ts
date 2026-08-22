import { describe, expect, test } from 'bun:test';
import {
  buildCoworkWorkspaceSessionKey,
  coworkWorkspaceSessionShouldReset,
} from '@/client/lilka/features/code/utils/coworkWorkspaceSession';

describe('buildCoworkWorkspaceSessionKey', () => {
  test('combines category, task and conversation into a stable key', () => {
    expect(
      buildCoworkWorkspaceSessionKey({ category: 'chat', taskId: null, conversationId: 'conv-1' }),
    ).toBe('chat::conv-1');
    expect(
      buildCoworkWorkspaceSessionKey({ category: 'tasks', taskId: 'task-1', conversationId: null }),
    ).toBe('tasks:task-1:');
  });
});

describe('coworkWorkspaceSessionShouldReset', () => {
  test('does not reset on first mount', () => {
    expect(coworkWorkspaceSessionShouldReset(null, 'chat::conv-1')).toBe(false);
  });

  test('does not reset when the session key is unchanged', () => {
    expect(coworkWorkspaceSessionShouldReset('chat::conv-1', 'chat::conv-1')).toBe(false);
  });

  test('resets when conversation/task/category changes after hydration', () => {
    expect(coworkWorkspaceSessionShouldReset('chat::', 'chat::conv-1')).toBe(true);
    expect(coworkWorkspaceSessionShouldReset('chat::conv-1', 'chat::conv-2')).toBe(true);
    expect(coworkWorkspaceSessionShouldReset('chat::conv-1', 'tasks:task-1:')).toBe(true);
  });
});
