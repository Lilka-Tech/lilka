import { describe, expect, it } from 'bun:test';
import { CopyAgencyToProjectUseCase } from '@/server/lilka/agencies/domain/use-cases/copy-agency-to-project.use-case';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';

const source = {
  id: 'source',
  projectId: 'project-a',
  name: 'Agency',
  steps: [
    { id: 'work', name: 'Work', order: 10, stepKind: 'normal', parentId: null, allowedNextStepIds: ['final'], maxRetries: 3 },
    { id: 'final', name: 'Finalizado', order: 9, stepKind: 'final', parentId: null, allowedNextStepIds: [], maxRetries: 1 },
  ],
};

describe('CopyAgencyToProjectUseCase', () => {
  it('links and returns an agency that already belongs to the target project', async () => {
    let links = 0;
    const useCase = new CopyAgencyToProjectUseCase(
      { info: () => {} } as never,
      { findByProjectId: async () => [], findById: async () => source } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { linkAgencyToProject: async () => links++ } as never,
    );

    const result = await useCase.execute('source' as never, 'project-a' as never);

    expect(result).toBe(source);
    expect(links).toBe(1);
  });

  it('copies and remaps foreign agent references before persisting steps', async () => {
    const createdSteps: any[] = [];
    const sourceWithAgent = {
      ...source,
      steps: [{ ...source.steps[0], agentId: 'foreign-agent', allowedNextStepIds: [] }],
    };
    const useCase = new CopyAgencyToProjectUseCase(
      { info: () => {} } as never,
      {
        findByProjectId: async () => [],
        findById: async (id: string) => (id === 'source' ? sourceWithAgent : { id: 'copy', steps: createdSteps }),
        create: async () => ({ id: 'copy' }),
        update: async () => undefined,
        delete: async () => undefined,
      } as never,
      {
        execute: async (input: any) => {
          createdSteps.push(input);
          return { ...input, id: 'new-step' };
        },
      } as never,
      { execute: async () => undefined } as never,
      { ensureTerminalSteps: async () => ({ finalStep: { id: 'new-final' }, failStep: { id: 'new-fail' } }), classifyTerminalStep: () => null } as never,
      { execute: async () => ({ id: 'agent-copy' }) } as never,
      { findAgentById: async () => ({ id: 'foreign-agent', scopeProjectId: 'project-a' }), deleteAgent: async () => undefined } as never,
      { linkAgencyToProject: async () => undefined, unlinkAgencyFromAllProjects: async () => undefined } as never,
    );

    await useCase.execute('source' as never, 'project-b' as never);
    expect(createdSteps[0]?.agentId).toBe('agent-copy');
    expect(createdSteps[0]?.agentId).not.toBe('foreign-agent');
  });

  it('reuses global ACP_DIRECT agents directly without copying them into the target project', async () => {
    const createdSteps: any[] = [];
    let copyCalls = 0;
    const sourceWithDirect = {
      ...source,
      steps: [{ ...source.steps[0], agentId: 'direct-opencode', allowedNextStepIds: [] }],
    };
    const useCase = new CopyAgencyToProjectUseCase(
      { info: () => {} } as never,
      {
        findByProjectId: async () => [],
        findById: async (id: string) => (id === 'source' ? sourceWithDirect : { id: 'copy', steps: createdSteps }),
        create: async () => ({ id: 'copy' }),
        update: async () => undefined,
        delete: async () => undefined,
      } as never,
      {
        execute: async (input: any) => {
          createdSteps.push(input);
          return { ...input, id: 'new-step' };
        },
      } as never,
      { execute: async () => undefined } as never,
      { ensureTerminalSteps: async () => ({ finalStep: { id: 'new-final' }, failStep: { id: 'new-fail' } }), classifyTerminalStep: () => null } as never,
      {
        execute: async () => {
          copyCalls++;
          return { id: 'unexpected-copy' };
        },
      } as never,
      {
        findAgentById: async () => ({ id: 'direct-opencode', type: AgentType.ACP_DIRECT, managedAcpProviderId: 'acp-1', scopeProjectId: null }),
        deleteAgent: async () => undefined,
      } as never,
      { linkAgencyToProject: async () => undefined, unlinkAgencyFromAllProjects: async () => undefined } as never,
    );

    await useCase.execute('source' as never, 'project-b' as never);
    expect(copyCalls).toBe(0);
    expect(createdSteps[0]?.agentId).toBe('direct-opencode');
  });

  it('reuses destination terminals and remaps routes to them', async () => {
    const createdSteps: any[] = [];
    const updates: any[] = [];
    const repository = {
      findByProjectId: async () => [],
      findById: async (id: string) => (id === 'source' ? source : { id: 'copy', steps: createdSteps }),
      create: async () => ({ id: 'copy' }),
      update: async () => undefined,
      delete: async () => undefined,
    };
    const useCase = new CopyAgencyToProjectUseCase(
      { info: () => {} } as never,
      repository as never,
      {
        execute: async (input: any) => {
          const created = { ...input, id: 'new-work' };
          createdSteps.push(created);
          return created;
        },
      } as never,
      { execute: async (input: any) => updates.push(input) } as never,
      {
        ensureTerminalSteps: async () => ({ finalStep: { id: 'new-final' }, failStep: { id: 'new-fail' } }),
        classifyTerminalStep: (step: any) => (step.stepKind === 'final' ? 'final' : step.stepKind === 'fail' ? 'fail' : null),
      } as never,
      {} as never,
      {} as never,
    );

    await useCase.execute('source' as never, 'project-b' as never);

    expect(createdSteps).toHaveLength(1);
    expect(createdSteps[0]).not.toHaveProperty('order');
    expect(updates).toEqual([{ id: 'new-work', allowedNextStepIds: ['new-final'] }]);
  });

  it('removes a partial destination copy when cloning fails', async () => {
    const deleted: string[] = [];
    const useCase = new CopyAgencyToProjectUseCase(
      { info: () => {} } as never,
      {
        findByProjectId: async () => [],
        findById: async () => source,
        create: async () => ({ id: 'partial-copy' }),
        delete: async (id: string) => deleted.push(id),
      } as never,
      { execute: async () => Promise.reject(new Error('create failed')) } as never,
      {} as never,
      {
        ensureTerminalSteps: async () => ({ finalStep: { id: 'new-final' }, failStep: { id: 'new-fail' } }),
        classifyTerminalStep: (step: any) => (step.stepKind === 'final' ? 'final' : null),
      } as never,
      {} as never,
      {} as never,
      { linkAgencyToProject: async () => undefined, unlinkAgencyFromAllProjects: async () => undefined } as never,
    );

    await expect(useCase.execute('source' as never, 'project-b' as never)).rejects.toThrow('create failed');
    await Bun.sleep(0);
    expect(deleted).toEqual(['partial-copy']);
  });

  it('reuses persistent lineage for retries and coalesces concurrent requests', async () => {
    let mappedId: string | null = null;
    let creates = 0;
    const sourceWithoutSteps = { ...source, steps: [] };
    const repository = {
      findByProjectId: async () => [],
      findById: async (id: string) => (id === 'agency-copy' ? { ...sourceWithoutSteps, id, projectId: 'project-b' } : sourceWithoutSteps),
      create: async () => {
        creates++;
        await Bun.sleep(5);
        return { id: 'agency-copy' };
      },
      update: async () => undefined,
      delete: async () => undefined,
    };
    const refs = {
      resolveLocalId: async () => mappedId,
      reserveCopy: async () => ({ ownerToken: 'owner', localId: mappedId }),
      waitForCopy: async () => mappedId,
      releaseCopy: async () => undefined,
      registerMapping: async ({ localId }: { localId: string }) => {
        mappedId = localId;
      },
    };
    const useCase = new CopyAgencyToProjectUseCase(
      { info: () => undefined } as never,
      repository as never,
      {} as never,
      {} as never,
      { ensureTerminalSteps: async () => ({ finalStep: { id: 'final' }, failStep: { id: 'fail' } }) } as never,
      {} as never,
      {} as never,
      { linkAgencyToProject: async () => undefined, unlinkAgencyFromAllProjects: async () => undefined } as never,
      undefined,
      refs as never,
    );

    const [first, concurrent] = await Promise.all([
      useCase.execute('source' as never, 'project-b' as never),
      useCase.execute('source' as never, 'project-b' as never),
    ]);
    const retry = await useCase.execute('source' as never, 'project-b' as never);

    expect(first.id).toBe('agency-copy');
    expect(concurrent.id).toBe('agency-copy');
    expect(retry.id).toBe('agency-copy');
    expect(creates).toBe(1);
  });
});
