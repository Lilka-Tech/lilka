import { describe, expect, it } from 'bun:test';
import { CreateProviderUseCase } from '@/server/lilka/providers/domain/use-cases/create-provider.use-case';
import { CreateProviderSchema, UpdateProviderSchema } from '@/server/lilka/providers/inbound/dtos/provider.dto';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';

describe('CreateProviderUseCase', () => {
  it('rejects blank provider names at the API boundary', () => {
    expect(CreateProviderSchema.safeParse({ name: '   ', baseUrl: 'http://localhost/v1' }).success).toBe(false);
    expect(UpdateProviderSchema.safeParse({ id: '9c8149e1-8c85-4aee-979d-13789b6e8aaf', name: '\t ' }).success).toBe(false);
  });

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

it('rejects reserved custom model provider names', async () => {
  const useCase = new CreateProviderUseCase(
    { info() {} } as any,
    {
      create: async () => {
        throw new Error('should not persist');
      },
    } as any,
  );
  for (const name of ['lilka-free', 'custom-models', 'LILKA-FREE']) {
    await expect(useCase.execute({ name, baseUrl: 'https://synthetic.invalid' })).rejects.toThrow('reservado');
  }
});
