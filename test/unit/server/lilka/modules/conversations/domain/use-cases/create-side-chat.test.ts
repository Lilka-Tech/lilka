import { describe, expect, it, mock } from 'bun:test';
import { CreateSideChatUseCase } from '@/server/lilka/conversations/domain/use-cases/create-side-chat.use-case';

const logger = { info() {}, warn() {}, error() {}, debug() {} } as never;
const parentId = '11111111-1111-4111-8111-111111111111';
const childId = '22222222-2222-4222-8222-222222222222';
const rootId = '99999999-9999-4999-8999-999999999999';

function buildParent(overrides: Record<string, unknown> = {}) {
  return {
    id: parentId,
    title: 'Chat principal',
    kind: 'agent',
    surface: 'chat',
    targetId: 'agent-1',
    targetName: 'Agente X',
    projectId: 'project-1',
    workspaceSelection: { mode: 'current' },
    baselineSha: 'abc1234',
    sessionContext: 'AGENTS.md content',
    sessionContextCwd: '/repo',
    acpOptions: { model: 'gpt' },
    parentConversationId: null,
    ...overrides,
  };
}

function buildScope() {
  return { assertTarget: mock(async () => undefined) };
}

describe('CreateSideChatUseCase', () => {
  it('inherits parent agent/project/workspace/acpOptions and links parentConversationId', async () => {
    let created: Record<string, unknown> | null = null;
    const conversationRepository = {
      findConversationById: mock(async (id: string) => (id === parentId ? buildParent() : { id: childId, messages: [] })),
      findSideChildren: mock(async () => []),
      createConversation: mock(async (data: Record<string, unknown>) => {
        created = data;
        return { id: childId, ...data };
      }),
    };
    const messagesRepository = { findContextHistoryByConversationId: mock(async () => []) };

    const useCase = new CreateSideChatUseCase(logger, conversationRepository as never, messagesRepository as never, buildScope() as never);
    await useCase.execute({ parentConversationId: parentId });

    expect(created).toMatchObject({
      kind: 'agent',
      surface: 'chat',
      targetId: 'agent-1',
      targetName: 'Agente X',
      projectId: 'project-1',
      workspaceSelection: { mode: 'current' },
      baselineSha: 'abc1234',
      sessionContext: expect.stringContaining('Chat principal'),
      sessionContextCwd: '/repo',
      acpOptions: { model: 'gpt' },
      parentConversationId: parentId,
    });
  });

  it('injects the parent context history snapshot into the child session context', async () => {
    const conversationRepository = {
      findConversationById: mock(async (id: string) => (id === parentId ? buildParent() : { id: childId, messages: [] })),
      findSideChildren: mock(async () => []),
      createConversation: mock(async (data: Record<string, unknown>) => ({ id: childId, ...data })),
    };
    const findContextHistoryByConversationId = mock(async () => [{ role: 'user', input: 'Investigate the failure', content: null }]);
    const messagesRepository = { findContextHistoryByConversationId };

    const useCase = new CreateSideChatUseCase(logger, conversationRepository as never, messagesRepository as never, buildScope() as never);
    await useCase.execute({ parentConversationId: parentId });

    expect(findContextHistoryByConversationId).toHaveBeenCalledWith(parentId, expect.anything());
    expect(conversationRepository.createConversation).toHaveBeenCalledWith(
      expect.objectContaining({ sessionContext: expect.stringContaining('User: Investigate the failure') }),
    );
  });

  it('derives a default title from the parent using the sibling ordinal', async () => {
    let created: Record<string, unknown> | null = null;
    const conversationRepository = {
      findConversationById: mock(async (id: string) => (id === parentId ? buildParent({ title: 'Refatorar auth' }) : { id: childId, messages: [] })),
      findSideChildren: mock(async () => [{ id: 'sib-1' }, { id: 'sib-2' }]),
      createConversation: mock(async (data: Record<string, unknown>) => {
        created = data;
        return { id: childId, ...data };
      }),
    };
    const messagesRepository = { findContextHistoryByConversationId: mock(async () => []) };

    const useCase = new CreateSideChatUseCase(logger, conversationRepository as never, messagesRepository as never, buildScope() as never);
    await useCase.execute({ parentConversationId: parentId });

    expect(created?.title).toBe('Refatorar auth — lateral 3');
  });

  it('honors an explicit title override', async () => {
    let created: Record<string, unknown> | null = null;
    const conversationRepository = {
      findConversationById: mock(async (id: string) => (id === parentId ? buildParent() : { id: childId, messages: [] })),
      findSideChildren: mock(async () => []),
      createConversation: mock(async (data: Record<string, unknown>) => {
        created = data;
        return { id: childId, ...data };
      }),
    };
    const messagesRepository = { findContextHistoryByConversationId: mock(async () => []) };

    const useCase = new CreateSideChatUseCase(logger, conversationRepository as never, messagesRepository as never, buildScope() as never);
    await useCase.execute({ parentConversationId: parentId, title: '  Investigar bug  ' });

    expect(created?.title).toBe('Investigar bug');
  });

  it('rejects an over-long explicit title before creating the conversation', async () => {
    const createConversation = mock(async () => ({ id: childId }));
    const conversationRepository = {
      findConversationById: mock(async () => buildParent()),
      findSideChildren: mock(async () => []),
      createConversation,
    };
    const messagesRepository = { findContextHistoryByConversationId: mock(async () => []) };

    const useCase = new CreateSideChatUseCase(logger, conversationRepository as never, messagesRepository as never, buildScope() as never);
    await expect(useCase.execute({ parentConversationId: parentId, title: 'x'.repeat(201) })).rejects.toThrow('título');
    expect(createConversation).not.toHaveBeenCalled();
  });

  it("revalidates the parent's target scope before creating the side chat", async () => {
    const scope = buildScope();
    const conversationRepository = {
      findConversationById: mock(async (id: string) => (id === parentId ? buildParent() : { id: childId, messages: [] })),
      findSideChildren: mock(async () => []),
      createConversation: mock(async (data: Record<string, unknown>) => ({ id: childId, ...data })),
    };
    const messagesRepository = { findContextHistoryByConversationId: mock(async () => []) };

    const useCase = new CreateSideChatUseCase(logger, conversationRepository as never, messagesRepository as never, scope as never);
    await useCase.execute({ parentConversationId: parentId });

    expect(scope.assertTarget).toHaveBeenCalledWith({ kind: 'agent', targetId: 'agent-1', projectId: 'project-1' });
  });

  it('does not create the side chat when the parent scope assertion fails', async () => {
    const scope = {
      assertTarget: mock(async () => {
        throw new Error('Agente não encontrado.');
      }),
    };
    const createConversation = mock(async () => ({ id: childId }));
    const conversationRepository = {
      findConversationById: mock(async () => buildParent()),
      findSideChildren: mock(async () => []),
      createConversation,
    };
    const messagesRepository = { findContextHistoryByConversationId: mock(async () => []) };

    const useCase = new CreateSideChatUseCase(logger, conversationRepository as never, messagesRepository as never, scope as never);
    await expect(useCase.execute({ parentConversationId: parentId })).rejects.toThrow('Agente não encontrado.');
    expect(createConversation).not.toHaveBeenCalled();
  });

  it('flattens nesting: a side chat of a side chat is reparented to the root and snapshots the root', async () => {
    let created: Record<string, unknown> | null = null;
    const findContextHistoryByConversationId = mock(async () => []);
    const conversationRepository = {
      findConversationById: mock(async (id: string) => {
        if (id === parentId) return buildParent({ id: parentId, parentConversationId: rootId }); // requested parent is itself a side chat
        if (id === rootId) return buildParent({ id: rootId, title: 'Chat raiz', parentConversationId: null });
        return { id: childId, messages: [] };
      }),
      findSideChildren: mock(async () => []),
      createConversation: mock(async (data: Record<string, unknown>) => {
        created = data;
        return { id: childId, ...data };
      }),
    };
    const messagesRepository = { findContextHistoryByConversationId };

    const useCase = new CreateSideChatUseCase(logger, conversationRepository as never, messagesRepository as never, buildScope() as never);
    await useCase.execute({ parentConversationId: parentId });

    // Reparented to the root, not the intermediate side chat.
    expect(created?.parentConversationId).toBe(rootId);
    // Snapshot cloned from the root's context, not the intermediate side chat.
    expect(findContextHistoryByConversationId).toHaveBeenCalledWith(rootId, expect.anything());
  });

  it('defaults parentHistoryAccess to true and injects the parent transcript', async () => {
    let created: Record<string, unknown> | null = null;
    const findContextHistoryByConversationId = mock(async () => [{ role: 'user', input: 'Investigate the failure', content: null }]);
    const conversationRepository = {
      findConversationById: mock(async (id: string) => (id === parentId ? buildParent() : { id: childId, messages: [] })),
      findSideChildren: mock(async () => []),
      createConversation: mock(async (data: Record<string, unknown>) => {
        created = data;
        return { id: childId, ...data };
      }),
    };
    const messagesRepository = { findContextHistoryByConversationId };

    const useCase = new CreateSideChatUseCase(logger, conversationRepository as never, messagesRepository as never, buildScope() as never);
    await useCase.execute({ parentConversationId: parentId });

    expect(created?.parentHistoryAccess).toBe(true);
    expect(findContextHistoryByConversationId).toHaveBeenCalledWith(parentId, expect.anything());
    expect(created?.sessionContext).toContain('User: Investigate the failure');
  });

  it('when parentHistoryAccess is false, injects only minimal framing and skips the transcript read', async () => {
    let created: Record<string, unknown> | null = null;
    const findContextHistoryByConversationId = mock(async () => [{ role: 'user', input: 'Investigate the failure', content: null }]);
    const conversationRepository = {
      findConversationById: mock(async (id: string) => (id === parentId ? buildParent() : { id: childId, messages: [] })),
      findSideChildren: mock(async () => []),
      createConversation: mock(async (data: Record<string, unknown>) => {
        created = data;
        return { id: childId, ...data };
      }),
    };
    const messagesRepository = { findContextHistoryByConversationId };

    const useCase = new CreateSideChatUseCase(logger, conversationRepository as never, messagesRepository as never, buildScope() as never);
    await useCase.execute({ parentConversationId: parentId, parentHistoryAccess: false });

    expect(created?.parentHistoryAccess).toBe(false);
    // No history read when access is denied.
    expect(findContextHistoryByConversationId).not.toHaveBeenCalled();
    // Minimal framing present; transcript absent.
    expect(created?.sessionContext).toContain('do NOT have access');
    expect(created?.sessionContext).not.toContain('User: Investigate the failure');
  });
});
