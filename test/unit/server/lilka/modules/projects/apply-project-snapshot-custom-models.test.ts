import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { ApplyProjectSnapshotUseCase } from '@/server/lilka/projects/domain/use-cases/apply-project-snapshot.use-case';
import { EMPTY_PROJECT_SNAPSHOT } from '@/server/shared/schemas/project-snapshot.schema';

const projectId = '00000000-0000-4000-8000-000000000001';
const keyId = '00000000-0000-4000-8000-000000000011';
const modelId = '00000000-0000-4000-8000-000000000012';
const customId = '00000000-0000-4000-8000-000000000013';
const acpId = '00000000-0000-4000-8000-000000000014';
const localAcp = '00000000-0000-4000-8000-000000000015';

function fixture() {
  const mappings = new Map<string, string>();
  const project = { id: projectId, name: 'Destination' };
  const agents = new Map<string, any>();
  const models = new Map<string, any>();
  const providers = new Map<string, any>();
  // An unrelated destination provider/key must never become the imported credential.
  providers.set('unrelated', {
    id: 'unrelated',
    name: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    apiKey: 'local-primary-secret',
    credentials: [{ id: keyId, name: 'Work', apiKey: 'local-named-secret' }],
  });
  const useCase = Object.assign(Object.create(ApplyProjectSnapshotUseCase.prototype), {
    _logger: { warn() {}, info() {} },
    projects: { findById: async () => project, findAll: async () => [project], update: async () => undefined },
    refs: {
      resolveMappedLocalId: async (_: string, ref: string) => mappings.get(ref) ?? null,
      registerMapping: async (value: any) => {
        mappings.set(value.harnessRef, value.localId);
      },
    },
    skills: { find: async () => [], findOne: async () => null, create: (value: unknown) => value },
    agents: {
      findAgentById: async (id: string) => agents.get(id),
      createAgent: async (data: any) => {
        const row = { ...data, id: randomUUID() };
        agents.set(row.id, row);
        return row;
      },
      updateAgent: async (id: string, data: any) => {
        const row = { ...agents.get(id), ...data };
        agents.set(id, row);
        return row;
      },
    },
    providers: {
      findById: async (id: string) => providers.get(id) ?? null,
      create: async (data: any) => {
        const row = { ...data, id: randomUUID() };
        providers.set(row.id, row);
        return row;
      },
      update: async (id: string, data: any) => {
        providers.set(id, { ...providers.get(id), ...data });
      },
    },
    models: {
      findAll: async () => [...models.values()],
      findById: async (id: string) => models.get(id) ?? null,
      create: async (data: any) => {
        const row = { ...data, provider: providers.get(data.providerId), id: randomUUID() };
        models.set(row.id, row);
        return row;
      },
      update: async (id: string, data: any) => {
        models.set(id, { ...models.get(id), ...data });
      },
    },
    acpProviders: { findOneBy: async ({ id }: { id: string }) => (id === localAcp ? { id, name: 'Local ACP' } : null) },
  });
  const snapshot: any = structuredClone(EMPTY_PROJECT_SNAPSHOT);
  snapshot.meta.name = 'Portable';
  snapshot.harness.providers = [
    { ref: 'provider:remote', name: 'openai', baseUrl: 'https://api.openai.com/v1', credentials: [{ id: keyId, name: 'Work' }], authFields: [] },
    { ref: 'provider:custom', name: 'custom-models', baseUrl: 'https://custom.invalid', authFields: [] },
  ];
  snapshot.harness.models = [
    {
      ref: `model:${customId}`,
      providerRef: 'provider:custom',
      name: 'Portable route',
      executionSequence: [
        { type: 'model', id: modelId, credentialId: keyId },
        { type: 'acp', id: acpId },
      ],
    },
    { ref: `model:${modelId}`, providerRef: 'provider:remote', name: 'gpt-concrete' },
  ];
  snapshot.harness.acpProviders = [{ ref: `acp-provider:${acpId}`, name: 'Remote ACP' }];
  snapshot.harness.agents = [
    {
      ref: 'agent:custom',
      name: 'Custom',
      type: 'internal',
      executionSequence: [{ type: 'model', id: customId }],
      toolPermissionRefs: [],
      mcpRefs: [],
      skillRefs: [],
    },
    {
      ref: 'agent:direct',
      name: 'Direct',
      type: 'internal',
      executionSequence: [{ type: 'model', id: modelId, credentialId: keyId }],
      toolPermissionRefs: [],
      mcpRefs: [],
      skillRefs: [],
    },
  ];
  return { useCase, snapshot, mappings, agents, models, providers };
}

it('imports custom routes and direct selections with new blank local keys and mapped model/ACP IDs', async () => {
  const f = fixture();
  await f.useCase.execute(projectId, f.snapshot, { acpBindings: { [`acp-provider:${acpId}`]: localAcp } });
  const provider = f.providers.get(f.mappings.get('provider:remote')!)!;
  expect(provider.id).not.toBe('unrelated');
  expect(provider.apiKey).toBe('');
  expect(provider.configurationRequired).toBe(true);
  expect(provider.credentials).toHaveLength(1);
  expect(provider.credentials[0]).toMatchObject({ name: 'Work', apiKey: '' });
  expect(provider.credentials[0].id).not.toBe(keyId);
  const custom = f.models.get(f.mappings.get(`model:${customId}`)!)!;
  expect(custom.executionSequence).toEqual([
    { type: 'model', id: f.mappings.get(`model:${modelId}`), credentialId: provider.credentials[0].id },
    { type: 'acp', id: localAcp, registryId: undefined },
  ]);
  const direct = [...f.agents.values()].find((agent) => agent.name === 'Direct');
  expect(direct.executionSequence[0].credentialId).toBe(provider.credentials[0].id);
  expect(f.providers.get('unrelated').credentials[0].apiKey).toBe('local-named-secret');
});

it('reapplying the same origin preserves configured local secrets and unrelated keys', async () => {
  const f = fixture();
  const bindings = { [`acp-provider:${acpId}`]: localAcp };
  await f.useCase.execute(projectId, f.snapshot, { acpBindings: bindings });
  const localProviderId = f.mappings.get('provider:remote')!;
  const provider = f.providers.get(localProviderId)!;
  const localKeyId = provider.credentials[0].id;
  provider.credentials[0].apiKey = 'configured-after-import';
  provider.credentials.push({ id: randomUUID(), name: 'Other', apiKey: 'other-secret' });
  provider.apiKey = 'configured-primary';
  await f.useCase.execute(projectId, f.snapshot);
  const updated = f.providers.get(localProviderId)!;
  expect(updated.credentials).toHaveLength(2);
  expect(updated.credentials[0]).toMatchObject({ id: localKeyId, apiKey: 'configured-after-import' });
  expect(updated.apiKey).toBe('configured-primary');
  expect(updated.credentials[1].apiKey).toBe('other-secret');
  expect(f.agents.size).toBe(2);
  expect(f.models.size).toBe(2);
});

it('rejects missing credential metadata or nested custom targets before writing', async () => {
  const f = fixture();
  f.snapshot.harness.providers[0].credentials = [];
  await expect(f.useCase.execute(projectId, f.snapshot)).rejects.toThrow('credential metadata');
  expect(f.mappings.size).toBe(0);
  f.snapshot.harness.providers[0].credentials = [{ id: keyId, name: 'Work' }];
  f.snapshot.harness.models[0].executionSequence[0].id = customId;
  await expect(f.useCase.execute(projectId, f.snapshot)).rejects.toThrow('generativo concreto');
  expect(f.mappings.size).toBe(0);
});

it('creates blank credentials and new model identities when the mapped provider endpoint changes', async () => {
  const f = fixture();
  await f.useCase.execute(projectId, f.snapshot, { acpBindings: { [`acp-provider:${acpId}`]: localAcp } });
  const oldProviderId = f.mappings.get('provider:remote')!;
  const oldModelId = f.mappings.get(`model:${modelId}`)!;
  const oldProvider = f.providers.get(oldProviderId)!;
  oldProvider.apiKey = 'private-primary';
  oldProvider.credentials[0].apiKey = 'private-named';
  const oldKeyId = oldProvider.credentials[0].id;
  f.snapshot.harness.providers[0].baseUrl = 'https://another-endpoint.invalid/v1';
  await f.useCase.execute(projectId, f.snapshot);
  const newProviderId = f.mappings.get('provider:remote')!;
  const newModelId = f.mappings.get(`model:${modelId}`)!;
  expect(newProviderId).not.toBe(oldProviderId);
  expect(newModelId).not.toBe(oldModelId);
  const imported = f.providers.get(newProviderId)!;
  expect(imported.apiKey).toBe('');
  expect(imported.configurationRequired).toBe(true);
  expect(imported.credentials[0].apiKey).toBe('');
  expect(imported.credentials[0].id).not.toBe(oldKeyId);
  expect(f.providers.get(oldProviderId).apiKey).toBe('private-primary');
  expect(f.providers.get(oldProviderId).credentials[0].apiKey).toBe('private-named');
  const route = f.models.get(f.mappings.get(`model:${customId}`)!)!;
  expect(route.executionSequence[0].id).toBe(newModelId);
  expect(route.executionSequence[0].credentialId).toBe(imported.credentials[0].id);
});

it('rejects duplicate portable credential IDs before writing mappings', async () => {
  const f = fixture();
  f.snapshot.harness.providers[0].credentials.push({ id: keyId, name: 'Other' });
  await expect(f.useCase.execute(projectId, f.snapshot)).rejects.toThrow('credential IDs are duplicated');
  expect(f.mappings.size).toBe(0);
});

it('keeps local credentials when export only normalizes the root URL slash', async () => {
  const f = fixture();
  f.snapshot.harness.providers[0].baseUrl = 'https://api.openai.com';
  await f.useCase.execute(projectId, f.snapshot, { acpBindings: { [`acp-provider:${acpId}`]: localAcp } });
  const providerId = f.mappings.get('provider:remote')!;
  f.providers.get(providerId).credentials[0].apiKey = 'local-configured';
  f.snapshot.harness.providers[0].baseUrl = 'https://api.openai.com/';
  await f.useCase.execute(projectId, f.snapshot);
  expect(f.mappings.get('provider:remote')).toBe(providerId);
  expect(f.providers.get(providerId).credentials[0].apiKey).toBe('local-configured');
});

it('preserves locally configured URL authentication while matching the same portable endpoint', async () => {
  const f = fixture();
  f.snapshot.harness.providers[0].baseUrl = 'https://api.openai.com/v1?api_key=&region=us';
  await f.useCase.execute(projectId, f.snapshot, { acpBindings: { [`acp-provider:${acpId}`]: localAcp } });
  const providerId = f.mappings.get('provider:remote')!;
  f.providers.get(providerId).baseUrl = 'https://local-user:local-password@api.openai.com/v1?api_key=local-query-secret&region=us';
  f.providers.get(providerId).credentials[0].apiKey = 'local-named-secret';
  await f.useCase.execute(projectId, f.snapshot);
  expect(f.mappings.get('provider:remote')).toBe(providerId);
  expect(f.providers.get(providerId).baseUrl).toBe('https://local-user:local-password@api.openai.com/v1?api_key=local-query-secret&region=us');
  expect(f.providers.get(providerId).credentials[0].apiKey).toBe('local-named-secret');
});

for (const providerName of ['custom-models', 'lilka-free']) {
  it(`imports automatic Lilka Free from ${providerName} as a custom model without requiring a fixed sequence`, async () => {
    const f = fixture();
    f.snapshot.harness.providers[1].name = providerName;
    f.snapshot.harness.models[0].name = 'Lilka Free';
    delete f.snapshot.harness.models[0].executionSequence;
    await f.useCase.execute(projectId, f.snapshot, { acpBindings: { [`acp-provider:${acpId}`]: localAcp } });
    const imported = f.models.get(f.mappings.get(`model:${customId}`)!)!;
    expect(imported.name).toBe('Lilka Free');
    expect(imported.provider.name).toBe('custom-models');
    expect(imported.executionSequence?.length ?? 0).toBe(0);
    expect([...f.providers.values()].some((provider) => provider.name === 'lilka-free')).toBe(false);
  });
}

it('imports router candidates, System 1 decision and synthesis with local identities and explicit blank keys', async () => {
  const f = fixture();
  delete f.snapshot.harness.models[0].executionSequence;
  const judgeId = '00000000-0000-4000-8000-000000000099';
  f.snapshot.harness.models.push({ ref: `model:${judgeId}`, providerRef: 'provider:remote', name: 'system1', interactionKind: 'choice' });
  f.snapshot.harness.models[0].routerConfig = {
    version: 1,
    candidates: [{ type: 'model', id: modelId, credentialId: keyId }],
    decisionModel: { type: 'model', id: judgeId },
    synthesisModel: { type: 'model', id: modelId, credentialId: keyId },
    mode: 'auto',
    timeoutMs: 1000,
    decisionTimeoutMs: 1000,
    maxOutputTokens: 1000,
    criteria: 'Correção',
  };
  await f.useCase.execute(projectId, f.snapshot, { acpBindings: { [`acp-provider:${acpId}`]: localAcp } });
  const router = f.models.get(f.mappings.get(`model:${customId}`)!)!.routerConfig;
  const localProvider = f.providers.get(f.mappings.get('provider:remote')!)!;
  expect(router.candidates).toEqual([{ type: 'model', id: f.mappings.get(`model:${modelId}`), credentialId: localProvider.credentials[0].id }]);
  expect(router.decisionModel).toEqual({ type: 'model', id: f.mappings.get(`model:${judgeId}`) });
  expect(router.synthesisModel).toEqual(router.candidates[0]);
  expect(localProvider.credentials[0].apiKey).toBe('');
});
