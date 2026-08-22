import { describe, expect, it, mock } from 'bun:test';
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
      findActiveByConversationId: async () => null,
      create: async (input: any) => {
        const scope = { id: `scope-${stored.length + 1}`, changeVersion: 0, ...input };
        stored.push(scope);
        return scope;
      },
    };
    const service = new ChangeScopeService({} as any, scopes as any, {} as any, {} as any, {} as any, {} as any, { publish: async () => ({}) } as any);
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

  it('attaches repositories by stable identity without duplicating a scope child', async () => {
    const children: any[] = [];
    const repositories = {
      findByScopeAndRepository: async (scopeId: string, repositoryId: string) =>
        children.find((child) => child.scopeId === scopeId && child.repositoryId === repositoryId) ?? null,
      create: async (input: any) => {
        const child = { id: `repository-scope-${children.length + 1}`, changeVersion: 0, ...input };
        children.push(child);
        return child;
      },
      update: async (id: string, patch: any) => {
        const child = children.find((item) => item.id === id);
        Object.assign(child, patch);
        return child;
      },
    };
    const service = new ChangeScopeService(
      {} as any,
      { findById: async () => ({ id: 'scope-1' }) } as any,
      repositories as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );
    const input = {
      repositoryId: 'repo-api',
      repositoryRelativePath: 'api',
      repositoryPath: '/project/api',
      workspacePath: '/bundle/api',
      destinationBranch: 'main',
      baseSha: 'base',
    };

    const first = await service.attachRepositoryWorkspace('scope-1', input);
    const second = await service.attachRepositoryWorkspace('scope-1', { ...input, headSha: 'head' });

    expect(children).toHaveLength(1);
    expect(first.repositoryId).toBe('repo-api');
    expect(second.headSha).toBe('head');
  });

  it('increments only repository children owning changed composite paths and all children on a final flush', async () => {
    const children = [
      { id: 'child-api', repositoryId: 'api', repositoryRelativePath: 'api', changeVersion: 0 },
      { id: 'child-web', repositoryId: 'web', repositoryRelativePath: 'web', changeVersion: 0 },
      { id: 'child-files', repositoryId: '__workspace_files__', repositoryRelativePath: '.', changeVersion: 0 },
    ];
    const scope = { id: 'scope-1', projectId: 'project-1', changeVersion: 0 };
    const service = new ChangeScopeService(
      {} as any,
      {
        findById: async () => scope,
        recordFilesystemChange: async (_id: string, patch: any) => Object.assign(scope, patch, { changeVersion: scope.changeVersion + 1 }),
      } as any,
      {
        findByScopeId: async () => children,
        recordFilesystemChange: async (id: string, patch: any) => {
          const child = children.find((item) => item.id === id)!;
          return Object.assign(child, patch, { changeVersion: child.changeVersion + 1 });
        },
      } as any,
      {} as any,
      {} as any,
      {} as any,
      { publish: async () => ({}) } as any,
    );

    await service.markFilesystemChanged(scope.id, ['web/src/app.ts']);
    expect(children.map((child) => child.changeVersion)).toEqual([0, 1, 0]);

    await service.markFilesystemChanged(scope.id, ['notes/plan.md']);
    expect(children.map((child) => child.changeVersion)).toEqual([0, 1, 1]);

    await service.markFilesystemChanged(scope.id, []);
    expect(children.map((child) => child.changeVersion)).toEqual([1, 2, 2]);
  });

  it('keeps every composite worktree recoverable until manual integration succeeds for all members', async () => {
    const scope: any = { id: 'scope-1', projectId: 'project-1', legacyLineageId: 'lineage-api', pendingFeedback: false, latestSnapshotId: 'snapshot-1' };
    const cleaned: string[] = [];
    const calls: Array<{ lineageId: string; cleanup?: boolean }> = [];
    const workspaceLineages = {
      integrateNow: async (lineageId: string, options?: { cleanup?: boolean }) => {
        calls.push({ lineageId, ...options });
        return {
          promoted: lineageId !== 'lineage-web',
          revision: { id: `revision-${lineageId}` },
          ...(lineageId === 'lineage-web' ? { error: 'destination conflict' } : {}),
        };
      },
      cleanupLineage: async (lineageId: string) => cleaned.push(lineageId),
    };
    const service = new ChangeScopeService(
      {} as any,
      {
        findById: async () => scope,
        update: async (_id: string, patch: any) => Object.assign(scope, patch),
      } as any,
      {
        findByScopeId: async () => [
          { lineageId: 'lineage-api', repositoryId: 'api', workspaceBundleId: 'bundle-1' },
          { lineageId: 'lineage-web', repositoryId: 'web', workspaceBundleId: 'bundle-1' },
        ],
      } as any,
      {} as any,
      {} as any,
      workspaceLineages as any,
      { publish: async () => ({}) } as any,
    );

    await service.integrateNow(scope.id);

    expect(calls).toEqual([
      { lineageId: 'lineage-api', cleanup: false },
      { lineageId: 'lineage-web', cleanup: false },
    ]);
    expect(cleaned).toEqual([]);
    expect(scope.status).toBe('conflicted');
    expect(scope.statusReason).toBe('destination conflict');
  });

  it('never promotes workspace files for a legacy (schemaVersion 0) bundle, even with a synthetic workspace-files member', async () => {
    const scope: any = { id: 'scope-1', projectId: 'project-1', legacyLineageId: 'lineage-api', pendingFeedback: false, latestSnapshotId: 'snapshot-1' };
    const cleaned: string[] = [];
    const workspaceLineages = {
      integrateNow: async (lineageId: string) => ({ promoted: true, revision: { id: `revision-${lineageId}` } }),
      cleanupLineage: async (lineageId: string) => cleaned.push(lineageId),
    };
    const promoteWorkspaceFiles = mock(async () => ({ changedFiles: [], headSha: 'head-1' }));
    const service = new ChangeScopeService(
      {} as any,
      {
        findById: async () => scope,
        update: async (_id: string, patch: any) => Object.assign(scope, patch),
      } as any,
      {
        findByScopeId: async () => [
          { lineageId: 'lineage-api', repositoryId: 'api', workspaceBundleId: 'bundle-1' },
          { lineageId: null, repositoryId: '__workspace_files__', workspaceBundleId: 'bundle-1' },
        ],
      } as any,
      {} as any,
      {} as any,
      workspaceLineages as any,
      { publish: async () => ({}) } as any,
      { findById: async () => ({ id: 'bundle-1', schemaVersion: 0, activeCompositeRootPath: '/legacy/root', sourceRootPath: '/project' }) } as any,
      { promote: promoteWorkspaceFiles } as any,
    );

    await service.integrateNow(scope.id);

    expect(promoteWorkspaceFiles).not.toHaveBeenCalled();
    expect(scope.status).toBe('integrated');
  });
});
