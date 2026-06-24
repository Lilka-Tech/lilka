import { expect, test, describe, mock } from 'bun:test';
import { CreatePromptUseCase } from '@/server/lilka/prompts/domain/use-cases/create-prompt.use-case';

describe('CreatePromptUseCase', () => {
  test('creates a prompt and its first version', async () => {
    const promptRepository = {
      create: mock().mockResolvedValue({ id: 'p1', name: 'My Prompt', projectId: 'proj1' }),
    } as any;
    
    const createPromptVersionUseCase = {
      execute: mock().mockResolvedValue({ id: 'v1', promptId: 'p1' }),
    } as any;
    
    const useCase = new CreatePromptUseCase(promptRepository, createPromptVersionUseCase);
    
    const result = await useCase.execute({
      name: 'My Prompt',
      projectId: 'proj1',
      content: 'Hello {{name}}',
      variables: [{ name: 'name' }]
    });
    
    expect(result).toEqual({ id: 'p1', name: 'My Prompt', projectId: 'proj1' });
    expect(promptRepository.create).toHaveBeenCalledWith({
      name: 'My Prompt',
      description: undefined,
      projectId: 'proj1',
    });
    expect(createPromptVersionUseCase.execute).toHaveBeenCalledWith({
      promptId: 'p1',
      content: 'Hello {{name}}',
      variables: [{ name: 'name' }],
      isActive: true,
    });
  });
});
