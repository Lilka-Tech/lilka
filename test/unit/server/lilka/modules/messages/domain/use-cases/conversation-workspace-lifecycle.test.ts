import { describe, expect, it } from 'bun:test';
import { ChangeScopeService } from '@/server/lilka/change-scopes/domain/services/change-scope.service';
import { ChangeScopeLiveTrackingService } from '@/server/lilka/change-scopes/domain/services/change-scope-live-tracking.service';
import { GenerateConversationStreamUseCase } from '@/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case';
import { GitWorktreeService } from '@/server/lilka/tasks/domain/services/git-worktree.service';
import { WorkspaceLineageService } from '@/server/lilka/workspace-lineages/domain/services/workspace-lineage.service';
import { WorkspaceRootIntegrationCoordinatorService } from '@/server/lilka/workspace-lineages/domain/services/workspace-root-integration-coordinator.service';

describe('conversation workspace lifecycle', () => {
  it('attaches every composite repository before tracking direct conversation changes', async () => {
    const attached: any[] = [];
    const useCase = Object.create(GenerateConversationStreamUseCase.prototype) as any;
    useCase.logger = { warn: () => undefined, debug: () => undefined, info: () => undefined };
    useCase.moduleRef = {
      get(token: unknown) {
        if (token === ChangeScopeService)
          return {
            ensureAgentRunScope: async () => ({ id: 'scope-1' }),
            attachRepositoryWorkspace: async (_scopeId: string, input: any) => attached.push(input),
            openLease: async () => ({}),
          };
        if (token === ChangeScopeLiveTrackingService) return { start: () => undefined };
        throw new Error('unexpected provider');
      },
    };

    const scope = await useCase.prepareDirectChangeScope({
      projectId: 'project-1',
      conversationId: 'conversation-1',
      agentId: 'agent-1',
      generationRunId: 'run-1',
      workspace: {
        repositoryPath: '/project',
        worktreePath: '/bundle',
        bundle: { id: 'bundle-1' },
        lineage: { id: 'lineage-api', destinationBranch: 'main', continuationHeadSha: 'api-base' },
        lineages: [
          {
            id: 'lineage-api',
            repositoryId: 'repo-api',
            repositoryRelativePath: 'api',
            repositoryPath: '/project/api',
            activeWorktreePath: '/bundle/api',
            destinationBranch: 'main',
            baseSha: 'api-base',
            continuationHeadSha: 'api-base',
          },
          {
            id: 'lineage-web',
            repositoryId: 'repo-web',
            repositoryRelativePath: 'web',
            repositoryPath: '/project/web',
            activeWorktreePath: '/bundle/web',
            destinationBranch: 'main',
            baseSha: 'web-base',
            continuationHeadSha: 'web-base',
          },
        ],
      },
    });

    expect(scope?.id).toBe('scope-1');
    expect(attached.map((item) => item.repositoryId)).toEqual(['repo-api', 'repo-web']);
  });

  it('persists an immutable revision for the generation before quiescence starts', async () => {
    const calls: Array<{ kind: string; input: any }> = [];
    const useCase = Object.create(GenerateConversationStreamUseCase.prototype) as any;
    useCase.moduleRef = {
      get(token: unknown) {
        if (token === GitWorktreeService) {
          return {
            persistBranchChanges: async (path: string, message: string) => {
              calls.push({ kind: 'git', input: { path, message } });
              return { previousHeadSha: 'head-1', headSha: 'head-2' };
            },
          };
        }
        if (token === WorkspaceLineageService) {
          return {
            recordRevision: async (input: unknown) => {
              calls.push({ kind: 'revision', input });
              return { id: 'revision-1' };
            },
          };
        }
        if (token === WorkspaceRootIntegrationCoordinatorService) return { integrateRevision: async () => ({}) };
        throw new Error('unexpected provider');
      },
    };

    await useCase.persistConversationRevision({
      conversationId: '00000000-0000-0000-0000-000000000001',
      projectId: '00000000-0000-0000-0000-000000000002',
      generationRunId: 'generation-1',
      workspace: {
        worktreePath: '/repo/.lilka-worktrees/conversations/c-1',
        lineage: {
          id: 'lineage-1',
          continuationHeadSha: 'head-1',
          activeBranch: 'lilka/conversation-c-1',
          destinationBranch: 'main',
        },
        lineages: [
          {
            id: 'lineage-1',
            continuationHeadSha: 'head-1',
            activeBranch: 'lilka/conversation-c-1',
            destinationBranch: 'main',
            activeWorktreePath: '/repo/.lilka-worktrees/conversations/c-1',
          },
        ],
      },
    });

    expect(calls.map((call) => call.kind)).toEqual(['git', 'revision']);
    expect(calls[1]?.input).toMatchObject({
      executionAttemptId: 'generation-1',
      lineageId: 'lineage-1',
      baseSha: 'head-1',
      observedStartSha: 'head-1',
      headSha: 'head-2',
      branch: 'lilka/conversation-c-1',
      task: { id: 'conversation:00000000-0000-0000-0000-000000000001' },
    });
  });
});
