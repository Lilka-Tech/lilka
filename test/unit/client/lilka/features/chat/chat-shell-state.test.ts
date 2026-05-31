import { describe, expect, it } from 'bun:test';
import { applySidebarViewTransition, type ChatShellSnapshot } from '@/client/lilka/features/chat/hooks/useChatShellState';

describe('chat shell state transitions', () => {
  const baseState: ChatShellSnapshot = {
    activeConversationId: 'conversation-1',
    previousConversationId: null,
    activeAgencyId: null,
    sidebarView: 'conversations',
  };

  it('stores the active conversation when switching to agencies or agents', () => {
    expect(applySidebarViewTransition(baseState, 'agencies')).toMatchObject({
      activeConversationId: 'conversation-1',
      previousConversationId: 'conversation-1',
      sidebarView: 'agencies',
    });

    expect(applySidebarViewTransition(baseState, 'agents')).toMatchObject({
      activeConversationId: 'conversation-1',
      previousConversationId: 'conversation-1',
      sidebarView: 'agents',
    });
  });

  it('restores the previous conversation and clears agency context when returning to conversations', () => {
    const next = applySidebarViewTransition(
      {
        activeConversationId: null,
        previousConversationId: 'conversation-2',
        activeAgencyId: 'agency-1',
        sidebarView: 'agencies',
      },
      'conversations',
    );

    expect(next).toEqual({
      activeConversationId: 'conversation-2',
      previousConversationId: null,
      activeAgencyId: null,
      sidebarView: 'conversations',
    });
  });

  it('clears agency restoration state when switching to projects', () => {
    const next = applySidebarViewTransition(
      {
        activeConversationId: 'conversation-1',
        previousConversationId: 'conversation-2',
        activeAgencyId: 'agency-1',
        sidebarView: 'agencies',
      },
      'projects',
    );

    expect(next).toEqual({
      activeConversationId: 'conversation-1',
      previousConversationId: null,
      activeAgencyId: null,
      sidebarView: 'projects',
    });
  });
});
