import { describe, expect, it } from 'bun:test';
import { CreateConversationUseCase } from '@/server/lilka/conversations/domain/use-cases/create-conversation.use-case';
import type { UUID } from '@/server/shared/types/uuid';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const makeLogger = () => createPinoLoggerMock() as any;

describe('CreateConversationUseCase', () => {
  it('persists projectId when creating a project conversation', async () => {
    const projectId = crypto.randomUUID() as UUID;
    const repository = {
      createConversation: async (data: any) => ({
        id: crypto.randomUUID() as UUID,
        title: data.title,
        kind: data.kind,
        surface: data.surface,
        projectId: data.projectId,
        tigRootId: data.tigRootId,
        messages: [],
        pinned: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      }),
    };
    const useCase = new CreateConversationUseCase(makeLogger(), repository as any, { ensurePrincipal: async () => ({ id: 'tig-principal' }) } as any);

    const conversation = await useCase.execute({
      title: 'Projeto',
      kind: 'agent' as any,
      surface: 'chat' as any,
      projectId,
    });

    expect(conversation.projectId).toBe(projectId);
    expect((conversation as any).tigRootId).toBe('tig-principal');
  });
});
