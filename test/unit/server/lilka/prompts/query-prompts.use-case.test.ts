import { expect, test, describe, mock } from 'bun:test';
import { QueryPromptsUseCase } from '@/server/lilka/prompts/domain/use-cases/query-prompts.use-case';

describe('QueryPromptsUseCase', () => {
  test('returns prompts for a given project id', async () => {
    const promptRepository = {
      findByProjectId: mock().mockResolvedValue([{ id: 'p1', projectId: 'proj1' }]),
    } as any;
    
    const useCase = new QueryPromptsUseCase(promptRepository);
    const result = await useCase.execute('proj1');
    
    expect(result).toEqual([{ id: 'p1', projectId: 'proj1' }]);
    expect(promptRepository.findByProjectId).toHaveBeenCalledWith('proj1');
  });
});
