import { describe, expect, it, mock } from 'bun:test';
import { ConversationTools } from '@/server/lilka/tools/outbound/tools/lilka/conversation.tools';

function createConversationTools(
  conversation: { id: string; projectId: string; title: string } | null,
  options: { candidates?: any[]; messages?: any[]; readMessages?: any[]; moduleRef?: any; source?: any } = {},
) {
  const registeredTools = new Map<string, any>();
  const builder: any = {
    where: mock(() => builder),
    andWhere: mock(() => builder),
    orderBy: mock(() => builder),
    addOrderBy: mock(() => builder),
    take: mock(() => builder),
    getMany: mock(async () => options.candidates ?? []),
  };
  const conversationRepo = {
    findOne: mock(async (query: any) => (query.where.id === 'source-1' ? options.source : conversation)),
    update: mock(async () => ({ affected: 1 })),
    createQueryBuilder: mock(() => builder),
  };
  const messageRepo = {
    find: mock(async () => options.messages ?? []),
    findAndCount: mock(async () => [options.readMessages ?? [], options.readMessages?.length ?? 0]),
  };
  const tools = new ConversationTools(
    { register: mock((name: string, definition: any) => registeredTools.set(name, definition)) } as any,
    conversationRepo as any,
    messageRepo as any,
    options.moduleRef,
  );
  tools.registerAll();
  return { registeredTools, conversationRepo, messageRepo };
}

describe('ConversationTools', () => {
  it('sends a message to an agent-bound conversation in the active project', async () => {
    const conversation = { id: 'conversation-1', projectId: 'project-1', title: 'Target', targetId: 'agent-1' };
    const start = mock(async () => ({ runId: 'run-1', status: 'pending' }));
    const moduleRef = { get: mock(() => ({ start })) };
    const { registeredTools, conversationRepo } = createConversationTools(conversation, { moduleRef, source: { id: 'source-1', title: 'Sender' } });

    const result = await registeredTools.get('send_message_to_conversation').execute({
      conversationId: conversation.id,
      message: '  Please continue  ',
      __activeConversationId: 'source-1',
      __activeProjectId: conversation.projectId,
    });

    expect(conversationRepo.findOne).toHaveBeenCalledWith({ where: { id: conversation.id, projectId: conversation.projectId } });
    expect(start).toHaveBeenCalledWith({
      conversationId: conversation.id,
      agentId: conversation.targetId,
      userPrompt: 'Please continue',
      conversationMessage: {
        sourceConversationId: 'source-1',
        sourceConversationTitle: 'Sender',
        targetConversationId: conversation.id,
        targetConversationTitle: 'Target',
        message: 'Please continue',
      },
      projectId: conversation.projectId,
      lifecycleTrigger: 'manual',
    });
    expect(result).toMatchObject({
      success: true,
      entity: 'conversation',
      action: 'message_sent',
      id: conversation.id,
      conversationMessage: { sourceConversationTitle: 'Sender', targetConversationTitle: 'Target', message: 'Please continue' },
    });
  });

  it('rejects a missing source or a source outside the active project without starting a run', async () => {
    const conversation = { id: 'conversation-1', projectId: 'project-1', title: 'Target', targetId: 'agent-1' };
    const start = mock(async () => ({ runId: 'run-1', status: 'pending' }));
    const { registeredTools, conversationRepo } = createConversationTools(conversation, { moduleRef: { get: () => ({ start }) } });
    const execute = registeredTools.get('send_message_to_conversation').execute;
    await expect(execute({ conversationId: conversation.id, message: 'hi', __activeProjectId: 'project-1' })).rejects.toThrow(
      'There is no active conversation to send from',
    );
    await expect(
      execute({ conversationId: conversation.id, message: 'hi', __activeProjectId: 'project-1', __activeConversationId: 'source-1' }),
    ).rejects.toThrow('Source conversation was not found in the active project');
    expect(conversationRepo.findOne).toHaveBeenCalledWith({ where: { id: 'source-1', projectId: 'project-1' } });
    expect(start).not.toHaveBeenCalled();
  });

  it('renames the active conversation without requiring its ID from the agent', async () => {
    const conversation = { id: 'conversation-1', projectId: 'project-1', title: 'Old title' };
    const { registeredTools, conversationRepo } = createConversationTools(conversation);

    const result = await registeredTools.get('rename_current_conversation').execute({
      title: '  Current   work  ',
      __activeConversationId: conversation.id,
      __activeProjectId: conversation.projectId,
    });

    expect(conversationRepo.update).toHaveBeenCalledWith({ id: conversation.id, projectId: conversation.projectId }, { title: 'Current work' });
    expect(result).toMatchObject({ success: true, entity: 'conversation', action: 'title-updated', id: conversation.id, name: 'Current work' });
  });

  it('updates a conversation title only inside the active project', async () => {
    const conversation = { id: 'conversation-1', projectId: 'project-1', title: 'Old title' };
    const { registeredTools, conversationRepo } = createConversationTools(conversation);

    const result = await registeredTools.get('update_conversation_title').execute({
      conversationId: conversation.id,
      title: '  A better   title  ',
      __activeProjectId: conversation.projectId,
    });

    expect(conversationRepo.findOne).toHaveBeenCalledWith({ where: { id: conversation.id, projectId: conversation.projectId } });
    expect(conversationRepo.update).toHaveBeenCalledWith({ id: conversation.id, projectId: conversation.projectId }, { title: 'A better title' });
    expect(result).toMatchObject({ success: true, entity: 'conversation', action: 'title-updated', id: conversation.id, name: 'A better title' });
  });

  it('rejects conversations outside the active project', async () => {
    const { registeredTools, conversationRepo } = createConversationTools(null);

    await expect(
      registeredTools.get('update_conversation_title').execute({
        conversationId: 'conversation-2',
        title: 'Not allowed',
        __activeProjectId: 'project-1',
      }),
    ).rejects.toThrow('Conversation is not accessible from the active project');
    expect(conversationRepo.update).not.toHaveBeenCalled();
  });

  it('searches structured terms with accents, typo tolerance and deterministic ranking', async () => {
    const first = {
      id: 'conversation-1',
      projectId: 'project-1',
      title: 'Planejamento João',
      archived: false,
      kind: 'agent',
      surface: 'chat',
      updatedAt: new Date('2026-01-02'),
      createdAt: new Date('2026-01-01'),
    };
    const second = { ...first, id: 'conversation-2', title: 'Outro assunto', updatedAt: new Date('2026-01-03') };
    const { registeredTools } = createConversationTools(first, {
      candidates: [second, first],
      messages: [
        { id: 'message-1', conversationId: first.id, content: 'Decisão exclusiva sobre integração', createdAt: new Date() },
        { id: 'message-2', conversationId: second.id, content: 'Texto sem relação', createdAt: new Date() },
      ],
    });

    const result = await registeredTools.get('search_conversations').execute({
      projectId: 'forged-project',
      terms: ['joao', 'integrcao'],
      mode: 'and',
      __activeProjectId: 'project-1',
    });

    expect(result.total).toBe(1);
    expect(result.conversations[0]).toMatchObject({
      id: first.id,
      matchedTerms: ['joao', 'integrcao'],
      matchMessageId: 'message-1',
    });
  });

  it('treats pipe queries as OR and includes legacy archived conversations', async () => {
    const candidate = {
      id: 'conversation-1',
      projectId: 'project-1',
      title: 'Nome dois',
      archived: true,
      kind: 'agent',
      surface: 'chat',
      updatedAt: new Date(),
      createdAt: new Date(),
    };
    const { registeredTools, conversationRepo } = createConversationTools(candidate, { candidates: [candidate] });

    const result = await registeredTools.get('search_conversations').execute({
      query: 'nome1|nome2',
      projectId: 'ignored',
      __activeProjectId: 'project-1',
      includeArchived: true,
    });

    expect(result.total).toBe(1);
    expect(result.query).toMatchObject({ terms: ['nome1', 'nome2'], mode: 'or' });
    const builder = conversationRepo.createQueryBuilder.mock.results[0].value;
    expect(builder.andWhere).not.toHaveBeenCalled();
    expect(result.conversations[0].id).toBe(candidate.id);
    expect(registeredTools.get('search_conversations').parametersSchema.properties).toHaveProperty('includeArchived');
  });

  it('reads recent messages with a cursor and reports truncation', async () => {
    const conversation = { id: 'conversation-1', projectId: 'project-1', title: 'Long thread' };
    const newest = { id: 'message-2', conversationId: conversation.id, role: 'assistant', content: 'x'.repeat(4100), createdAt: new Date('2026-01-02') };
    const older = { id: 'message-1', conversationId: conversation.id, role: 'user', content: 'older', createdAt: new Date('2026-01-01') };
    const { registeredTools, messageRepo } = createConversationTools(conversation, { readMessages: [newest, older] });

    const result = await registeredTools.get('read_conversation_messages').execute({
      conversationId: conversation.id,
      projectId: 'forged',
      limit: 2,
      cursor: 0,
      __activeProjectId: conversation.projectId,
    });

    expect(messageRepo.findAndCount).toHaveBeenCalled();
    expect(result.messages.map((message: any) => message.id)).toEqual(['message-1', 'message-2']);
    expect(result.messages[1]).toMatchObject({ truncated: true, contentLength: 4100 });
  });
});
