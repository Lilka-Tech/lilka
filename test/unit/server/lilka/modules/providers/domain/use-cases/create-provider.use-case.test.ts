import { describe, expect, it } from 'bun:test';
import { CreateProviderUseCase } from '@/server/lilka/providers/domain/use-cases/create-provider.use-case';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';

describe('CreateProviderUseCase', () => {
  it('persists the provider via the repository', async () => {
    let createdData: any = null;
    const loggerMock = { setContext: () => {}, info: () => {}, debug: () => {} };
    const repoMock = {
      create: async (data: any) => {
        createdData = data;
        return { ...data, id: 'p-new' };
      },
    };

    const useCase = new CreateProviderUseCase(loggerMock as any, repoMock as any);
    const result = await useCase.execute({
      name: ProviderName.OPENAI,
      baseUrl: 'https://api.openai.com',
    });

    expect(createdData.name).toBe(ProviderName.OPENAI);
    expect(result.id).toBe('p-new');
  });
});
