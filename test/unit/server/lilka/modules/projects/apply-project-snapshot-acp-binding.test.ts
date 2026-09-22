import { expect, it } from 'bun:test';
import { ApplyProjectSnapshotUseCase } from '@/server/lilka/projects/domain/use-cases/apply-project-snapshot.use-case';
import { EMPTY_PROJECT_SNAPSHOT } from '@/server/shared/schemas/project-snapshot.schema';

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

it('rebinds a non-controller ACP behavior agentId to the local imported agent without requiring an ACP binding', async () => {
  const f = fixture();
  const behaviorSettings = new Map<string, any>();
  // Behavior repository stub: the import saves the remapped settings row here.
  f.useCase.behaviorSettings = {
    findOne: async () => null,
    create: (value: any) => value,
    save: async (value: any) => {
      behaviorSettings.set(value.behaviorKey, value);
      return value;
    },
  };
  // A plain conversable agent (no ACP requirement) carried by the snapshot.
  f.snapshot.harness.acpProviders = [];
  f.snapshot.meta.linkedAgentRefs = ['agent:portable'];
  f.snapshot.harness.agents = [
    {
      ref: 'agent:portable',
      name: 'Compaction Agent',
      description: 'owned',
      type: 'acp',
      executionSequence: [],
      toolPermissionRefs: [],
      mcpRefs: [],
      skillRefs: [],
    },
  ];
  // context-compression resolves agentId as an AGENT ref, not an acp-provider requirement.
  f.snapshot.harness.behaviors = [
    {
      ref: 'behavior:context-compression',
      key: 'context-compression',
      enabled: true,
      prompts: { executorKind: 'acp', agentId: 'agent:portable' },
      agentRef: null,
      steps: [],
      triggerActive: false,
      hooks: [],
    },
  ];
  await f.useCase.execute(projectId, f.snapshot);
  // The imported agent id is 'owned-agent' (see fixture createAgent). The behavior agentId is rebound to it.
  expect(behaviorSettings.get('context-compression').prompts.agentId).toBe('owned-agent');
  expect(behaviorSettings.get('context-compression').prompts.executorKind).toBe('acp');
});

it('rejects a non-controller ACP behavior whose agent ref is absent from the snapshot', async () => {
  const f = fixture();
  f.snapshot.harness.acpProviders = [];
  f.snapshot.meta.linkedAgentRefs = [];
  f.snapshot.harness.agents = [];
  f.snapshot.harness.behaviors = [
    {
      ref: 'behavior:context-compression',
      key: 'context-compression',
      enabled: true,
      prompts: { executorKind: 'acp', agentId: 'agent:missing' },
      agentRef: null,
      steps: [],
      triggerActive: false,
      hooks: [],
    },
  ];
  await expect(f.useCase.execute(projectId, f.snapshot)).rejects.toThrow(/behavior ACP agent ref is missing/i);
  expect(f.writes).toEqual([]);
});
