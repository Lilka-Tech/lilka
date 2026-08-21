import { describe, expect, it } from 'bun:test';
import { TaskCompositeWorkspaceService } from '@/server/lilka/workspace-lineages/domain/services/task-composite-workspace.service';

describe('TaskCompositeWorkspaceService', () => {
  it('repairs missing lineages and reconciles every session from the frozen manifest', async () => {
    const existing: any = {
      id: 'lineage-api',
      repositoryRelativePath: 'api',
      repositoryPath: '/source/api',
      baseSha: 'api-base',
      continuationHeadSha: 'api-head',
      activeWorktreePath: '/stale/api',
      activeBranch: 'stale',
    };
    const lineages = [existing];
    const updates: Array<{ id: string; input: Record<string, unknown> }> = [];
    const opened: Array<{ id: string; initialSha: string }> = [];
    const service = new TaskCompositeWorkspaceService(
      {
        findById: async () => ({ id: 'bundle-1', status: 'degraded' }),
        findByRootTaskId: async () => null,
        update: async (_id: string, input: Record<string, unknown>) => ({ id: 'bundle-1', ...input }),
      } as any,
      {
        findByBundleId: async () => lineages,
        create: async (input: Record<string, unknown>) => {
          return { id: 'lineage-web', ...input };
        },
        update: async (id: string, input: Record<string, unknown>) => {
          updates.push({ id, input });
          return lineages.find((lineage) => lineage.id === id) ?? null;
        },
      } as any,
      {
        provision: async () => ({
          root: '/managed/bundle-1',
          manifest: {
            repositories: [
              {
                repositoryRelativePath: 'api',
                repositoryPath: '/source/api',
                worktreePath: '/managed/bundle-1/api',
                branch: 'lilka/workspace-bundle-1',
                baseSha: 'api-base',
              },
              {
                repositoryRelativePath: 'web',
                repositoryPath: '/source/web',
                worktreePath: '/managed/bundle-1/web',
                branch: 'lilka/workspace-bundle-1',
                baseSha: 'web-base',
              },
            ],
          },
        }),
      } as any,
      { currentBranch: async () => 'main' } as any,
      {
        openWorkspaceSession: async (lineage: { id: string }, _path: string, _branch: string, initialSha: string) => {
          opened.push({ id: lineage.id, initialSha });
          return { id: `session-${lineage.id}` };
        },
      } as any,
    );

    const result = await service.prepare({ id: 'task-1', projectId: 'project-1', workspaceBundleId: 'bundle-1' } as any, '/source', [
      '/source/api',
      '/source/web',
    ]);

    expect(result.lineages).toHaveLength(2);
    expect(opened).toEqual([
      { id: 'lineage-api', initialSha: 'api-head' },
      { id: 'lineage-web', initialSha: 'web-base' },
    ]);
    expect(updates.map((update) => update.id)).toEqual(['lineage-api', 'lineage-web']);
  });
});
