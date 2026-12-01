import { afterEach } from 'bun:test';
import { ContextSourceOwner } from '@/server/lilka/messages/domain/services/context-source-owner';

const historyOwners: ContextSourceOwner[] = [];
function historyOwner() {
  const owner = new ContextSourceOwner();
  historyOwners.push(owner);
  return owner;
}
afterEach(() => {
  for (const owner of historyOwners.splice(0)) owner.close();
});

import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import type { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ConversationRepository } from '@/server/lilka/conversations/domain/repositories/conversation.repository';
import { CreateSideChatUseCase } from '@/server/lilka/conversations/domain/use-cases/create-side-chat.use-case';
import { QueryConversationsUseCase } from '@/server/lilka/conversations/domain/use-cases/query-conversations.use-case';
import { MessagesRepository } from '@/server/lilka/messages/domain/repositories/messages.repository';
import { MessagesModule } from '@/server/lilka/messages/messages.module';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { createTestApp } from '../setup';

/**
 * Smoke verification for the `lk-thread-children` dropdown (ThreadAccessPanel).
 *
 * The dropdown lists the parent conversation's children via
 * `conversationRouter.querySideChildren` → `QueryConversationsUseCase.querySideChildren`
 * → `ConversationRepository.findSideChildren`, which filters ONLY on
 * `parentConversationId` (no kind / archived / parentHistoryAccess filter). Both
 * flavors of child are therefore listed:
 *   - "chat lateral"  → created with parentHistoryAccess = true  (inherits the
 *                        parent transcript as hidden session context)
 *   - "subagent"      → created with parentHistoryAccess = false (minimal framing,
 *                        no parent transcript)
 *
 * This smoke seeds several example children of BOTH flavors in the database, then
 * proves (1) every example appears in the dropdown listing and (2) the user can
 * converse with both a chat lateral and a subagent (user + assistant messages
 * persist and are retrievable on each child independently).
 */
describe('thread-children dropdown smoke', () => {
  let app: INestApplication;
  let conversations: ConversationRepository;
  let messages: MessagesRepository;
  let createSideChat: CreateSideChatUseCase;
  let queryConversations: QueryConversationsUseCase;
  let agentId: UUID;

  beforeAll(async () => {
    const created = await createTestApp([MessagesModule]);
    app = created.app;
    conversations = app.get(ConversationRepository);
    messages = app.get(MessagesRepository);
    createSideChat = app.get(CreateSideChatUseCase);
    queryConversations = app.get(QueryConversationsUseCase);
    // A real global agent so the side-chat scope revalidation resolves the
    // inherited targetId to an existing, unscoped agent.
    const agent = await app.get(DataSource).getRepository(AgentEntity).save({ name: 'Dropdown Smoke Agent', scopeType: AgentScopeType.GLOBAL });
    agentId = agent.id;
  });

  afterAll(async () => {
    await app?.close();
  });

  async function seedParent(title: string) {
    const parent = await conversations.createConversation({
      title,
      kind: ConversationKind.AGENT,
      targetId: agentId,
      targetName: 'Agent',
    });
    await messages.createUserConversationMessage(parent.id, [{ type: 'text', text: 'parent: what is the plan?' }]);
    await messages.createAssistantConversationMessage(parent.id, {
      text: 'parent: here is the plan',
      streamParts: [],
      usage: undefined,
      finishReason: 'stop',
      providerMetadata: undefined,
    });
    return parent;
  }

  /** Simulates a user turn + assistant reply on a child, as the client would via the chat surface. */
  async function converse(conversationId: UUID, userText: string, assistantText: string) {
    await messages.createUserConversationMessage(conversationId, [{ type: 'text', text: userText }]);
    await messages.createAssistantConversationMessage(conversationId, {
      text: assistantText,
      streamParts: [],
      usage: undefined,
      finishReason: 'stop',
      providerMetadata: undefined,
    });
  }

  it('lists EVERY child (both side chats and subagents) in the dropdown query', async () => {
    const parent = await seedParent('Parent with mixed children');

    // Create example children of both flavors directly in the DB via the real use case.
    const sideChatA = await createSideChat.execute({ parentConversationId: parent.id, title: 'Chat lateral A', parentHistoryAccess: true });
    const sideChatB = await createSideChat.execute({ parentConversationId: parent.id, title: 'Chat lateral B', parentHistoryAccess: true });
    const subagentA = await createSideChat.execute({ parentConversationId: parent.id, title: 'Subagente A', parentHistoryAccess: false });
    const subagentB = await createSideChat.execute({ parentConversationId: parent.id, title: 'Subagente B', parentHistoryAccess: false });

    // Flavor is persisted and distinguishable.
    expect(sideChatA.parentHistoryAccess).toBe(true);
    expect(subagentA.parentHistoryAccess).toBe(false);
    // Side chat (history access) inherits the parent transcript as hidden context; the subagent does not.
    expect(sideChatA.sessionContext).toContain('here is the plan');
    expect(subagentA.sessionContext).not.toContain('here is the plan');
    expect(subagentA.sessionContext).toContain('do NOT have access to the parent');

    // The dropdown query (querySideChildren) must return ALL of them.
    const listed = await queryConversations.querySideChildren(parent.id);
    const listedIds = new Set(listed.map((c) => c.id));
    for (const child of [sideChatA, sideChatB, subagentA, subagentB]) {
      expect(listedIds.has(child.id)).toBe(true);
    }
    expect(listed.length).toBe(4);
  });

  it('keeps archived children visible in the dropdown (no archived filter)', async () => {
    const parent = await seedParent('Parent with an archived subagent');
    const subagent = await createSideChat.execute({ parentConversationId: parent.id, title: 'Archived subagent', parentHistoryAccess: false });

    await conversations.updateConversation(subagent.id, { archived: true });

    const listed = await queryConversations.querySideChildren(parent.id);
    expect(listed.map((c) => c.id)).toContain(subagent.id);
    expect(listed.find((c) => c.id === subagent.id)?.archived).toBe(true);
  });

  it('lets the user converse with BOTH a chat lateral and a subagent, each keeping its own history', async () => {
    const parent = await seedParent('Parent for conversing');
    const sideChat = await createSideChat.execute({ parentConversationId: parent.id, title: 'Chat lateral conversável', parentHistoryAccess: true });
    const subagent = await createSideChat.execute({ parentConversationId: parent.id, title: 'Subagente conversável', parentHistoryAccess: false });

    // Both start with EMPTY visible history (parent context is hidden sessionContext).
    expect(await messages.findHistoryByConversationId(sideChat.id, historyOwner())).toEqual([]);
    expect(await messages.findHistoryByConversationId(subagent.id, historyOwner())).toEqual([]);

    // User converses with the chat lateral.
    await converse(sideChat.id, 'lateral: refine the copy please', 'lateral: done, here is the copy');
    // User converses with the subagent.
    await converse(subagent.id, 'subagente: run the tests', 'subagente: tests pass');

    const sideChatHistory = await messages.findHistoryByConversationId(sideChat.id, historyOwner());
    const subagentHistory = await messages.findHistoryByConversationId(subagent.id, historyOwner());

    // Each child persisted exactly its own user+assistant turn (2 messages), isolated from each other.
    expect(sideChatHistory.length).toBe(2);
    expect(subagentHistory.length).toBe(2);

    const sideChatText = sideChatHistory.map((m) => `${m.role}:${m.input ?? ''}:${JSON.stringify(m.content)}`).join('\n');
    const subagentText = subagentHistory.map((m) => `${m.role}:${m.input ?? ''}:${JSON.stringify(m.content)}`).join('\n');

    expect(sideChatText).toContain('refine the copy please');
    expect(sideChatText).toContain('here is the copy');
    expect(sideChatText).not.toContain('run the tests');

    expect(subagentText).toContain('run the tests');
    expect(subagentText).toContain('tests pass');
    expect(subagentText).not.toContain('refine the copy');

    // The parent's own history is untouched by the children's conversations.
    const parentHistory = await messages.findHistoryByConversationId(parent.id, historyOwner());
    expect(parentHistory.length).toBe(2);
  });
});
