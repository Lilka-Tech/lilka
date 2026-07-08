import { join } from 'node:path';
import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { BashAdapter } from '@/server/lilka/tools/outbound/adapters/bash.adapter';

@Injectable()
export class GitWorktreeService {
  constructor(
    private readonly bashAdapter: BashAdapter,
    @InjectPinoLogger(GitWorktreeService.name)
    private readonly logger: PinoLogger,
  ) {}

  async createWorktree(repoPath: string, taskId: string, baseBranch?: string): Promise<{ path: string; branch: string }> {
    this.logger.info(`input=${JSON.stringify({ repoPath, taskId, baseBranch })}`);
    await this.assertIsGitRepo(repoPath);

    const branch = `lilka/task-${taskId.slice(0, 8)}`;
    const worktreesDir = join(repoPath, '.lilka-worktrees');
    const path = join(worktreesDir, taskId);

    await this.bashAdapter.runBashWithArgs('mkdir', ['-p', worktreesDir], undefined, undefined, repoPath);

    try {
      await this.bashAdapter.runBashWithArgs('git', ['worktree', 'add', path, '-b', branch, baseBranch ?? 'HEAD'], undefined, undefined, repoPath);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`Failed to create git worktree for task ${taskId} at "${repoPath}": ${message}`);
    }

    this.logger.info(`completed path=${path} branch=${branch}`);
    return { path, branch };
  }

  async removeWorktree(repoPath: string, worktreePath: string): Promise<void> {
    this.logger.info(`input=${JSON.stringify({ repoPath, worktreePath })}`);
    try {
      await this.bashAdapter.runBashWithArgs('git', ['worktree', 'remove', '--force', worktreePath], undefined, undefined, repoPath);
      this.logger.info('completed');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Failed to remove worktree "${worktreePath}" (continuing): ${message}`);
    }
  }

  async mergeLocal(repoPath: string, branch: string, baseBranch: string): Promise<void> {
    this.logger.info(`input=${JSON.stringify({ repoPath, branch, baseBranch })}`);
    const hasUncommitted = await this.hasUncommittedChanges(repoPath);
    if (hasUncommitted) {
      this.logger.warn(`Repo "${repoPath}" has uncommitted changes before merging branch "${branch}".`);
    }

    const targetBranch = baseBranch?.trim() || (await this.currentBranch(repoPath));

    await this.bashAdapter.runBashWithArgs('git', ['checkout', targetBranch], undefined, undefined, repoPath);
    await this.bashAdapter.runBashWithArgs('git', ['merge', '--no-ff', branch], undefined, undefined, repoPath);
    this.logger.info('completed');
  }

  async hasUncommittedChanges(worktreePath: string): Promise<boolean> {
    const output = await this.bashAdapter.runBashWithArgs('git', ['status', '--porcelain'], undefined, undefined, worktreePath);
    return output.trim().length > 0;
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
