import { expect, test, describe, mock } from 'bun:test';
import { ActivatePromptVersionUseCase } from '@/server/lilka/prompts/domain/use-cases/activate-prompt-version.use-case';

describe('ActivatePromptVersionUseCase', () => {
  test('activates the specified version and deactivates others', async () => {
    const versions = [
      { id: 'v1', promptId: 'p1', isActive: true },
      { id: 'v2', promptId: 'p1', isActive: false },
    ];
    const promptVersionRepository = {
      findById: mock().mockResolvedValue(versions[1]),
      findByPromptId: mock().mockResolvedValue(versions),
      update: mock().mockResolvedValue(undefined),
    } as any;
    
    const useCase = new ActivatePromptVersionUseCase(promptVersionRepository);
    
    await useCase.execute('v2');
    
    expect(promptVersionRepository.findById).toHaveBeenCalledWith('v2');
    expect(promptVersionRepository.findByPromptId).toHaveBeenCalledWith('p1');
    expect(promptVersionRepository.update).toHaveBeenCalledWith('v2', { isActive: true });
    expect(promptVersionRepository.update).toHaveBeenCalledWith('v1', { isActive: false });
  });

  test('throws error if version not found', async () => {
    const promptVersionRepository = {
      findById: mock().mockResolvedValue(null),
    } as any;
    
    const useCase = new ActivatePromptVersionUseCase(promptVersionRepository);
    
    expect(useCase.execute('v3')).rejects.toThrow('Version v3 not found');
  });
});
