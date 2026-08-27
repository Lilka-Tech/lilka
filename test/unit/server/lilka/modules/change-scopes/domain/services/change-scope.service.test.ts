import { describe, expect, it, mock } from 'bun:test';
import { ChangeScopeOwnerKind } from '@/server/lilka/change-scopes/domain/enums/change-scope.enum';
import { ChangeScopeService } from '@/server/lilka/change-scopes/domain/services/change-scope.service';

const noopIntegrationWorkspace = {
  commitPendingWorkspaceChanges: async () => {},
  materializeSnapshotPaths: async () => {},
  findMissingIntegratedPaths: async () => [],
} as const;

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
      noopIntegrationWorkspace,
    );

    const first = await service.ensureAgencyTaskScope('task-1');
    const second = await service.ensureAgencyTaskScope('task-1');

    expect(first.id).toBe(second.id);
    expect(first.ownerKind).toBe(ChangeScopeOwnerKind.AGENCY_TASK);
    expect(first.taskId).toBe('task-1');
    expect(stored).toHaveLength(1);
  });

  it('reuses the same conversation scope and refreshes workspace metadata on later messages', async () => {
    const stored: any[] = [
      {
        id: 'scope-1',
        changeVersion: 0,
        projectId: 'project-1',
        agentId: 'agent-1',
        conversationId: 'conversation-1',
        generationRunId: 'run-1',
        repositoryPath: '/repo-old',
        destinationBranch: 'main',
        baseSha: 'base-old',
        headSha: 'head-old',
        workspacePath: '/workspace-old',
        legacyLineageId: 'lineage-old',
        workspaceDriver: 'git_worktree',
        status: 'quiescent',
        freshness: 'live',
      },
    ];
    const scopes = {
      findActiveByConversationId: async () => stored[0],
      findByGenerationRunId: async () => null,
      update: async (_id: string, patch: any) => {
        Object.assign(stored[0], patch);
        return stored[0];
      },
      create: async (input: any) => {
        const scope = { id: `scope-${stored.length + 1}`, changeVersion: 0, ...input };
        stored.push(scope);
        return scope;
      },
    };
    const service = new ChangeScopeService(
      {} as any,
      scopes as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      { publish: async () => ({}) } as any,
      noopIntegrationWorkspace,
    );
    const common = {
      projectId: 'project-1',
      agentId: 'agent-1',
      conversationId: 'conversation-1',
      repositoryPath: '/repo',
      destinationBranch: 'main',
      workspacePath: '/workspace',
      legacyLineageId: 'lineage-1',
    };

    const first = await service.ensureAgentRunScope({ ...common, generationRunId: 'run-1', baseSha: 'base-old', headSha: 'head-old' });
    const second = await service.ensureAgentRunScope({
      ...common,
      generationRunId: 'run-2',
      baseSha: 'main-head',
      headSha: 'main-head',
      workspacePath: '/workspace-reopened',
    });

    expect(first.id).toBe(second.id);
    expect(stored).toHaveLength(1);
    expect(second.generationRunId).toBe('run-2');
    expect(second.baseSha).toBe('main-head');
    expect(second.headSha).toBe('main-head');
    expect(second.workspacePath).toBe('/workspace-reopened');
    expect(second.legacyLineageId).toBe('lineage-1');
    expect(second.repositoryPath).toBe('/repo');
    expect(second.status).toBe('active');
    expect(second.freshness).toBe('reconciling');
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
    const service = new ChangeScopeService(
      {} as any,
      scopes as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      { publish: async () => ({}) } as any,
      noopIntegrationWorkspace,
    );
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
      {} as any,
      noopIntegrationWorkspace,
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

  it('refreshes repository workspace metadata when reattaching an existing child scope', async () => {
    const children: any[] = [
      {
        id: 'repository-scope-1',
        scopeId: 'scope-1',
        repositoryId: 'repo-api',
        repositoryRelativePath: 'api',
        repositoryPath: '/project/api-old',
        workspacePath: '/bundle/api-old',
        destinationBranch: 'main',
        baseSha: 'base-old',
        headSha: 'head-old',
        changeVersion: 0,
      },
    ];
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
      noopIntegrationWorkspace,
    );

    const updated = await service.attachRepositoryWorkspace('scope-1', {
      repositoryId: 'repo-api',
      repositoryRelativePath: 'api',
      repositoryPath: '/project/api',
      workspacePath: '/bundle/api',
      destinationBranch: 'main',
      baseSha: 'main-head',
      headSha: 'main-head',
    });

    expect(children).toHaveLength(1);
    expect(updated.repositoryPath).toBe('/project/api');
    expect(updated.workspacePath).toBe('/bundle/api');
    expect(updated.baseSha).toBe('main-head');
    expect(updated.headSha).toBe('main-head');
    expect(updated.status).toBe('active');
    expect(updated.freshness).toBe('reconciling');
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
      noopIntegrationWorkspace,
    );

    await service.markFilesystemChanged(scope.id, ['web/src/app.ts']);
    expect(children.map((child) => child.changeVersion)).toEqual([0, 1, 0]);

    await service.markFilesystemChanged(scope.id, ['notes/plan.md']);
    expect(children.map((child) => child.changeVersion)).toEqual([0, 1, 1]);

    await service.markFilesystemChanged(scope.id, []);
    expect(children.map((child) => child.changeVersion)).toEqual([1, 2, 2]);
  });

  it('ignores filesystem notifications after a scope has been integrated', async () => {
    const scope = {
      id: 'scope-integrated',
      projectId: 'project-1',
      changeVersion: 2,
      status: 'integrated',
      integratedAt: new Date('2026-08-24T12:00:00.000Z'),
    };
    const service = new ChangeScopeService(
      {} as any,
      {
        findById: async () => scope,
        recordFilesystemChange: async () => {
          throw new Error('integrated scopes must not record filesystem changes');
        },
      } as any,
      { findByScopeId: async () => [] } as any,
      {} as any,
      {} as any,
      {} as any,
      { publish: async () => ({}) } as any,
      noopIntegrationWorkspace,
    );

    const result = await service.markFilesystemChanged(scope.id, ['src/app.ts']);
    expect(result).toBe(scope);
  });

  it('keeps every composite worktree recoverable until manual integration succeeds for all members', async () => {
    const scope: any = { id: 'scope-1', projectId: 'project-1', legacyLineageId: 'lineage-api', pendingFeedback: false, latestSnapshotId: 'snapshot-1' };
    const cleaned: string[] = [];
    const calls: Array<{ lineageId: string; cleanup?: boolean; preferRevision?: boolean }> = [];
    const workspaceLineages = {
      integrateNow: async (lineageId: string, options?: { cleanup?: boolean; preferRevision?: boolean }) => {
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
          { id: 'child-api', lineageId: 'lineage-api', repositoryId: 'api', workspaceBundleId: 'bundle-1' },
          { id: 'child-web', lineageId: 'lineage-web', repositoryId: 'web', workspaceBundleId: 'bundle-1' },
        ],
        update: async (id: string, patch: any) => ({ id, ...patch }),
      } as any,
      {} as any,
      {} as any,
      workspaceLineages as any,
      { publish: async () => ({}) } as any,
      noopIntegrationWorkspace,
    );

    await expect(service.integrateNow(scope.id)).rejects.toThrow('destination conflict');

    expect(calls).toEqual([
      { lineageId: 'lineage-api', cleanup: false, preferRevision: true },
      { lineageId: 'lineage-web', cleanup: false, preferRevision: true },
    ]);
    expect(cleaned).toEqual([]);
    expect(scope.status).toBe('failed');
    expect(scope.statusReason).toBe('destination conflict');
  });

  it('never promotes workspace files for a legacy (schemaVersion 0) bundle, even with a synthetic workspace-files member', async () => {
    const scope: any = {
      id: 'scope-1',
      projectId: 'project-1',
      legacyLineageId: 'lineage-api',
      pendingFeedback: false,
      latestSnapshotId: 'snapshot-1',
      workspacePath: '/workspace',
      conversationId: 'conversation-1',
    };
    const cleaned: string[] = [];
    const workspaceLineages = {
      integrateNow: async (lineageId: string) => ({ promoted: true, revision: { id: `revision-${lineageId}` } }),
      cleanupLineage: async (lineageId: string) => cleaned.push(lineageId),
    };
    const promoteWorkspaceFiles = mock(async () => ({ changedFiles: [], headSha: 'head-1' }));
    const sibling: any = { id: 'scope-old', status: 'quiescent', workspacePath: '/old-workspace' };
    const service = new ChangeScopeService(
      {} as any,
      {
        findById: async () => scope,
        update: async (id: string, patch: any) => {
          if (id === scope.id) Object.assign(scope, patch);
          if (id === sibling.id) Object.assign(sibling, patch);
          return id === scope.id ? scope : sibling;
        },
        findSiblingOwnerScopes: async () => [sibling],
        findPendingReferencingLineage: async () => [],
      } as any,
      {
        findByScopeId: async () => [
          { id: 'child-api', lineageId: 'lineage-api', repositoryId: 'api', workspaceBundleId: 'bundle-1' },
          { id: 'child-files', lineageId: null, repositoryId: '__workspace_files__', workspaceBundleId: 'bundle-1' },
        ],
        update: async (id: string, patch: any) => ({ id, ...patch }),
      } as any,
      {} as any,
      {} as any,
      workspaceLineages as any,
      { publish: async () => ({}) } as any,
      noopIntegrationWorkspace,
      { findById: async () => ({ id: 'bundle-1', schemaVersion: 0, activeCompositeRootPath: '/legacy/root', sourceRootPath: '/project' }) } as any,
      { promote: promoteWorkspaceFiles } as any,
    );

    await service.integrateNow(scope.id);

    expect(promoteWorkspaceFiles).not.toHaveBeenCalled();
    expect(scope.status).toBe('integrated');
    expect(scope.workspacePath).toBeNull();
  });

  it('marks repository child scopes integrated when manual integration succeeds', async () => {
    const scope: any = {
      id: 'scope-1',
      projectId: 'project-1',
      legacyLineageId: 'lineage-api',
      pendingFeedback: false,
      latestSnapshotId: 'snapshot-1',
      workspacePath: '/workspace',
      conversationId: 'conversation-1',
    };
    const repositories = [
      { id: 'child-api', lineageId: 'lineage-api', repositoryId: 'api', workspacePath: '/workspace/api', status: 'quiescent' },
      { id: 'child-web', lineageId: 'lineage-web', repositoryId: 'web', workspacePath: '/workspace/web', status: 'quiescent' },
    ];
    const service = new ChangeScopeService(
      {} as any,
      {
        findById: async () => scope,
        update: async (_id: string, patch: any) => Object.assign(scope, patch),
        findSiblingOwnerScopes: async () => [],
        findPendingReferencingLineage: async () => [],
      } as any,
      {
        findByScopeId: async () => repositories,
        update: async (id: string, patch: any) => {
          const child = repositories.find((item) => item.id === id);
          Object.assign(child, patch);
          return child;
        },
      } as any,
      {} as any,
      {} as any,
      {
        integrateNow: async (lineageId: string) => ({ promoted: true, revision: { id: `revision-${lineageId}` } }),
        cleanupLineage: async () => {},
      } as any,
      { publish: async () => ({}) } as any,
      noopIntegrationWorkspace,
    );

    await service.integrateNow(scope.id);

    expect(repositories.every((child) => child.status === 'integrated')).toBe(true);
    expect(repositories.every((child) => child.workspacePath === null)).toBe(true);
    expect(scope.status).toBe('integrated');
    expect(scope.workspacePath).toBeNull();
  });

  it('skips lineage cleanup when another pending scope still references the same lineage', async () => {
    const scope: any = {
      id: 'scope-1',
      projectId: 'project-1',
      legacyLineageId: 'lineage-api',
      pendingFeedback: false,
      latestSnapshotId: 'snapshot-1',
      workspacePath: '/workspace',
      conversationId: 'conversation-1',
    };
    const cleaned: string[] = [];
    const workspaceLineages = {
      integrateNow: async () => ({ promoted: true, revision: { id: 'revision-api' } }),
      cleanupLineage: async (lineageId: string) => {
        cleaned.push(lineageId);
        return { cleaned: true };
      },
    };
    const service = new ChangeScopeService(
      {} as any,
      {
        findById: async () => scope,
        update: async (_id: string, patch: any) => Object.assign(scope, patch),
        findSiblingOwnerScopes: async () => [],
        findPendingReferencingLineage: async (lineageId: string, excludeScopeId: string) =>
          lineageId === 'lineage-api' && excludeScopeId === scope.id ? [{ id: 'scope-2', legacyLineageId: 'lineage-api', status: 'quiescent' }] : [],
      } as any,
      {
        findByScopeId: async () => [{ id: 'child-api', lineageId: 'lineage-api', repositoryId: 'api' }],
        update: async (id: string, patch: any) => ({ id, ...patch }),
      } as any,
      {} as any,
      {} as any,
      workspaceLineages as any,
      { publish: async () => ({}) } as any,
      noopIntegrationWorkspace,
    );

    await service.integrateNow(scope.id);

    expect(cleaned).toEqual([]);
    expect(scope.status).toBe('integrated');
  });

  it('fails integration when promoted destination is missing snapshot paths', async () => {
    const scope: any = {
      id: 'scope-1',
      projectId: 'project-1',
      legacyLineageId: 'lineage-api',
      pendingFeedback: false,
      latestSnapshotId: 'snapshot-1',
      workspacePath: '/workspace',
      repositoryPath: '/project',
      destinationBranch: 'main',
      conversationId: 'conversation-1',
    };
    const service = new ChangeScopeService(
      {} as any,
      {
        findById: async () => scope,
        update: async (_id: string, patch: any) => Object.assign(scope, patch),
        findSiblingOwnerScopes: async () => [],
        findPendingReferencingLineage: async () => [],
      } as any,
      {
        findByScopeId: async () => [{ id: 'child-api', lineageId: 'lineage-api', repositoryId: 'api' }],
        update: async (id: string, patch: any) => ({ id, ...patch }),
      } as any,
      {} as any,
      {} as any,
      {
        integrateNow: async () => ({ promoted: true, revision: { id: 'revision-api' } }),
        cleanupLineage: async () => {},
      } as any,
      { publish: async () => ({}) } as any,
      {
        commitPendingWorkspaceChanges: async () => {},
        materializeSnapshotPaths: async () => {},
        findMissingIntegratedPaths: async () => ['test.c'],
      } as any,
    );

    await expect(service.integrateNow(scope.id)).rejects.toThrow('test.c');

    expect(scope.status).toBe('failed');
    expect(scope.integratedAt).toBeNull();
    expect(scope.workspacePath).toBe('/workspace');
  });

  it('abandons duplicate owner scopes after a successful integration', async () => {
    const scope: any = {
      id: 'scope-integrated',
      projectId: 'project-1',
      legacyLineageId: 'lineage-api',
      pendingFeedback: false,
      latestSnapshotId: 'snapshot-1',
      workspacePath: '/workspace',
      conversationId: 'conversation-1',
    };
    const sibling: any = { id: 'scope-old', status: 'quiescent', workspacePath: '/old-workspace' };
    const updates: any[] = [];
    const service = new ChangeScopeService(
      {} as any,
      {
        findById: async () => scope,
        update: async (id: string, patch: any) => {
          updates.push({ id, patch });
          if (id === scope.id) Object.assign(scope, patch);
          if (id === sibling.id) Object.assign(sibling, patch);
          return id === scope.id ? scope : sibling;
        },
        findSiblingOwnerScopes: async () => [sibling],
        findPendingReferencingLineage: async () => [],
      } as any,
      {
        findByScopeId: async () => [{ id: 'child-api', lineageId: 'lineage-api', repositoryId: 'api', workspacePath: '/workspace/api' }],
        update: async (id: string, patch: any) => {
          updates.push({ id, patch, kind: 'repository' });
          return { id, ...patch };
        },
      } as any,
      {} as any,
      {} as any,
      {
        integrateNow: async () => ({ promoted: true, revision: { id: 'revision-api' } }),
        cleanupLineage: async () => {},
      } as any,
      { publish: async () => ({}) } as any,
      noopIntegrationWorkspace,
    );

    await service.integrateNow(scope.id);

    expect(scope.status).toBe('integrated');
    expect(scope.workspacePath).toBeNull();
    expect(sibling.status).toBe('abandoned');
    expect(sibling.workspacePath).toBeNull();
    expect(updates.some((entry) => entry.id === 'scope-old' && entry.patch.status === 'abandoned')).toBe(true);
  });
});
