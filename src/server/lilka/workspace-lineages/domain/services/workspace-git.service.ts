import { realpath } from 'node:fs/promises';
import { basename, dirname } from 'node:path';
import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { BashAdapter } from '@/server/lilka/tools/outbound/adapters/bash.adapter';

export class WorkspaceGitConcurrentRefUpdateError extends Error {
  constructor(branch: string) {
    super(`Destination branch "${branch}" moved concurrently.`);
    this.name = 'WorkspaceGitConcurrentRefUpdateError';
  }
}

@Injectable()
export class WorkspaceGitService {
  constructor(
    private readonly bash: BashAdapter,
    @InjectPinoLogger(WorkspaceGitService.name)
    private readonly logger: PinoLogger,
  ) {}

  async resolveCommit(repositoryPath: string, ref = 'HEAD'): Promise<string> {
    this.logger.info(`input=${JSON.stringify({ repositoryPath, ref })}`);
    const result = (await this.bash.runBashWithArgs('git', ['rev-parse', '--verify', `${ref}^{commit}`], undefined, undefined, repositoryPath)).trim();
    this.logger.info(`completed sha="${result}"`);
    return result;
  }

  async currentBranch(repositoryPath: string): Promise<string> {
    this.logger.info(`input=repositoryPath="${repositoryPath}"`);
    const result = (await this.bash.runBashWithArgs('git', ['branch', '--show-current'], undefined, undefined, repositoryPath)).trim();
    this.logger.info(`completed branch="${result}"`);
    return result;
  }

  async canonicalRepositoryPath(repositoryPath: string): Promise<string> {
    this.logger.info(`input=repositoryPath="${repositoryPath}"`);
    const commonDir = (
      await this.bash.runBashWithArgs('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], undefined, undefined, repositoryPath)
    ).trim();
    const canonicalCommonDir = await realpath(commonDir);
    const result = basename(canonicalCommonDir) === '.git' ? dirname(canonicalCommonDir) : canonicalCommonDir;
    this.logger.info(`completed repositoryPath="${result}"`);
    return result;
  }

  async changedFiles(worktreePath: string, baseSha: string, headSha: string): Promise<string[]> {
    this.logger.info(`input=${JSON.stringify({ worktreePath, baseSha, headSha })}`);
    const output = await this.bash.runBashWithArgs('git', ['diff', '--name-only', baseSha, headSha], undefined, undefined, worktreePath);
    const result = output
      .split('\n')
      .map((file) => file.trim())
      .filter(Boolean);
    this.logger.info(`completed count=${result.length}`);
    return result;
  }

  async hasUncommittedChanges(repositoryPath: string): Promise<boolean> {
    this.logger.info(`input=repositoryPath="${repositoryPath}"`);
    const output = await this.bash.runBashWithArgs('git', ['status', '--porcelain'], undefined, undefined, repositoryPath);
    const result = output
      .split('\n')
      .filter(Boolean)
      .some((line) => !line.endsWith(' .lilka-worktrees/') && !line.endsWith(' .lilka-worktrees'));
    this.logger.info(`completed dirty=${result}`);
    return result;
  }

  async isAncestor(repositoryPath: string, ancestorSha: string, descendantSha: string): Promise<boolean> {
    this.logger.info(`input=${JSON.stringify({ repositoryPath, ancestorSha, descendantSha })}`);
    try {
      await this.bash.runBashWithArgs('git', ['merge-base', '--is-ancestor', ancestorSha, descendantSha], undefined, undefined, repositoryPath);
      this.logger.info('completed ancestor=true');
      return true;
    } catch {
      this.logger.info('completed ancestor=false');
      return false;
    }
  }

  async assertMergeable(repositoryPath: string, destinationSha: string, revisionSha: string): Promise<void> {
    this.logger.info(`input=${JSON.stringify({ repositoryPath, destinationSha, revisionSha })}`);
    await this.bash.runBashWithArgs('git', ['merge-tree', '--write-tree', destinationSha, revisionSha], undefined, undefined, repositoryPath);
    this.logger.info('completed');
  }

  async promoteRevisionAtomically(repositoryPath: string, destinationBranch: string, expectedDestinationSha: string, revisionSha: string): Promise<string> {
    this.logger.info(`input=${JSON.stringify({ repositoryPath, destinationBranch, expectedDestinationSha, revisionSha })}`);
    if (await this.isAncestor(repositoryPath, revisionSha, expectedDestinationSha)) {
      this.logger.info(`completed headSha="${expectedDestinationSha}" alreadyContained=true`);
      return expectedDestinationSha;
    }

    const mergeTreeOutput = await this.bash.runBashWithArgs(
      'git',
      ['merge-tree', '--write-tree', expectedDestinationSha, revisionSha],
      undefined,
      undefined,
      repositoryPath,
    );
    const treeSha = mergeTreeOutput.trim().split('\n')[0]?.trim();
    if (!treeSha) throw new Error(`Git did not produce a merge tree for revision ${revisionSha}.`);
    const commitMessage = `Promote Lilka revision ${revisionSha.slice(0, 12)}`;
    const mergeCommitSha = (
      await this.bash.runBashWithArgs(
        'git',
        ['commit-tree', treeSha, '-p', expectedDestinationSha, '-p', revisionSha, '-m', commitMessage],
        undefined,
        undefined,
        repositoryPath,
      )
    ).trim();

    try {
      await this.bash.runBashWithArgs(
        'git',
        ['update-ref', `refs/heads/${destinationBranch}`, mergeCommitSha, expectedDestinationSha],
        undefined,
        undefined,
        repositoryPath,
      );
    } catch {
      throw new WorkspaceGitConcurrentRefUpdateError(destinationBranch);
    }
    if ((await this.currentBranch(repositoryPath)) === destinationBranch) {
      try {
        // update-ref gives us an atomic compare-and-swap. A two-tree read-tree
        // then updates the checked-out index/worktree only where it still
        // matches the expected old commit; concurrent local edits make it fail
        // instead of being overwritten. There is never a MERGE_HEAD.
        await this.bash.runBashWithArgs('git', ['read-tree', '-u', '-m', expectedDestinationSha, mergeCommitSha], undefined, undefined, repositoryPath);
      } catch (error) {
        try {
          await this.bash.runBashWithArgs(
            'git',
            ['update-ref', `refs/heads/${destinationBranch}`, expectedDestinationSha, mergeCommitSha],
            undefined,
            undefined,
            repositoryPath,
          );
        } catch (rollbackError) {
          throw new Error(
            `Promotion worktree update failed and ref rollback also failed. Git/DB reconciliation is required: ${
              rollbackError instanceof Error ? rollbackError.message : String(rollbackError)
            }`,
          );
        }
        throw error;
      }
    }
    this.logger.info(`completed headSha="${mergeCommitSha}" alreadyContained=false`);
    return mergeCommitSha;
  }

  async removeCleanWorktree(repositoryPath: string, worktreePath: string): Promise<boolean> {
    this.logger.info(`input=${JSON.stringify({ repositoryPath, worktreePath })}`);
    if (await this.hasUncommittedChanges(worktreePath)) {
      this.logger.warn(`worktreePath="${worktreePath}" cleanup skipped because it is dirty`);
      return false;
    }
    await this.bash.runBashWithArgs('git', ['worktree', 'remove', worktreePath], undefined, undefined, repositoryPath);
    this.logger.info('completed removed=true');
    return true;
  }
}
