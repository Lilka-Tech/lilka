import { describe, expect, it } from 'bun:test';
import { CreateConversationUseCase } from '@/server/lilka/conversations/domain/use-cases/create-conversation.use-case';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const makeLogger = () => createPinoLoggerMock() as any;

describe('CreateConversationUseCase', () => {
  it('persists projectId when creating a project conversation', async () => {
    const store = new Map<string, any>();
    const repository = {
      create: async (data: any) => {
        const now = new Date();
        const entity = {
          id: crypto.randomUUID(),
          title: data.title,
          kind: data.kind,
          surface: data.surface,
          targetId: data.targetId,
          projectId: data.projectId,
          messages: data.messages,
          pinned: data.pinned,
          createdAt: now,
          updatedAt: now,
        };
        store.set(entity.id, entity);
        return entity;
      },
    };
    const queryById = {
      execute: async (id: string) => [store.get(id) ?? null, null],
    };
    const useCase = new CreateConversationUseCase(makeLogger(), repository as any, queryById as any);
    const projectId = crypto.randomUUID();

    const [conversation, error] = await useCase.execute({
      title: 'Projeto',
      kind: 'agent',
      surface: 'chat',
      targetId: crypto.randomUUID(),
      projectId,
    });

    expect(error).toBeNull();
    expect(conversation?.projectId).toBe(projectId);
  });
});
