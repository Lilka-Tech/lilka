import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { realpathSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GitWorktreeService } from '@/server/lilka/tasks/domain/services/git-worktree.service';
import { BashAdapter } from '@/server/lilka/tools/outbound/adapters/bash.adapter';
import { WorkspaceSessionGitQueueService } from '@/server/lilka/workspace-lineages/domain/services/workspace-session-git-queue.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const buildService = () => new GitWorktreeService(new BashAdapter(createPinoLoggerMock() as never), createPinoLoggerMock() as never);

async function initGitRepo(): Promise<string> {
  const dir = realpathSync(await mkdtemp(join(tmpdir(), 'lilka-git-worktree-')));
  const bash = new BashAdapter(createPinoLoggerMock() as never);
  await bash.runBashWithArgs('git', ['init', '-b', 'main'], undefined, undefined, dir);
  await bash.runBashWithArgs('git', ['config', 'user.email', 'lilka-test@example.com'], undefined, undefined, dir);
  await bash.runBashWithArgs('git', ['config', 'user.name', 'Lilka Test'], undefined, undefined, dir);
  await writeFile(join(dir, 'README.md'), '# lilka test repo\n');
  await bash.runBashWithArgs('git', ['add', '.'], undefined, undefined, dir);
  await bash.runBashWithArgs('git', ['commit', '-m', 'initial commit'], undefined, undefined, dir);
  return dir;
}

describe('GitWorktreeService', () => {
  let repoPath: string;

  beforeEach(async () => {
    repoPath = await initGitRepo();
  });

  afterEach(async () => {
    await rm(repoPath, { recursive: true, force: true });
  });

  describe('createWorktree', () => {
    it('creates a worktree with a deterministic branch name off the base branch', async () => {
      const service = buildService();
      const taskId = 'abcdef12-3456-7890-abcd-ef1234567890';

      const { path, branch } = await service.createWorktree(repoPath, taskId, 'main');

      expect(branch).toBe(`lilka/task-${taskId.slice(0, 8)}`);
      expect(path).toBe(join(repoPath, '.lilka-worktrees', taskId));

      const bash = new BashAdapter(createPinoLoggerMock() as never);
      const branchOutput = await bash.runBashWithArgs('git', ['rev-parse', '--abbrev-ref', 'HEAD'], undefined, undefined, path);
      expect(branchOutput.trim()).toBe(branch);
    });

    it('defaults to HEAD when no base branch is provided', async () => {
      const service = buildService();
      const taskId = 'no-base-branch-task-id';

      const { path } = await service.createWorktree(repoPath, taskId);
      const bash = new BashAdapter(createPinoLoggerMock() as never);
      const log = await bash.runBashWithArgs('git', ['log', '-1', '--format=%s'], undefined, undefined, path);
      expect(log.trim()).toBe('initial commit');
    });

    it('throws a clear error when repoPath is not a git repository', async () => {
      const service = buildService();
      const notARepo = realpathSync(await mkdtemp(join(tmpdir(), 'lilka-not-a-repo-')));
      try {
        await expect(service.createWorktree(notARepo, 'task-id')).rejects.toThrow(/not a git repository/);
      } finally {
        await rm(notARepo, { recursive: true, force: true });
      }
    });

    it('reattaches a worktree when the task branch already exists from a prior run', async () => {
      const service = buildService();
      const taskId = 'retry-task-id';

      const first = await service.createWorktree(repoPath, taskId, 'main');
      await service.removeWorktree(repoPath, first.path);

      const second = await service.createWorktree(repoPath, taskId, 'main');

      expect(second.branch).toBe(first.branch);
      expect(second.path).toBe(first.path);

      const bash = new BashAdapter(createPinoLoggerMock() as never);
      const branchOutput = await bash.runBashWithArgs('git', ['rev-parse', '--abbrev-ref', 'HEAD'], undefined, undefined, second.path);
      expect(branchOutput.trim()).toBe(second.branch);
    });

    it('reuses the registered worktree when an orphaned execution is retried', async () => {
      const service = buildService();
      const taskId = 'active-retry-task-id';

      const first = await service.createWorktree(repoPath, taskId, 'main');
      const second = await service.createWorktree(repoPath, taskId, 'main');

      expect(second).toEqual(first);
    });
  });

  describe('removeWorktree', () => {
    it('removes an existing worktree', async () => {
      const service = buildService();
      const { path } = await service.createWorktree(repoPath, 'remove-me-task-id', 'main');

      await service.removeWorktree(repoPath, path);

      const bash = new BashAdapter(createPinoLoggerMock() as never);
      const list = await bash.runBashWithArgs('git', ['worktree', 'list', '--porcelain'], undefined, undefined, repoPath);
      expect(list).not.toContain(path);
    });

    it('is idempotent when the worktree does not exist', async () => {
      const service = buildService();
      await expect(service.removeWorktree(repoPath, join(repoPath, '.lilka-worktrees', 'never-existed'))).resolves.toBeUndefined();
    });
  });

  describe('mergeLocal', () => {
    it('merges the worktree branch back into the base branch', async () => {
      const service = buildService();
      const { path, branch } = await service.createWorktree(repoPath, 'merge-task-id', 'main');

      const bash = new BashAdapter(createPinoLoggerMock() as never);
      await writeFile(join(path, 'feature.txt'), 'feature content\n');
      await bash.runBashWithArgs('git', ['add', '.'], undefined, undefined, path);
      await bash.runBashWithArgs('git', ['commit', '-m', 'add feature'], undefined, undefined, path);

      await service.mergeLocal(repoPath, branch, 'main');

      const log = await bash.runBashWithArgs('git', ['log', '--oneline', '-5'], undefined, undefined, repoPath);
      expect(log).toContain('add feature');

      const currentBranch = await bash.runBashWithArgs('git', ['rev-parse', '--abbrev-ref', 'HEAD'], undefined, undefined, repoPath);
      expect(currentBranch.trim()).toBe('main');
    });

    it('falls back to the currently checked-out branch when baseBranch is empty', async () => {
      const service = buildService();
      const { path, branch } = await service.createWorktree(repoPath, 'merge-fallback-task-id', 'main');

      const bash = new BashAdapter(createPinoLoggerMock() as never);
      await writeFile(join(path, 'feature-2.txt'), 'more feature content\n');
      await bash.runBashWithArgs('git', ['add', '.'], undefined, undefined, path);
      await bash.runBashWithArgs('git', ['commit', '-m', 'add feature 2'], undefined, undefined, path);

      await service.mergeLocal(repoPath, branch, '');

      const log = await bash.runBashWithArgs('git', ['log', '--oneline', '-5'], undefined, undefined, repoPath);
      expect(log).toContain('add feature 2');
    });
  });

  describe('hasUncommittedChanges', () => {
    it('returns false for a clean worktree', async () => {
      const service = buildService();
      expect(await service.hasUncommittedChanges(repoPath)).toBe(false);
    });

    it('returns true when there are unstaged changes', async () => {
      const service = buildService();
      await writeFile(join(repoPath, 'README.md'), '# changed\n');
      expect(await service.hasUncommittedChanges(repoPath)).toBe(true);
    });
  });

  describe('persistBranchChanges', () => {
    it('returns current HEAD without committing when the worktree is clean', async () => {
      const service = buildService();
      const { path } = await service.createWorktree(repoPath, 'persist-clean-task-id', 'main');
      const bash = new BashAdapter(createPinoLoggerMock() as never);
      const initialHead = (await bash.runBashWithArgs('git', ['rev-parse', 'HEAD'], undefined, undefined, path)).trim();

      const result = await service.persistBranchChanges(path, 'should not commit');

      expect(result).toEqual({ committed: false, previousHeadSha: initialHead, headSha: initialHead });
      const log = await bash.runBashWithArgs('git', ['log', '--oneline', '-3'], undefined, undefined, path);
      expect(log).not.toContain('should not commit');
    });

    it('commits all pending changes and returns the new HEAD', async () => {
      const service = buildService();
      const { path } = await service.createWorktree(repoPath, 'persist-dirty-task-id', 'main');
      await writeFile(join(path, 'pending.txt'), 'pending content\n');

      const result = await service.persistBranchChanges(path, 'persist pending changes');

      expect(result.committed).toBe(true);
      const bash = new BashAdapter(createPinoLoggerMock() as never);
      const head = (await bash.runBashWithArgs('git', ['rev-parse', 'HEAD'], undefined, undefined, path)).trim();
      expect(result.headSha).toBe(head);
      const log = await bash.runBashWithArgs('git', ['log', '-1', '--format=%s'], undefined, undefined, path);
      expect(log.trim()).toBe('persist pending changes');
    });

    it('forms one ordered commit chain for parallel tasks sharing a worktree', async () => {
      const service = buildService();
      const queue = new WorkspaceSessionGitQueueService(createPinoLoggerMock() as never);
      const { path } = await service.createWorktree(repoPath, 'shared-session-task-id', 'main');
      await writeFile(join(path, 'agent-a.txt'), 'agent A\n');
      await writeFile(join(path, 'agent-b.txt'), 'agent B\n');

      const first = queue.runExclusive('session-1', () => service.persistBranchChanges(path, 'parallel boundary A'));
      const second = queue.runExclusive('session-1', async () => {
        await writeFile(join(path, 'agent-c.txt'), 'agent C\n');
        return service.persistBranchChanges(path, 'parallel boundary B');
      });
      const [firstResult, secondResult] = await Promise.all([first, second]);

      expect(firstResult.committed).toBe(true);
      expect(secondResult.previousHeadSha).toBe(firstResult.headSha);
      const bash = new BashAdapter(createPinoLoggerMock() as never);
      expect((await bash.runBashWithArgs('git', ['log', '-2', '--format=%s'], undefined, undefined, path)).trim().split('\n')).toEqual([
        'parallel boundary B',
        'parallel boundary A',
      ]);
    });
  });
});
