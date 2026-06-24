import { expect, test, describe, mock } from 'bun:test';
import { CreatePromptVersionUseCase } from '@/server/lilka/prompts/domain/use-cases/create-prompt-version.use-case';

describe('CreatePromptVersionUseCase', () => {
  test('creates a new version and activates it if it is the first one', async () => {
    const promptVersionRepository = {
      findByPromptId: mock().mockResolvedValue([]),
      create: mock().mockResolvedValue({ id: 'v1', promptId: 'p1', isActive: true, version: 1 }),
    } as any;
    
    const activatePromptVersionUseCase = {
      execute: mock().mockResolvedValue(undefined),
    } as any;
    
    const useCase = new CreatePromptVersionUseCase(promptVersionRepository, activatePromptVersionUseCase);
    
    const result = await useCase.execute({
      promptId: 'p1',
      content: 'content',
    });
    
    expect(promptVersionRepository.create).toHaveBeenCalledWith({
      promptId: 'p1',
      content: 'content',
      variables: null,
      version: 1,
      isActive: true,
    });
    expect(activatePromptVersionUseCase.execute).not.toHaveBeenCalled();
    expect(result.id).toBe('v1');
  });

  test('creates a new version and activates it if requested', async () => {
    const existingVersions = [
      { id: 'v1', promptId: 'p1', version: 1, isActive: true }
    ];
    const newVersion = { id: 'v2', promptId: 'p1', version: 2, isActive: true };
    const promptVersionRepository = {
      findByPromptId: mock().mockResolvedValue(existingVersions),
      create: mock().mockResolvedValue(newVersion),
    } as any;
    
    const activatePromptVersionUseCase = {
      execute: mock().mockResolvedValue(undefined),
    } as any;
    
    const useCase = new CreatePromptVersionUseCase(promptVersionRepository, activatePromptVersionUseCase);
    
    const result = await useCase.execute({
      promptId: 'p1',
      content: 'content 2',
      isActive: true,
    });
    
    expect(promptVersionRepository.create).toHaveBeenCalledWith({
      promptId: 'p1',
      content: 'content 2',
      variables: null,
      version: 2,
      isActive: true,
    });
    expect(activatePromptVersionUseCase.execute).toHaveBeenCalledWith('v2');
    expect(result.isActive).toBe(true);
  });
});
