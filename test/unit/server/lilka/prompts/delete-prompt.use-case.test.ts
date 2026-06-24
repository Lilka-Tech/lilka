import { expect, test, describe, mock } from 'bun:test';
import { DeletePromptUseCase } from '@/server/lilka/prompts/domain/use-cases/delete-prompt.use-case';

describe('DeletePromptUseCase', () => {
  test('deletes prompt and its versions', async () => {
    const promptRepository = {
      delete: mock().mockResolvedValue(undefined),
    } as any;
    const promptVersionRepository = {
      deleteByPromptId: mock().mockResolvedValue(undefined),
    } as any;
    
    const useCase = new DeletePromptUseCase(promptRepository, promptVersionRepository);
    
    await useCase.execute('p1');
    
    expect(promptVersionRepository.deleteByPromptId).toHaveBeenCalledWith('p1');
    expect(promptRepository.delete).toHaveBeenCalledWith('p1');
  });
});
