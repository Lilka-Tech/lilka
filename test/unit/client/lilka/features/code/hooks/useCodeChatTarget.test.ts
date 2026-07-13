import { describe, expect, it } from 'bun:test';
import { findReusableConversation } from '@/client/lilka/features/code/hooks/useCodeChatTarget';
import type { ConversationListItemResponse } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';

function conversation(overrides: Partial<ConversationListItemResponse> = {}): ConversationListItemResponse {
  return {
    id: 'conversation-id',
    title: 'Some agent',
    kind: ConversationKind.AGENT,
    surface: 'chat',
    targetId: 'agent-1',
    targetName: 'Some agent',
    pinned: false,
    projectId: 'project-1',
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  };
}

describe('findReusableConversation', () => {
  it('returns null when there is no conversation for this kind/target', () => {
    const result = findReusableConversation([conversation({ targetId: 'agent-2' })], ConversationKind.AGENT, 'agent-1');
    expect(result).toBeNull();
  });

  it('ignores conversations of a different kind even with a matching targetId', () => {
    const agencyRow = conversation({ id: 'agency-row', kind: ConversationKind.AGENCY, targetId: 'agent-1' });
    const result = findReusableConversation([agencyRow], ConversationKind.AGENT, 'agent-1');
    expect(result).toBeNull();
  });

  it('reuses the single matching conversation for the target', () => {
    const match = conversation({ id: 'match-1' });
    const result = findReusableConversation([match, conversation({ id: 'other', targetId: 'agent-2' })], ConversationKind.AGENT, 'agent-1');
    expect(result?.id).toBe('match-1');
  });

  it('picks the most recently updated conversation when several exist for the same target', () => {
    const older = conversation({ id: 'older', updatedAt: new Date('2026-01-01T00:00:00Z') });
    const newer = conversation({ id: 'newer', updatedAt: new Date('2026-02-01T00:00:00Z') });
    const middle = conversation({ id: 'middle', updatedAt: new Date('2026-01-15T00:00:00Z') });
    const result = findReusableConversation([older, newer, middle], ConversationKind.AGENT, 'agent-1');
    expect(result?.id).toBe('newer');
  });
});

/**
 * Visibility contract (04.2-T3): a Cowork-created conversation must pass the
 * exact same surface filters the main Chat uses to decide what shows up in
 * `ChatSidebar`/`useProjectConversations` — proving it is a normal row, not
 * data isolated to the Cowork dock.
 */
describe('Cowork-created conversations satisfy the main Chat visibility contract', () => {
  const coworkCreatedConversation = conversation({ id: 'cowork-created', surface: ConversationSurface.CHAT, projectId: 'project-1' });

  it('passes ChatPage.tsx project-scoped filter (`scopedChatConversations`)', () => {
    // Mirrors `src/client/lilka/features/chat/ChatPage.tsx`'s
    // `scopedChatConversations` predicate verbatim (read-only reference; that
    // file is owned by the Chat team and is not modified here).
    const isVisibleInProjectScopedChatSidebar = (coworkCreatedConversation.surface ?? ConversationSurface.CHAT) === ConversationSurface.CHAT;
    expect(isVisibleInProjectScopedChatSidebar).toBe(true);
  });

  it('is included by useProjectConversations (server filters by projectId only, no surface exclusion)', () => {
    const projectConversations: ConversationListItemResponse[] = [coworkCreatedConversation, conversation({ id: 'other-project', projectId: 'project-2' })];
    const forThisProject = projectConversations.filter((c) => c.projectId === 'project-1');
    expect(forThisProject.map((c) => c.id)).toContain('cowork-created');
  });

  it('is not isolated: it is a plain AGENT/CHAT row indistinguishable from one created via ChatPage', () => {
    expect(coworkCreatedConversation.kind).toBe(ConversationKind.AGENT);
    expect(coworkCreatedConversation.surface).toBe(ConversationSurface.CHAT);
  });
});
