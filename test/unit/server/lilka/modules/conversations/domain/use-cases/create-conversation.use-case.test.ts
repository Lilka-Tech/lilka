import { describe, expect, it } from 'bun:test';
import { CreateConversationUseCase } from '@/server/lilka/conversations/domain/use-cases/create-conversation.use-case';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const makeLogger = () => createPinoLoggerMock() as any;

describe('CreateConversationUseCase', () => {
  it('persists projectId when creating a project conversation', async () => {
    const projectId = crypto.randomUUID();
    const repository = {
      createConversation: async (data: any) => ({
        id: crypto.randomUUID(),
        title: data.title,
        kind: data.kind,
        surface: data.surface,
        projectId: data.projectId,
        messages: [],
        pinned: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      }),
    };
    const useCase = new CreateConversationUseCase(makeLogger(), repository as any);

    const conversation = await useCase.execute({
      title: 'Projeto',
      kind: 'agent' as any,
      surface: 'chat' as any,
      projectId: projectId as any,
    });

    expect(conversation.projectId).toBe(projectId);
  });
});
