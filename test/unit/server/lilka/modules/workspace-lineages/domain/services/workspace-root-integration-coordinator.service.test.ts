import { describe, expect, it } from 'bun:test';
import { WorkspaceSyncStatus } from '@/server/lilka/workspace-lineages/domain/enums/workspace-lineage.enum';
import { WorkspaceRootIntegrationCoordinatorService } from '@/server/lilka/workspace-lineages/domain/services/workspace-root-integration-coordinator.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

function fixture(options?: { busySibling?: boolean; rebaseError?: Error }) {
  const revision: any = { id: 'revision-1', lineageId: 'source', reviewStatus: 'unreviewed' };
  const source: any = {
    id: 'source',
    workspaceRootId: 'root-1',
    repositoryPath: '/repo',
    destinationBranch: 'main',
    activeSessionId: 'session-source',
    activeWorktreePath: '/source',
  };
  const sibling: any = {
    id: 'sibling',
    workspaceRootId: 'root-1',
    repositoryPath: '/repo',
    destinationBranch: 'main',
    activeSessionId: 'session-sibling',
    activeWorktreePath: '/sibling',
    activeTaskId: options?.busySibling ? 'task-running' : null,
  };
  const sessionUpdates: Array<{ id: string; input: any }> = [];
  const sessions: Record<string, any> = {
    'session-source': { id: 'session-source', syncedRootSha: 'old', syncStatus: WorkspaceSyncStatus.SYNCED, reconciliationAttempts: 0 },
    'session-sibling': { id: 'session-sibling', syncedRootSha: 'old', syncStatus: WorkspaceSyncStatus.SYNCED, reconciliationAttempts: 0 },
  };
  const coordinator = new WorkspaceRootIntegrationCoordinatorService(
    { update: async () => null } as any,
    { serialize: async (_id: string, operation: () => Promise<any>) => operation(), require: async () => ({ id: 'root-1', headSha: 'root-head' }) } as any,
    { findById: async (id: string) => (id === 'source' ? source : sibling), findByRootId: async () => [source, sibling], update: async () => null } as any,
    {
      findById: async (id: string) => sessions[id],
      findActiveByRootId: async () => Object.values(sessions),
      update: async (id: string, input: any) => {
        sessionUpdates.push({ id, input });
        Object.assign(sessions[id], input);
        return sessions[id];
      },
    } as any,
    { findById: async () => revision } as any,
    { promoteRevisionLive: async () => ({ promoted: true, revision }) } as any,
    {
      resolveCommit: async () => 'root-head',
      rebaseWorkspaceOnto: async (_path: string) => {
        if (options?.rebaseError) throw options.rebaseError;
        return 'rebased-head';
      },
      abortWorkspaceRebase: async () => undefined,
    } as any,
    createPinoLoggerMock() as any,
  );
  return { coordinator, sessionUpdates, sessions };
}

describe('WorkspaceRootIntegrationCoordinatorService', () => {
  it('rebases idle siblings after advancing the original worktree', async () => {
    const { coordinator, sessions } = fixture();
    await coordinator.integrateRevision('revision-1');
    expect(sessions['session-sibling']).toMatchObject({ syncedRootSha: 'root-head', pendingRootSha: null, syncStatus: WorkspaceSyncStatus.SYNCED });
  });

  it('never rewrites an active sibling and requires preflight sync', async () => {
    const { coordinator, sessions } = fixture({ busySibling: true });
    await coordinator.integrateRevision('revision-1');
    expect(sessions['session-sibling']).toMatchObject({ pendingRootSha: 'root-head', syncStatus: WorkspaceSyncStatus.BLOCKED_ACTIVE });
  });

  it('records conflict evidence and a reconciliation attempt', async () => {
    const { coordinator, sessions } = fixture({ rebaseError: new Error('CONFLICT in src/file.ts') });
    await coordinator.integrateRevision('revision-1');
    expect(sessions['session-sibling']).toMatchObject({ pendingRootSha: 'root-head', syncStatus: WorkspaceSyncStatus.CONFLICTED, reconciliationAttempts: 1 });
    expect(sessions['session-sibling'].conflictData.message).toContain('CONFLICT');
  });

  it('blocks a session after the second automatic reconciliation failure', async () => {
    const { coordinator, sessions } = fixture({ rebaseError: new Error('CONFLICT in src/file.ts') });
    await coordinator.integrateRevision('revision-1');
    await coordinator.integrateRevision('revision-1');
    expect(sessions['session-sibling']).toMatchObject({ syncStatus: WorkspaceSyncStatus.FAILED, reconciliationAttempts: 2 });
    await expect(coordinator.synchronizePending('sibling')).rejects.toThrow('blocked after two failed');
  });
});
