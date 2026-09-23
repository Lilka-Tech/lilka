import { expect, it } from 'bun:test';
import { ApplyProjectSnapshotUseCase } from '@/server/lilka/projects/domain/use-cases/apply-project-snapshot.use-case';
import { EMPTY_PROJECT_SNAPSHOT } from '@/server/shared/schemas/project-snapshot.schema';
import { createSystemOneGraphPreset } from '@/server/lilka/messages/domain/services/system-one-graph-preset';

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

it('rejects an unbound ACP before creating any imported resource', async () => {
  const f = fixture();
  await expect(f.useCase.execute(projectId, f.snapshot)).rejects.toThrow(/Perfil.*ACP/i);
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
it('clears an old Engine association when a legacy snapshot supplies only a graph', async () => {
  const f = fixture();
  f.snapshot.harness.agents[0].decisionGraph = createSystemOneGraphPreset();
  await f.useCase.execute(projectId, f.snapshot, { acpBindings: { [ref]: localId } });
  f.agents.get('owned-agent').decisionEngineId = 'old-engine';
  await f.useCase.execute(projectId, f.snapshot);
  expect(f.agents.get('owned-agent').decisionEngineId).toBeNull();
  expect(f.agents.get('owned-agent').decisionGraph).toEqual(createSystemOneGraphPreset());
});
it('rejects a deleted or unknown destination binding without writes, including legacy snapshots', async () => {
  const f = fixture();
  delete f.snapshot.harness.acpProviders;
  await expect(f.useCase.execute(projectId, f.snapshot, { acpBindings: { [ref]: sourceId } })).rejects.toThrow(/Perfil.*ACP/i);
  expect(f.writes).toEqual([]);
});

it('requires a new explicit choice when a previously mapped local ACP was deleted', async () => {
  const f = fixture();
  await f.useCase.execute(projectId, f.snapshot, { acpBindings: { [ref]: localId } });
  f.writes.length = 0;
  f.useCase.acpProviders.findOneBy = async () => null;
  await expect(f.useCase.execute(projectId, f.snapshot)).rejects.toThrow(/Perfil.*ACP/i);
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

it('uses the profile registry choice on import and retains the required registry for future runtime resolution', async () => {
  const f = fixture();
  f.snapshot.harness.acpProviders[0].registryId = 'cursor';
  f.useCase.registryBindings = {
    captureResolver: async () => ({
      resolve: async (registry: string) => (registry === 'cursor' ? { id: localId } : null),
    }),
  };
  await f.useCase.execute(projectId, f.snapshot);
  expect(f.agents.get('owned-agent').executionSequence[0]).toMatchObject({ id: localId, registryId: 'cursor' });
});

it('captures one profile resolver for every ACP requirement in an import', async () => {
  const f = fixture();
  const secondRef = 'acp-provider:00000000-0000-4000-8000-000000000083';
  f.snapshot.harness.acpProviders.push({ ref: secondRef, name: 'Second ACP', registryId: 'second' });
  let captures = 0;
  let resolves = 0;
  f.useCase.registryBindings = {
    captureResolver: async () => {
      captures++;
      return {
        resolve: async () => {
          resolves++;
          return { id: localId };
        },
      };
    },
  };
  await f.useCase.execute(projectId, f.snapshot);
  expect(captures).toBe(1);
  expect(resolves).toBe(2);
});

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
      ref: 'hook:project/run/before',
      event: { boundary: 'run', phase: 'before' },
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
