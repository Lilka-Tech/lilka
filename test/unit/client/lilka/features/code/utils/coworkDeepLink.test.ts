import { describe, expect, test } from 'bun:test';
import { readCoworkDeepLink } from '@/client/lilka/features/code/utils/coworkDeepLink';

describe('readCoworkDeepLink', () => {
  test('hydrates chat conversation and scopeId from URL on first read', () => {
    const params = new URLSearchParams('conversationId=conv-1&scopeId=scope-a');
    expect(readCoworkDeepLink(params)).toEqual({
      category: 'chat',
      selectedConversationId: 'conv-1',
      selectedTaskId: null,
      scopeId: 'scope-a',
    });
  });

  test('prefers task deep link over conversation params', () => {
    const params = new URLSearchParams('taskId=task-1&conversationId=conv-1&scopeId=scope-b');
    expect(readCoworkDeepLink(params)).toEqual({
      category: 'tasks',
      selectedConversationId: null,
      selectedTaskId: 'task-1',
      scopeId: 'scope-b',
    });
  });

  test('defaults to empty chat state without query params', () => {
    expect(readCoworkDeepLink(new URLSearchParams())).toEqual({
      category: 'chat',
      selectedConversationId: null,
      selectedTaskId: null,
      scopeId: null,
    });
  });
});
