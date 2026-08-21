import { describe, expect, it } from 'bun:test';
import { GetConversationChangesUseCase } from '@/server/lilka/conversation-changes/domain/use-cases/get-conversation-changes.use-case';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('GetConversationChangesUseCase', () => {
  it('reads task changes from its immutable revision after the worktree is gone', async () => {
    const useCase = new GetConversationChangesUseCase(
      createPinoLoggerMock() as any,
      {} as any,
      {
        diffBetween: async (path: string, base: string, head: string) => {
          expect(path).toBe('/repo');
          expect(base).toBe('base-sha');
          expect(head).toBe('task-sha');
          return 'diff --git a/agent.txt b/agent.txt\n';
        },
      } as any,
      { parse: () => [{ path: 'agent.txt' }] } as any,
      {} as any,
      {
        queryRevisionByTask: async () => ({
          revision: { id: 'revision-1', baseSha: 'base-sha', headSha: 'task-sha' },
          lineage: { repositoryPath: '/repo', activeWorktreePath: null, status: 'promoted' },
        }),
      } as any,
    );

    expect(await useCase.executeTask('task-1')).toEqual({ changes: [{ path: 'agent.txt' }], revisionId: 'revision-1' });
  });

  it('diffs the conversation worktree, never the shared project checkout', async () => {
    const useCase = new GetConversationChangesUseCase(
      createPinoLoggerMock() as any,
      {
        resolve: async () => ({
          baseSha: 'abc1234',
          worktreePath: '/repo/worktree',
          lineage: { id: 'lineage-1', continuationHeadSha: 'def5678', status: 'active', pendingFeedback: false },
        }),
      } as any,
      {
        diffIncludingUntracked: async (path: string, base: string) => {
          expect(path).toBe('/repo/worktree');
          expect(base).toBe('abc1234');
          return 'diff --git a/a.txt b/a.txt\n';
        },
      } as any,
      { parse: () => [{ path: 'a.txt' }] } as any,
      { findByLineageId: async () => [{ id: 'revision-1' }] } as any,
    );

    const result = await useCase.execute('conversation-1' as any, 'project-1' as any);
    expect(result.changes).toHaveLength(1);
    expect(result.revisionId).toBe('revision-1');
    expect(result.diffVersion).toHaveLength(64);
    expect(result.lineage?.id).toBe('lineage-1');
  });

  it('returns no changes when the resolver identifies the default project', async () => {
    const useCase = new GetConversationChangesUseCase(
      createPinoLoggerMock() as any,
      { resolve: async () => null } as any,
      { diffIncludingUntracked: () => Promise.reject(new Error('must not run')) } as any,
      { parse: () => [] } as any,
      {} as any,
    );
    expect(await useCase.execute('conversation-1' as any, 'project-1' as any)).toEqual({
      version: 1,
      changes: [],
      revisionId: null,
      diffVersion: 'none',
      lineage: null,
    });
  });

  it('propagates Git failures instead of presenting an empty diff', async () => {
    const useCase = new GetConversationChangesUseCase(
      createPinoLoggerMock() as any,
      { resolve: async () => ({ baseSha: 'abc', worktreePath: '/repo/worktree', lineage: { id: 'lineage-1' } }) } as any,
      { diffIncludingUntracked: async () => Promise.reject(new Error('worktree disappeared')) } as any,
      { parse: () => [] } as any,
      {} as any,
    );
    expect(useCase.execute('conversation-1' as any, 'project-1' as any)).rejects.toThrow('worktree disappeared');
  });
});
