import { expect, it } from 'bun:test';
import { AcpProviderResponseSchema, toAcpProviderResponse, UpdateAcpProviderSchema } from '@/server/lilka/acps/inbound/dtos/acp-provider.dto';

const provider = {
  id: '00000000-0000-4000-8000-000000000501',
  name: 'QA',
  command: 'qa-acp',
  envData: { API_KEY: 'secret-that-must-stay-local', TOKEN: 'second-secret' },
  lastTestError: 'rejected secret-that-must-stay-local',
  createdAt: new Date(),
  updatedAt: new Date(),
} as any;
it('redacts stored values from public provider responses and diagnostic text', () => {
  const response = toAcpProviderResponse(provider);
  expect(response.envKeys).toEqual(['API_KEY', 'TOKEN']);
  expect(JSON.stringify(response)).not.toContain('secret-that-must-stay-local');
  expect(JSON.stringify(response)).not.toContain('second-secret');
  expect(response).not.toHaveProperty('envData');
  expect(AcpProviderResponseSchema.parse(response)).not.toHaveProperty('envData');
});
it('accepts preservation without exposing values and retains explicit legacy replacement semantics', () => {
  expect(UpdateAcpProviderSchema.parse({ id: provider.id, preserveEnvKeys: ['API_KEY'], envData: { TOKEN: 'candidate' } })).toMatchObject({
    preserveEnvKeys: ['API_KEY'],
    envData: { TOKEN: 'candidate' },
  });
  expect(UpdateAcpProviderSchema.parse({ id: provider.id, envData: {} })).not.toHaveProperty('preserveEnvKeys');
});

it('redacts list, get, create, update, install, test and delete router responses', async () => {
  const { AcpRouter } = await import('@/server/lilka/acps/inbound/routers/acp.router');
  const router = Object.assign(Object.create(AcpRouter.prototype), {
    logger: { info() {} },
    queryAcpProvidersUseCase: { execute: async () => [provider] },
    queryAcpProviderByIdUseCase: { execute: async () => provider },
    createAcpProviderUseCase: { execute: async () => provider },
    updateAcpProviderUseCase: { execute: async () => provider },
    deleteAcpProviderUseCase: { execute: async () => provider },
    installFromRegistryUseCase: { execute: async () => provider },
    testAcpProviderUseCase: { execute: async () => ({ ok: false, error: provider.lastTestError, provider, configOptions: [], modes: null }) },
  });
  const responses = [
    await router.queryAcpProviders(),
    await router.queryAcpProviderById({ id: provider.id }),
    await router.createAcpProvider({ name: 'QA', command: 'qa' }),
    await router.updateAcpProvider({ id: provider.id, preserveEnvKeys: ['API_KEY'] }),
    await router.deleteAcpProvider({ id: provider.id }),
    await router.installFromRegistry({ registryId: 'qa' }),
    await router.testAcpProvider({ id: provider.id }),
  ];
  for (const response of responses) {
    expect(JSON.stringify(response)).not.toContain('secret-that-must-stay-local');
    expect(JSON.stringify(response)).not.toContain('second-secret');
    expect(JSON.stringify(response)).not.toContain('envData');
  }
});
