import { describe, expect, it } from 'bun:test';
import { WorkspaceReconciliationTaskDispatcher } from '@/server/lilka/tasks/outbound/services/workspace-reconciliation-task-dispatcher.service';
import { WorkspaceSyncStatus } from '@/server/lilka/workspace-lineages/domain/enums/workspace-lineage.enum';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('WorkspaceReconciliationTaskDispatcher', () => {
  it('regenerates on the current root with the same owner agent and completes the request', async () => {
    const request: any = {
      id: 'request',
      status: 'pending',
      lineageId: 'lineage',
      sessionId: 'session',
      ownerTaskId: 'owner',
      rootHeadSha: 'root',
      attempt: 1,
      originalPatch: 'patch',
    };
    const updates: any[] = [];
    const created: any[] = [];
    const tasks: Record<string, any> = {
      owner: { id: 'owner', agentId: 'agent', projectId: 'project' },
      reconciliation: { id: 'reconciliation', status: TaskStatus.COMPLETED },
    };
    const service = new WorkspaceReconciliationTaskDispatcher(
      {
        findPending: async () => [request],
        findById: async () => request,
        update: async (_id: string, data: any) => {
          updates.push(data);
          Object.assign(request, data);
          return request;
        },
        create: async () => null,
      } as any,
      { findById: async () => ({ id: 'lineage', activeWorktreePath: '/worktree' }) } as any,
      { findById: async () => ({ id: 'session', syncStatus: WorkspaceSyncStatus.SYNCED }) } as any,
      { prepareWorkspaceRegeneration: async (...args: any[]) => expect(args).toEqual(['/worktree', 'root']) } as any,
      { completeResolution: async () => undefined } as any,
      { findById: async (id: string) => tasks[id] } as any,
      {
        execute: async (input: any) => {
          created.push(input);
          return tasks.reconciliation;
        },
      } as any,
      { execute: async () => undefined } as any,
      { ensureMigrated: async () => undefined } as any,
      { create: async () => undefined } as any,
      { reportReconciliation: async () => undefined } as any,
      createPinoLoggerMock() as any,
    );
    await service.drain();
    expect(created[0]).toMatchObject({ agentId: 'agent', workspaceReconciliationRequestId: 'request', spawnedByTaskId: 'owner', autoStart: false });
    expect(updates.at(-1)).toMatchObject({ status: 'completed', error: null });
  });
});
