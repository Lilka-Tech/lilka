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
import { DeleteConversationUseCase } from '@/server/lilka/conversations/domain/use-cases/delete-conversation.use-case';
import { QueryConversationsUseCase } from '@/server/lilka/conversations/domain/use-cases/query-conversations.use-case';
import { MessagesRepository } from '@/server/lilka/messages/domain/repositories/messages.repository';
import { MessagesModule } from '@/server/lilka/messages/messages.module';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { createTestApp } from '../setup';

/**
 * Integration coverage for side chats. Booting `MessagesModule` (which imports
 * `ConversationsModule` and vice-versa via forwardRef) also proves the module
 * dependency cycle resolves at runtime.
 */
describe('side chats integration', () => {
  let app: INestApplication;
  let conversations: ConversationRepository;
  let messages: MessagesRepository;
  let createSideChat: CreateSideChatUseCase;
  let queryConversations: QueryConversationsUseCase;
  let deleteConversation: DeleteConversationUseCase;
  let agentId: UUID;

  beforeAll(async () => {
    const created = await createTestApp([MessagesModule]);
    app = created.app;
    conversations = app.get(ConversationRepository);
    messages = app.get(MessagesRepository);
    createSideChat = app.get(CreateSideChatUseCase);
    queryConversations = app.get(QueryConversationsUseCase);
    deleteConversation = app.get(DeleteConversationUseCase);
    // Seed a real global agent so the side-chat scope revalidation (assertTarget)
    // resolves the inherited targetId to an existing, unscoped agent.
    const agent = await app.get(DataSource).getRepository(AgentEntity).save({ name: 'Side Chat Agent', scopeType: AgentScopeType.GLOBAL });
    agentId = agent.id;
  });

  afterAll(async () => {
    await app?.close();
  });

  async function seedParentWithMessages() {
    const parent = await conversations.createConversation({
      title: 'Parent chat',
      kind: ConversationKind.AGENT,
      targetId: agentId,
      targetName: 'Agent',
    });
    await messages.createUserConversationMessage(parent.id, [{ type: 'text', text: 'first user message' }]);
    await messages.createAssistantConversationMessage(parent.id, {
      text: 'assistant reply',
      streamParts: [],
      usage: undefined,
      finishReason: 'stop',
      providerMetadata: undefined,
    });
    return parent;
  }

  it('boots the ConversationsModule <-> MessagesModule cycle and resolves the use-case', () => {
    expect(createSideChat).toBeInstanceOf(CreateSideChatUseCase);
  });

  it('creates a side chat that inherits the parent agent and injects a hidden parent snapshot', async () => {
    const parent = await seedParentWithMessages();

    const child = await createSideChat.execute({ parentConversationId: parent.id });

    expect(child.parentConversationId).toBe(parent.id);
    expect(child.targetId).toBe(parent.targetId ?? null);
    expect(child.kind).toBe(parent.kind);
    expect(child.sessionContext).toContain('first user message');
    expect(child.sessionContext).toContain('assistant reply');
    // Parent context stays hidden so the side chat begins with a fresh visible history.
    const childMessages = await messages.findHistoryByConversationId(child.id, historyOwner());
    expect(childMessages).toEqual([]);
  });

  it('hides side chats from the main list but exposes them via querySideChildren', async () => {
    const parent = await seedParentWithMessages();
    const child = await createSideChat.execute({ parentConversationId: parent.id });

    const mainList = await queryConversations.execute();
    expect(mainList.some((c) => c.id === parent.id)).toBe(true);
    expect(mainList.some((c) => c.id === child.id)).toBe(false);

    const children = await queryConversations.querySideChildren(parent.id);
    expect(children.map((c) => c.id)).toContain(child.id);
  });

  it('keeps the side chat independent from later parent edits (snapshot semantics)', async () => {
    const parent = await seedParentWithMessages();
    const child = await createSideChat.execute({ parentConversationId: parent.id });
    const childBefore = (await messages.findHistoryByConversationId(child.id, historyOwner())).length;

    // A new message on the parent must NOT reach the already-created child.
    await messages.createUserConversationMessage(parent.id, [{ type: 'text', text: 'later parent message' }]);

    const childAfter = (await messages.findHistoryByConversationId(child.id, historyOwner())).length;
    expect(childAfter).toBe(childBefore);
  });

  it('cascade-deletes side chats when the parent is deleted', async () => {
    const parent = await seedParentWithMessages();
    const child = await createSideChat.execute({ parentConversationId: parent.id });

    await deleteConversation.execute(parent.id);

    const remaining = await queryConversations.querySideChildren(parent.id);
    expect(remaining.length).toBe(0);
    await expect(conversations.findConversationById(child.id)).rejects.toThrow();
  });

  it('flattens nesting: creating a side chat from an existing side chat reparents to the root', async () => {
    const parent = await seedParentWithMessages();
    const child = await createSideChat.execute({ parentConversationId: parent.id });
    expect(child.parentConversationId).toBe(parent.id);

    // Requesting a side chat FROM the child must attach under the root parent,
    // never build a child-of-child hierarchy.
    const grandchild = await createSideChat.execute({ parentConversationId: child.id });
    expect(grandchild.parentConversationId).toBe(parent.id);

    // The root lists both as siblings; the intermediate child owns none.
    const rootChildren = await queryConversations.querySideChildren(parent.id);
    expect(rootChildren.map((c) => c.id).sort()).toEqual([child.id, grandchild.id].sort());
    const childChildren = await queryConversations.querySideChildren(child.id);
    expect(childChildren.length).toBe(0);
  });

  it('toggles parentHistoryAccess on an empty side chat and re-derives its hidden context', async () => {
    const parent = await seedParentWithMessages();
    const child = await createSideChat.execute({ parentConversationId: parent.id, parentHistoryAccess: true });
    expect(child.parentHistoryAccess).toBe(true);
    expect(child.sessionContext).toContain('first user message');

    // Turning the main-chat context OFF drops the parent transcript and switches
    // the framing to the "no access" variant.
    const off = await createSideChat.setParentHistoryAccess({ conversationId: child.id, parentHistoryAccess: false });
    expect(off.parentHistoryAccess).toBe(false);
    expect(off.sessionContext).not.toContain('first user message');
    expect(off.sessionContext).toContain('do NOT have access to the parent');

    // Turning it back ON re-injects the parent transcript.
    const on = await createSideChat.setParentHistoryAccess({ conversationId: child.id, parentHistoryAccess: true });
    expect(on.parentHistoryAccess).toBe(true);
    expect(on.sessionContext).toContain('first user message');
  });

  it('refuses to toggle the context once the side chat has its first message', async () => {
    const parent = await seedParentWithMessages();
    const child = await createSideChat.execute({ parentConversationId: parent.id, parentHistoryAccess: true });
    await messages.createUserConversationMessage(child.id, [{ type: 'text', text: 'first side-chat message' }]);

    await expect(createSideChat.setParentHistoryAccess({ conversationId: child.id, parentHistoryAccess: false })).rejects.toThrow();
  });
});
