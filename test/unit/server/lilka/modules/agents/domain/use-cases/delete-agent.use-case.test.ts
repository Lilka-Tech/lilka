import { describe, expect, it, mock } from 'bun:test';
import { DeleteAgentUseCase } from '@/server/lilka/agents/domain/use-cases/delete-agent.use-case';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const agentId = '00000000-0000-0000-0000-000000000201' as UUID;

function createAgentRepo(overrides: Record<string, unknown> = {}) {
  return {
    findAgentById: async () => ({ id: agentId, name: 'Reviewer', type: AgentType.INTERNAL }),
    deleteAgent: mock(async () => ({ id: agentId, name: 'Reviewer' })),
    ...overrides,
  } as any;
}

describe('DeleteAgentUseCase', () => {
  it('throws a descriptive ConflictException listing referencing stations and triggers by default', async () => {
    const repo = createAgentRepo();
    const useCase = new DeleteAgentUseCase(
      createPinoLoggerMock() as any,
      repo,
      { find: async () => [{ id: 'step-1', name: 'Code Review', agencyId: 'line-1' }] } as any,
      { find: async () => [{ id: 'trig-1', name: 'Nightly Check', projectId: 'proj-1' }] } as any,
    );

    let caught: any;
    try {
      await useCase.execute(agentId);
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeDefined();
    expect(caught.getResponse()).toMatchObject({
      code: 'RESOURCE_IN_USE',
      resourceType: 'agent',
      resourceId: agentId,
    });
    expect(caught.getResponse().message).toContain('Reviewer');
    expect(caught.getResponse().message).toContain('Code Review');
    expect(caught.getResponse().message).toContain('step-1');
    expect(caught.getResponse().message).toContain('Nightly Check');
    expect(caught.getResponse().message).toContain('trig-1');
    expect(repo.deleteAgent).not.toHaveBeenCalled();
  });

  it('detaches referencing stations and triggers before deleting when force=true', async () => {
    const repo = createAgentRepo();
    const stepUpdates: unknown[] = [];
    const triggerUpdates: unknown[] = [];
    const unlinks: string[] = [];
    const useCase = new DeleteAgentUseCase(
      createPinoLoggerMock() as any,
      repo,
      {
        find: async () => [{ id: 'step-1', name: 'Code Review', agencyId: 'line-1' }],
        update: async (criteria: unknown, patch: unknown) => stepUpdates.push({ criteria, patch }),
      } as any,
      {
        find: async () => [{ id: 'trig-1', name: 'Nightly Check', projectId: 'proj-1' }],
        update: async (criteria: unknown, patch: unknown) => triggerUpdates.push({ criteria, patch }),
      } as any,
      { unlinkAgentFromAllProjects: async (id: string) => unlinks.push(id) } as any,
    );

    const deleted = await useCase.execute(agentId, { force: true });

    expect(deleted.id).toBe(agentId);
    expect(stepUpdates).toHaveLength(1);
    expect((stepUpdates[0] as any).patch).toEqual({ agentId: null });
    expect(triggerUpdates).toHaveLength(1);
    expect((triggerUpdates[0] as any).patch).toEqual({ agentId: null });
    expect(unlinks).toEqual([agentId]);
    expect(repo.deleteAgent).toHaveBeenCalledWith(agentId);
  });
});
