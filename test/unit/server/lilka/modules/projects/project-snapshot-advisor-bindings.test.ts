import { describe, expect, it } from 'bun:test';
import { createSystemOneGraphPreset } from '@/server/lilka/messages/domain/services/system-one-graph-preset';
import { ApplyProjectSnapshotUseCase } from '@/server/lilka/projects/domain/use-cases/apply-project-snapshot.use-case';
import { AgentSnapshotSchema, EMPTY_PROJECT_SNAPSHOT } from '@/server/shared/schemas/project-snapshot.schema';
import { AdvisorPolicySchema } from '@/server/shared/types/advisor-policy';

// COMP-05/21: importing an ordinary composed agent must bind to recipient IDs,
// preserve the exact grant, and remain idempotent on repeated imports.
describe('portable advisor composition', () => {
  it('remaps both sides and retains narrowed permissions across two imports', async () => {
    const projectId = '00000000-0000-4000-8000-000000000001';
    const project = { id: projectId, remoteVersion: 1 };
    const records = new Map<string, Record<string, unknown>>();
    const mappings = new Map<string, string>();
    const repository = {
      createAgent: async (data: Record<string, unknown>) => {
        const entity = { ...data, id: `local-${records.size + 1}` };
        records.set(entity.id, entity);
        return entity;
      },
      findAgentById: async (id: string) => records.get(id),
      updateAgent: async (id: string, data: Record<string, unknown>) => {
        const entity = { ...records.get(id), ...data, id };
        records.set(id, entity);
        return entity;
      },
    };
    const generic = {
      create: (data: unknown) => data,
      save: async (data: unknown) => data,
      find: async () => [],
      findOne: async () => null,
    };
    const useCase = new ApplyProjectSnapshotUseCase(
      { info() {}, debug() {} } as never,
      {
        findById: async () => project,
        findAll: async () => [project],
        update: async (_id: string, data: object) => Object.assign(project, data),
      } as never,
      repository as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {
        resolveMappedLocalId: async (_project: string, ref: string) => mappings.get(ref) ?? null,
        registerMapping: async (input: { harnessRef: string; localId: string }) => {
          mappings.set(input.harnessRef, input.localId);
        },
      } as never,
      generic as never,
      generic as never,
      generic as never,
      generic as never,
      generic as never,
      generic as never,
      generic as never,
      generic as never,
      generic as never,
    );
    const policy = AdvisorPolicySchema.parse({
      purpose: 'Inspect public evidence',
      permissions: { toolNames: ['calculate'] },
      limits: { maxCalls: 2 },
    });
    const snapshot = structuredClone(EMPTY_PROJECT_SNAPSHOT);
    snapshot.meta.name = 'Portable composition';
    snapshot.meta.linkedAgentRefs = ['agent:primary'];
    snapshot.harness.agents = [
      AgentSnapshotSchema.parse({
        ref: 'agent:primary',
        name: 'Primary',
        decisionGraph: createSystemOneGraphPreset(),
        advisorBindings: [{ agentRef: 'agent:helper', policy }],
      }),
      AgentSnapshotSchema.parse({ ref: 'agent:helper', name: 'Helper' }),
    ];
    await useCase.execute(projectId, snapshot);
    await useCase.execute(projectId, snapshot);
    expect(records.size).toBe(2);
    expect(records.get(mappings.get('agent:primary')!)?.decisionGraph).toEqual(createSystemOneGraphPreset());
    expect(records.get(mappings.get('agent:primary')!)?.toolCallPermissions).toEqual([
      {
        kind: 'advisor',
        advisorAgentId: mappings.get('agent:helper'),
        advisorPolicy: policy,
      },
    ]);
    expect(mappings.get('agent:helper')).not.toBe('agent:helper');
  });
});
