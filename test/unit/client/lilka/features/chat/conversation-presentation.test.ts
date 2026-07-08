import { describe, expect, it } from 'bun:test';
import { isPlaceholderConversation, pickPreferredConversation, placeholderStatusLabel } from '@/client/lilka/features/chat/conversationPresentation';
import type { ConversationListItemResponse } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';

function conversation(title: string): ConversationListItemResponse {
  return {
    id: crypto.randomUUID(),
    title,
    kind: ConversationKind.AGENT,
    surface: ConversationSurface.CHAT,
    targetId: 'agent-1',
    targetName: 'Assistente Geral',
    createdAt: new Date('2026-01-01T10:00:00Z'),
    updatedAt: new Date('2026-01-01T10:00:00Z'),
  };
}

describe('conversationPresentation', () => {
  it('detects known placeholder titles', () => {
    expect(isPlaceholderConversation(conversation('Nova conversa'))).toBe(true);
    expect(isPlaceholderConversation(conversation('Nova meta'))).toBe(true);
    expect(isPlaceholderConversation(conversation('Chat com Assistente Geral'))).toBe(true);
    expect(isPlaceholderConversation(conversation('Revisar PR #42'))).toBe(false);
  });

  it('labels placeholder rows distinctly', () => {
    expect(placeholderStatusLabel(conversation('Nova conversa'))).toBe('Vazia');
    expect(placeholderStatusLabel(conversation('Nova meta'))).toBe('Meta');
    expect(placeholderStatusLabel(conversation('Deploy checklist'))).toBeNull();
  });

  it('prefers non-placeholder conversations for auto-select', () => {
    const empty = conversation('Nova conversa');
    const active = conversation('Planejar sprint');
    expect(pickPreferredConversation([empty, active])?.id).toBe(active.id);
    expect(pickPreferredConversation([empty])).toBeNull();
    expect(pickPreferredConversation([])).toBeNull();
  });
});
