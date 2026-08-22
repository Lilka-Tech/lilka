import { join } from 'node:path';
import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { BashExecutionPort } from '@/server/lilka/tools/domain/contracts/bash-execution.port';

@Injectable()
export class GitWorktreeService {
  constructor(
    private readonly bashAdapter: BashExecutionPort,
    @InjectPinoLogger(GitWorktreeService.name)
    private readonly logger: PinoLogger,
  ) {}

  async createWorktree(repoPath: string, taskId: string, baseBranch?: string): Promise<{ path: string; branch: string }> {
    this.logger.debug(`input=${JSON.stringify({ repoPath, taskId, baseBranch })}`);
    await this.assertIsGitRepo(repoPath);

    const branch = `lilka/task-${taskId.slice(0, 8)}`;
    const worktreesDir = join(repoPath, '.lilka-worktrees');
    const path = join(worktreesDir, taskId);

    await this.bashAdapter.runBashWithArgs('mkdir', ['-p', worktreesDir], undefined, undefined, repoPath);

    const registeredBranch = await this.findRegisteredWorktreeBranch(repoPath, path);
    if (registeredBranch) {
      if (registeredBranch !== branch) {
        throw new Error(`Worktree path "${path}" is already registered for branch "${registeredBranch}", expected "${branch}".`);
      }
      this.logger.info(`reusing registered worktree path=${path} branch=${branch}`);
      return { path, branch };
    }

    try {
      await this.bashAdapter.runBashWithArgs('git', ['worktree', 'add', path, '-b', branch, baseBranch ?? 'HEAD'], undefined, undefined, repoPath);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const branchAlreadyExists = /already exists/i.test(message);
      if (!branchAlreadyExists) {
        throw new Error(`Failed to create git worktree for task ${taskId} at "${repoPath}": ${message}`);
      }

      // Retries reuse the persisted task branch after the prior worktree was removed.
      try {
        await this.bashAdapter.runBashWithArgs('git', ['worktree', 'add', path, branch], undefined, undefined, repoPath);
      } catch (retryError) {
        const retryMessage = retryError instanceof Error ? retryError.message : String(retryError);
        throw new Error(`Failed to create git worktree for task ${taskId} at "${repoPath}": ${retryMessage}`);
      }
    }

    this.logger.debug(`completed path=${path} branch=${branch}`);
    return { path, branch };
  }

  private async findRegisteredWorktreeBranch(repoPath: string, targetPath: string): Promise<string | null> {
    const output = await this.bashAdapter.runBashWithArgs('git', ['worktree', 'list', '--porcelain'], undefined, undefined, repoPath);
    let currentPath: string | null = null;

    for (const line of output.split('\n')) {
      if (line.startsWith('worktree ')) {
        currentPath = line.slice('worktree '.length);
        continue;
      }
      if (currentPath !== targetPath) continue;
      if (line.startsWith('branch refs/heads/')) {
        return line.slice('branch refs/heads/'.length);
      }
      if (line === 'detached') {
        throw new Error(`Worktree path "${targetPath}" is already registered in detached HEAD state.`);
      }
    }

    return null;
  }

  async removeWorktree(repoPath: string, worktreePath: string): Promise<void> {
    this.logger.debug(`input=${JSON.stringify({ repoPath, worktreePath })}`);
    try {
      await this.bashAdapter.runBashWithArgs('git', ['worktree', 'remove', '--force', worktreePath], undefined, undefined, repoPath);
      this.logger.debug('completed');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Failed to remove worktree "${worktreePath}" (continuing): ${message}`);
    }
  }

  async mergeLocal(repoPath: string, branch: string, baseBranch: string): Promise<void> {
    this.logger.debug(`input=${JSON.stringify({ repoPath, branch, baseBranch })}`);
    const hasUncommitted = await this.hasUncommittedChanges(repoPath);
    if (hasUncommitted) {
      this.logger.warn(`Repo "${repoPath}" has uncommitted changes before merging branch "${branch}".`);
    }

    const targetBranch = baseBranch?.trim() || (await this.currentBranch(repoPath));

    await this.bashAdapter.runBashWithArgs('git', ['checkout', targetBranch], undefined, undefined, repoPath);
    await this.bashAdapter.runBashWithArgs('git', ['merge', '--no-ff', branch], undefined, undefined, repoPath);
    this.logger.debug('completed');
  }

  async hasUncommittedChanges(worktreePath: string): Promise<boolean> {
    const output = await this.bashAdapter.runBashWithArgs('git', ['status', '--porcelain'], undefined, undefined, worktreePath);
    return (
      output
        .split('\n')
        .filter(Boolean)
        // The task worktrees live below the repository root and must not make
        // that root appear user-dirty when deciding whether a local merge is safe.
        .some((line) => !line.endsWith(' .lilka-worktrees/') && !line.endsWith(' .lilka-worktrees'))
    );
  }

  async persistBranchChanges(worktreePath: string, message: string): Promise<{ committed: boolean; previousHeadSha: string; headSha: string }> {
    this.logger.debug(`input=${JSON.stringify({ worktreePath, message })}`);
    const previousHeadSha = await this.headSha(worktreePath);
    const hasChanges = await this.hasUncommittedChanges(worktreePath);
    if (!hasChanges) {
      this.logger.debug(`completed committed=false headSha=${previousHeadSha}`);
      return { committed: false, previousHeadSha, headSha: previousHeadSha };
    }

    await this.bashAdapter.runBashWithArgs('git', ['add', '-A'], undefined, undefined, worktreePath);
    await this.bashAdapter.runBashWithArgs('git', ['commit', '-m', message], undefined, undefined, worktreePath);
    const headSha = await this.headSha(worktreePath);
    this.logger.debug(`completed committed=true headSha=${headSha}`);
    return { committed: true, previousHeadSha, headSha };
  }

  private async headSha(worktreePath: string): Promise<string> {
    const output = await this.bashAdapter.runBashWithArgs('git', ['rev-parse', 'HEAD'], undefined, undefined, worktreePath);
    return output.trim();
  }

  private async currentBranch(repoPath: string): Promise<string> {
    const output = await this.bashAdapter.runBashWithArgs('git', ['rev-parse', '--abbrev-ref', 'HEAD'], undefined, undefined, repoPath);
    return output.trim();
  }

  private async assertIsGitRepo(repoPath: string): Promise<void> {
    try {
      await this.bashAdapter.runBashWithArgs('git', ['rev-parse', '--is-inside-work-tree'], undefined, undefined, repoPath);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`"${repoPath}" is not a git repository: ${message}`);
    }
  }
}
