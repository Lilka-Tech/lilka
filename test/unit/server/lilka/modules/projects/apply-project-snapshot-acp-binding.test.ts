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
  await expect(f.useCase.execute(projectId, f.snapshot)).rejects.toThrow(/ACP.*local/i);
  expect(f.writes).toEqual([]);
});
it('binds only an explicitly selected local ACP and preserves it on reapply', async () => {
  const f = fixture();
  await f.useCase.execute(projectId, f.snapshot, { acpBindings: { [ref]: localId } });
  expect(f.agents.get('owned-agent').executionSequence).toEqual([{ type: 'acp', id: localId }]);
  expect(f.mappings.get(ref)).toBe(localId);
  await f.useCase.execute(projectId, f.snapshot);
  expect(f.agents.size).toBe(1);
  expect(f.agents.get('owned-agent').executionSequence[0].id).toBe(localId);
});
it('rejects a deleted or unknown destination binding without writes, including legacy snapshots', async () => {
  const f = fixture();
  delete f.snapshot.harness.acpProviders;
  await expect(f.useCase.execute(projectId, f.snapshot, { acpBindings: { [ref]: sourceId } })).rejects.toThrow(/ACP.*local/i);
  expect(f.writes).toEqual([]);
});

it('requires a new explicit choice when a previously mapped local ACP was deleted', async () => {
  const f = fixture();
  await f.useCase.execute(projectId, f.snapshot, { acpBindings: { [ref]: localId } });
  f.writes.length = 0;
  f.useCase.acpProviders.findOneBy = async () => null;
  await expect(f.useCase.execute(projectId, f.snapshot)).rejects.toThrow(/ACP.*local/i);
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
