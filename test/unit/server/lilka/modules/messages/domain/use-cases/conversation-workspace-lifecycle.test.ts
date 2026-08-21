import { describe, expect, it } from 'bun:test';
import { GenerateConversationStreamUseCase } from '@/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case';
import { GitWorktreeService } from '@/server/lilka/tasks/domain/services/git-worktree.service';
import { WorkspaceLineageService } from '@/server/lilka/workspace-lineages/domain/services/workspace-lineage.service';

describe('conversation workspace lifecycle', () => {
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
          return { recordRevision: async (input: unknown) => calls.push({ kind: 'revision', input }) };
        }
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
