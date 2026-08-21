import { describe, expect, it } from 'bun:test';
import { ChangeScopeOwnerKind } from '@/server/lilka/change-scopes/domain/enums/change-scope.enum';
import { ChangeScopeService } from '@/server/lilka/change-scopes/domain/services/change-scope.service';

describe('ChangeScopeService', () => {
  it('uses a single task-owned scope for every caller in an agency task', async () => {
    const stored: any[] = [];
    const scopes = {
      findByTaskId: async (taskId: string) => stored.find((scope) => scope.taskId === taskId) ?? null,
      create: async (input: any) => {
        const scope = { id: 'scope-1', changeVersion: 0, ...input };
        stored.push(scope);
        return scope;
      },
    };
    const service = new ChangeScopeService(
      {
        findOne: async () => ({
          id: 'task-1',
          agencyId: 'agency-1',
          projectId: 'project-1',
          workspaceLineageId: 'lineage-1',
        }),
      } as any,
      scopes as any,
      {} as any,
      {
        findOne: async () => ({
          id: 'lineage-1',
          repositoryPath: '/repo',
          destinationBranch: 'main',
          baseSha: 'base',
          continuationHeadSha: 'head',
          activeWorktreePath: '/workspace',
        }),
      } as any,
      {} as any,
      { publish: async () => ({}) } as any,
    );

    const first = await service.ensureAgencyTaskScope('task-1');
    const second = await service.ensureAgencyTaskScope('task-1');

    expect(first.id).toBe(second.id);
    expect(first.ownerKind).toBe(ChangeScopeOwnerKind.AGENCY_TASK);
    expect(first.taskId).toBe('task-1');
    expect(stored).toHaveLength(1);
  });

  it('keeps direct generations separate and attributes them to their agent run', async () => {
    const stored: any[] = [];
    const scopes = {
      findByGenerationRunId: async (generationRunId: string) => stored.find((scope) => scope.generationRunId === generationRunId) ?? null,
      create: async (input: any) => {
        const scope = { id: `scope-${stored.length + 1}`, changeVersion: 0, ...input };
        stored.push(scope);
        return scope;
      },
    };
    const service = new ChangeScopeService({} as any, scopes as any, {} as any, {} as any, {} as any, { publish: async () => ({}) } as any);
    const common = {
      projectId: 'project-1',
      agentId: 'agent-1',
      conversationId: 'conversation-1',
      repositoryPath: '/repo',
      destinationBranch: 'main',
      baseSha: 'base',
      workspacePath: '/workspace',
    };

    const first = await service.ensureAgentRunScope({ ...common, generationRunId: 'run-1' });
    const second = await service.ensureAgentRunScope({ ...common, generationRunId: 'run-2', baseSha: 'head-1' });

    expect(first.id).not.toBe(second.id);
    expect(first.ownerKind).toBe(ChangeScopeOwnerKind.AGENT_RUN);
    expect(first.agentId).toBe('agent-1');
    expect(second.baseSha).toBe('head-1');
  });
});
