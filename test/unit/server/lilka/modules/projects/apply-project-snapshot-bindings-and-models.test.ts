import { describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { ApplyProjectSnapshotUseCase } from '@/server/lilka/projects/domain/use-cases/apply-project-snapshot.use-case';
import { EMPTY_PROJECT_SNAPSHOT } from '@/server/shared/schemas/project-snapshot.schema';
import { emptyDecisionGraphFallback } from '../../../../../utils/decision-graph.fixture';

describe('ApplyProjectSnapshotUseCase ACP bindings and hook rebinding', () => {
  const projectId = '00000000-0000-4000-8000-000000000001';
  const sourceId = '00000000-0000-4000-8000-000000000081';
  const localId = '00000000-0000-4000-8000-000000000082';
  const ref = `acp-provider:${sourceId}`;

  function fixture() {
    const mappings = new Map<string, string>();
    const writes: string[] = [];
    const agents = new Map<string, any>();
    const project = { id: projectId, name: 'Destination' };
    const useCase = Object.assign(Object.create(ApplyProjectSnapshotUseCase.prototype), {
      _logger: { warn() {}, info() {} },
      projects: {
        findById: async () => project,
        findAll: async () => [project],
        update: async () => {
          writes.push('project');
        },
      },
      refs: {
        resolveMappedLocalId: async (_: string, key: string) => mappings.get(key) ?? null,
        registerMapping: async (value: any) => {
          writes.push('mapping');
          mappings.set(value.harnessRef, value.localId);
        },
      },
      skills: { find: async () => [], findOne: async () => null, create: (value: unknown) => value },
      acpProviders: { findOneBy: async ({ id }: { id: string }) => (id === localId ? { id, name: 'Destination ACP', command: 'local-only' } : null) },
      agents: {
        findAgentById: async (id: string) => agents.get(id),
        createAgent: async (data: any) => {
          writes.push('agent');
          const a = { ...data, id: 'owned-agent' };
          agents.set(a.id, a);
          return a;
        },
        updateAgent: async (id: string, data: any) => {
          writes.push('agent-update');
          const a = { ...agents.get(id), ...data };
          agents.set(id, a);
          return a;
        },
      },
    });
    const snapshot: any = structuredClone(EMPTY_PROJECT_SNAPSHOT);
    snapshot.meta.name = 'Portable';
    snapshot.meta.linkedAgentRefs = ['agent:portable'];
    snapshot.harness.acpProviders = [{ ref, name: 'Source ACP' }];
    snapshot.harness.agents = [
      {
        ref: 'agent:portable',
        name: 'Portable ACP',
        description: 'owned',
        type: 'acp',
        executionSequence: [{ type: 'acp', id: sourceId }],
        toolPermissionRefs: [],
        mcpRefs: [],
        skillRefs: [],
      },
    ];
    return { useCase, snapshot, mappings, writes, agents };
  }

  function hookImportFixture(f: ReturnType<typeof fixture>, targetRef: string) {
    const definitions: any[] = [];
    const actions: any[] = [];
    const diagnostics: any[] = [];
    f.useCase.projectHooks = {
      find: async () => definitions,
      create: (value: any) => value,
      save: async (value: any) => {
        const row = { ...value, id: value.id ?? 'imported-hook' };
        definitions.push(row);
        return row;
      },
      delete: async () => undefined,
    };
    f.useCase.projectHookActions = {
      delete: async () => undefined,
      create: (value: any) => value,
      save: async (value: any) => {
        actions.push(value);
        return value;
      },
    };
    f.useCase.hookDiagnostics = {
      delete: async () => undefined,
      create: (value: any) => value,
      save: async (value: any) => {
        diagnostics.push(value);
        return value;
      },
    };
    f.snapshot.harness.hooks = [
      {
        ref: 'hook:project/session-start',
        event: 'session_start',
        resolution: 'compose',
        enabled: true,
        order: 0,
        condition: null,
        migrationSource: null,
        actions: [
          {
            ref: 'hook:project/run/before/action',
            kind: 'agent',
            enabled: true,
            order: 0,
            condition: null,
            reference: { type: 'agent', ref: targetRef },
            config: { inputTemplate: 'Review this run', timeoutMs: 1000 },
            failurePolicy: { kind: 'continue' },
          },
        ],
      },
    ];
    return { definitions, actions, diagnostics };
  }

  it('rejects an unbound ACP before creating any imported resource', async () => {
    const f = fixture();
    await expect(f.useCase.execute(projectId, f.snapshot)).rejects.toThrow(/conexão ACP/i);
    expect(f.writes).toEqual([]);
  });

  it('binds only an explicitly selected local ACP and preserves it on reapply', async () => {
    const f = fixture();
    await f.useCase.execute(projectId, f.snapshot, { acpBindings: { [ref]: localId } });
    expect(f.agents.get('owned-agent').executionSequence).toEqual([{ type: 'acp', id: localId, registryId: undefined }]);
    expect(f.mappings.get(ref)).toBe(localId);
    await f.useCase.execute(projectId, f.snapshot);
    expect(f.agents.size).toBe(1);
    expect(f.agents.get('owned-agent').executionSequence[0].id).toBe(localId);
  });

  it('ignores legacy embedded decision graphs when applying a portable snapshot', async () => {
    const f = fixture();
    f.snapshot.harness.agents[0].decisionGraph = emptyDecisionGraphFallback();
    await f.useCase.execute(projectId, f.snapshot, { acpBindings: { [ref]: localId } });
    await f.useCase.execute(projectId, f.snapshot);
    expect(f.agents.get('owned-agent').decisionGraph).toBeUndefined();
  });

  it('rejects a deleted or unknown destination binding without writes, including legacy snapshots', async () => {
    const f = fixture();
    delete f.snapshot.harness.acpProviders;
    await expect(f.useCase.execute(projectId, f.snapshot, { acpBindings: { [ref]: sourceId } })).rejects.toThrow(/conexão ACP/i);
    expect(f.writes).toEqual([]);
  });

  it('requires a new explicit choice when a previously mapped local ACP was deleted', async () => {
    const f = fixture();
    await f.useCase.execute(projectId, f.snapshot, { acpBindings: { [ref]: localId } });
    f.writes.length = 0;
    f.useCase.acpProviders.findOneBy = async () => null;
    await expect(f.useCase.execute(projectId, f.snapshot)).rejects.toThrow(/conexão ACP/i);
    expect(f.writes).toEqual([]);
    expect(await f.useCase.describeAcpBindings(projectId, f.snapshot.harness.acpProviders)).toEqual([{ ref, name: 'Source ACP', localId: null }]);
  });

  it('rejects binding selections outside the snapshot and duplicate requirements before writes', async () => {
    const f = fixture();
    await expect(f.useCase.execute(projectId, f.snapshot, { acpBindings: { 'acp-provider:unrelated': localId } })).rejects.toThrow(/not referenced/);
    expect(f.writes).toEqual([]);
    f.snapshot.harness.acpProviders.push({ ...f.snapshot.harness.acpProviders[0] });
    await expect(f.useCase.execute(projectId, f.snapshot, { acpBindings: { [ref]: localId } })).rejects.toThrow(/Duplicate ACP/);
    expect(f.writes).toEqual([]);
  });

  it('requires an explicit project connection even when the requested registry is installed', async () => {
    const f = fixture();
    f.snapshot.harness.acpProviders[0].registryId = 'cursor';
    await expect(f.useCase.execute(projectId, f.snapshot)).rejects.toThrow(/conexão ACP/i);
    expect(f.writes).toEqual([]);
    await f.useCase.execute(projectId, f.snapshot, { acpBindings: { [ref]: localId } });
    expect(f.agents.get('owned-agent').executionSequence[0]).toMatchObject({ id: localId, registryId: 'cursor' });
  });

  it('rebinds a portable Hook Agent Action to the imported local Agent without an ACP binding', async () => {
    const f = fixture();
    f.snapshot.harness.acpProviders = [];
    f.snapshot.harness.agents[0].executionSequence = [];
    const imported = hookImportFixture(f, 'agent:portable');
    await f.useCase.execute(projectId, f.snapshot);
    expect(imported.actions).toHaveLength(1);
    expect(imported.actions[0].config.agent).toEqual({ type: 'agent', id: 'owned-agent' });
    expect(imported.actions[0].enabled).toBe(true);
  });

  it('keeps a missing Hook Agent binding visible but disabled with a diagnostic', async () => {
    const f = fixture();
    f.snapshot.harness.acpProviders = [];
    f.snapshot.meta.linkedAgentRefs = [];
    f.snapshot.harness.agents = [];
    const imported = hookImportFixture(f, 'agent:missing');
    await f.useCase.execute(projectId, f.snapshot);
    expect(imported.actions).toHaveLength(1);
    expect(imported.actions[0].enabled).toBe(false);
    expect(imported.diagnostics).toMatchObject([{ code: 'HOOK_REFERENCE_UNAVAILABLE', ownerId: projectId }]);
  });
});

describe('ApplyProjectSnapshotUseCase authorship import (round-trip)', () => {
  const projectId = '00000000-0000-4000-8000-000000000001';
  const authorId = '11111111-1111-4111-8111-111111111111';

  function createInstance() {
    const savedMessages: any[] = [];
    const instance = Object.create(ApplyProjectSnapshotUseCase.prototype) as any;
    instance.refs = {
      resolveMappedLocalId: async () => null,
      registerMapping: async () => undefined,
      findMappedHarnessRef: async () => null,
    };
    instance.conversations = {
      createConversation: async (payload: any) => ({ id: 'conversation-1', ...payload }),
      updateConversation: async (id: string, payload: any) => ({ id, ...payload }),
    };
    instance.messages = {
      find: async () => [],
      findOneBy: async () => null,
      create: (data: any) => data,
      save: async (data: any) => {
        const row = { id: `message-${savedMessages.length + 1}`, ...data };
        savedMessages.push(row);
        return row;
      },
    };
    return { instance, savedMessages };
  }

  it('persists embedded authorship on imported conversation messages', async () => {
    const { instance, savedMessages } = createInstance();
    const source = {
      ref: 'conversation:authored',
      title: 'Authored chat',
      kind: 'agent',
      surface: 'chat',
      updatedAt: '2026-01-01T00:00:00.000Z',
      messages: [
        {
          ref: 'message:authored',
          role: 'user',
          content: 'hello',
          authorId,
          authorName: 'Ada Lovelace',
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      ],
    };

    await instance.importConversation(projectId, source, new Map<string, string>());

    expect(savedMessages).toHaveLength(1);
    expect(savedMessages[0]).toMatchObject({ actorUserId: authorId, authorName: 'Ada Lovelace' });
  });

  it('keeps foreign authorship frozen (no rewrite) and defaults missing authorship to null', async () => {
    const { instance, savedMessages } = createInstance();
    const source = {
      ref: 'conversation:mixed',
      title: 'Mixed authorship',
      kind: 'agent',
      surface: 'chat',
      updatedAt: '2026-01-01T00:00:00.000Z',
      messages: [
        { ref: 'message:foreign', role: 'user', content: 'from another install', authorId, authorName: 'Remote User', createdAt: '2026-01-01T00:00:00.000Z' },
        { ref: 'message:legacy', role: 'user', content: 'no authorship', createdAt: '2026-01-01T00:00:00.000Z' },
      ],
    };

    await instance.importConversation(projectId, source, new Map<string, string>());

    expect(savedMessages[0]).toMatchObject({ actorUserId: authorId, authorName: 'Remote User' });
    expect(savedMessages[1]).toMatchObject({ actorUserId: null, authorName: null });
  });
});

describe('ApplyProjectSnapshotUseCase custom models and credentials', () => {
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
          { type: 'model', id: modelId },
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
      {
        ref: 'agent:acp',
        name: 'Standalone ACP',
        type: 'acp',
        executionSequence: [{ type: 'acp', id: acpId }],
        toolPermissionRefs: [],
        mcpRefs: [],
        skillRefs: [],
      },
    ];
    return { useCase, snapshot, mappings, agents, models, providers };
  }

  it('imports custom routes, direct selections and standalone ACP agents with new blank local keys and mapped IDs', async () => {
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
      { type: 'model', id: f.mappings.get(`model:${modelId}`) },
    ]);
    const direct = [...f.agents.values()].find((agent) => agent.name === 'Direct');
    expect(direct.executionSequence[0].credentialId).toBe(provider.credentials[0].id);
    const standaloneAcp = [...f.agents.values()].find((agent) => agent.name === 'Standalone ACP');
    expect(standaloneAcp.executionSequence).toEqual([{ type: 'acp', id: localAcp, registryId: undefined }]);
    expect(f.providers.get('unrelated').credentials[0].apiKey).toBe('local-named-secret');
  });

  it('rejects ACP entries inside custom models and ACP fallbacks on agents before writing', async () => {
    const f = fixture();
    f.snapshot.harness.models[0].executionSequence.push({ type: 'acp', id: acpId });
    await expect(f.useCase.execute(projectId, f.snapshot, { acpBindings: { [`acp-provider:${acpId}`]: localAcp } })).rejects.toThrow(
      /não podem participar de modelos personalizados/i,
    );
    expect(f.mappings.size).toBe(0);

    const f2 = fixture();
    f2.snapshot.harness.agents[2].executionSequence.push({ type: 'model', id: modelId });
    await expect(f2.useCase.execute(projectId, f2.snapshot, { acpBindings: { [`acp-provider:${acpId}`]: localAcp } })).rejects.toThrow(
      /não suportam fallback/i,
    );
    expect(f2.mappings.size).toBe(0);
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
    expect(f.agents.size).toBe(3);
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

  it('resolves imported task comment stepRef against agency step mappings', async () => {
    const mappings = new Map<string, string>();
    const savedComments: any[] = [];
    const createdSteps = new Map<string, any>();
    const project = { id: projectId, name: 'Destination' };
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
        findAgentById: async () => null,
        createAgent: async (data: any) => ({ ...data, id: 'agent-local-1' }),
        updateAgent: async (id: string, data: any) => ({ ...data, id }),
      },
      agencies: {
        create: async (data: any) => ({ ...data, id: 'agency-local-1' }),
        update: async (id: string, data: any) => ({ ...data, id }),
      },
      agencyFinalStepService: {
        ensureTerminalSteps: async () => ({
          finalStep: { id: 'step-final-local' },
          failStep: { id: 'step-fail-local' },
        }),
        classifyTerminalStep: (step: { stepKind?: string }) => (step.stepKind === 'final' ? 'final' : step.stepKind === 'fail' ? 'fail' : null),
      },
      steps: {
        create: async (data: any) => {
          const row = { ...data, id: 'step-planner-local' };
          createdSteps.set(row.id, row);
          return row;
        },
        update: async (data: any) => {
          const row = { ...(createdSteps.get(data.id) ?? {}), ...data };
          createdSteps.set(row.id, row);
          return row;
        },
        findByAgency: async () => [...createdSteps.values()],
        delete: async () => undefined,
      },
      tasks: {
        findOne: async () => null,
        create: (data: any) => data,
        save: async (data: any) => ({ ...data, id: 'task-local-1' }),
      },
      comments: {
        findOne: async () => null,
        create: (data: any) => data,
        save: async (data: any) => {
          const row = { ...data, id: 'comment-local-1' };
          savedComments.push(row);
          return row;
        },
      },
    });

    const snapshot: any = structuredClone(EMPTY_PROJECT_SNAPSHOT);
    snapshot.meta.name = 'Portable';
    snapshot.meta.linkedAgentRefs = ['agent:planner'];
    snapshot.meta.linkedAgencyRefs = ['agency:line'];
    snapshot.harness.agents = [
      {
        ref: 'agent:planner',
        name: 'Planner',
        type: 'internal',
        toolPermissionRefs: [],
        mcpRefs: [],
        skillRefs: [],
      },
    ];
    snapshot.harness.agencies = [
      {
        ref: 'agency:line',
        name: 'Line',
        description: 'Loop',
        outputFormat: 'md',
        entryStepRef: 'step:planner',
        steps: [
          {
            ref: 'step:planner',
            name: 'Planejador',
            stepKind: 'normal',
            agentRef: 'agent:planner',
            allowedNextStepRefs: [],
            maxRetries: 3,
          },
        ],
      },
    ];
    snapshot.tasks.items = [
      {
        ref: 'task:1',
        type: 'agency',
        status: 'completed',
        input: 'go',
        agencyRef: 'agency:line',
        createdAt: '2026-12-27T18:00:00.000Z',
        updatedAt: '2026-12-27T18:00:00.000Z',
      },
    ];
    snapshot.tasks.comments = [
      {
        ref: 'comment:1',
        taskRef: 'task:1',
        stepRef: 'step:planner',
        attempt: 1,
        authorType: 'agent',
        body: 'Verified root cause.',
        evidence: [],
        executionScope: null,
        createdAt: '2026-12-27T18:00:00.000Z',
      },
    ];

    await useCase.execute(projectId, snapshot);

    expect(savedComments).toHaveLength(1);
    expect(savedComments[0]).toMatchObject({
      taskId: 'task-local-1',
      stepId: 'step-planner-local',
      body: 'Verified root cause.',
    });
  });
});
