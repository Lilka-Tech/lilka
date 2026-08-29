import { describe, expect, it } from 'bun:test';
import { ChangeScopeOwnerKind } from '@/server/lilka/change-scopes/domain/enums/change-scope.enum';
import { ChangeScopeService } from '@/server/lilka/change-scopes/domain/services/change-scope.service';

function setup(input: { task?: any; stored?: any[] } = {}) {
  const stored = input.stored ?? [];
  const scopes = {
    findByTaskId: async (taskId: string) => stored.find((scope) => scope.taskId === taskId) ?? null,
    findActiveByConversationId: async (conversationId: string) => stored.find((scope) => scope.conversationId === conversationId) ?? null,
    findByGenerationRunId: async () => null,
    create: async (value: any) => { const scope = { id: `scope-${stored.length + 1}`, changeVersion: 0, ...value }; stored.push(scope); return scope; },
    update: async (id: string, value: any) => { const scope = stored.find((item) => item.id === id); Object.assign(scope, value); return scope; },
  };
  return { stored, service: new ChangeScopeService(
    { findOne: async () => input.task ?? null } as any, scopes as any, {} as any, {} as any,
    { publish: async () => ({}) } as any, { assertReady: async () => {} } as any, {} as any,
  ) };
}

describe('ChangeScopeService TIG ownership', () => {
  it('creates one TIG task scope and reuses it', async () => {
    const { service, stored } = setup({ task: {
      id: 'task-1', agencyId: 'agency-1', projectId: 'project-1', tigRootId: 'root-1',
      worktreePath: '/tig/scope/repo', workspaceBaseSha: 'base', worktreeHeadSha: 'head', context: { currentPath: '/tig/scope/repo' },
    } });
    const first = await service.ensureAgencyTaskScope('task-1');
    const second = await service.ensureAgencyTaskScope('task-1');
    expect(first.id).toBe(second.id);
    expect(first).toMatchObject({ ownerKind: ChangeScopeOwnerKind.AGENCY_TASK, tigRootId: 'root-1', taskId: 'task-1' });
    expect(stored).toHaveLength(1);
  });

  it('reuses a conversation scope while refreshing its TIG workspace', async () => {
    const existing = { id: 'scope-1', projectId: 'project-1', conversationId: 'conversation-1', status: 'active', freshness: 'live' };
    const { service } = setup({ stored: [existing] });
    const updated = await service.ensureAgentRunScope({
      projectId: 'project-1', agentId: 'agent-1', conversationId: 'conversation-1', generationRunId: 'run-2',
      repositoryPath: '/tig/root/repo', destinationBranch: 'HEAD', baseSha: 'base', headSha: 'head', workspacePath: '/tig/scope/repo', tigRootId: 'root-1',
    });
    expect(updated).toMatchObject({ id: 'scope-1', generationRunId: 'run-2', workspacePath: '/tig/scope/repo', tigRootId: 'root-1' });
  });

  it('refuses task ownership before a TIG workspace is prepared', async () => {
    const { service } = setup({ task: { id: 'task-1', agencyId: 'agency-1', projectId: 'project-1', tigRootId: 'root-1' } });
    await expect(service.ensureAgencyTaskScope('task-1')).rejects.toThrow('prepared workspace');
  });
});
