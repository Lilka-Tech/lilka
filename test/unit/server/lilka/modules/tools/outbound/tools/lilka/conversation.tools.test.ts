import { describe, expect, it, mock } from 'bun:test';
import { ConversationTools } from '@/server/lilka/tools/outbound/tools/lilka/conversation.tools';

function createConversationTools(conversation: { id: string; projectId: string; title: string } | null) {
  const registeredTools = new Map<string, any>();
  const conversationRepo = {
    findOne: mock(async () => conversation),
    update: mock(async () => ({ affected: 1 })),
  };
  const tools = new ConversationTools(
    { register: mock((name: string, definition: any) => registeredTools.set(name, definition)) } as any,
    conversationRepo as any,
    {} as any,
  );
  tools.registerAll();
  return { registeredTools, conversationRepo };
}

describe('ConversationTools', () => {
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
});
