import { describe, expect, it, mock } from 'bun:test';
import { CreateTemplateUseCase } from '@/server/lilka/conversation-templates/domain/use-cases/create-template.use-case';

describe('CreateTemplateUseCase', () => {
  it('delegates creation to the repository', async () => {
    const created = { id: 'tpl-1', projectId: 'p-1', name: 'Test', starterPrompt: 'Hi' };
    const createMock = mock(() => Promise.resolve(created));
    const repository = { create: createMock } as any;
    const useCase = new CreateTemplateUseCase(repository);

    const result = await useCase.execute({ projectId: 'p-1', name: 'Test', starterPrompt: 'Hi' });

    expect(createMock).toHaveBeenCalledWith({ projectId: 'p-1', name: 'Test', starterPrompt: 'Hi' });
    expect(result).toEqual(created);
  });
});
