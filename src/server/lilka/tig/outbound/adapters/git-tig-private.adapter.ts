import { Injectable } from '@nestjs/common';
import { ExecHelper } from '@/server/shared/helpers/exec.helper';
import { TigPrivateGitContract } from '../../domain/contracts/tig-private-git.contract';

@Injectable()
export class GitTigPrivateAdapter extends TigPrivateGitContract {
  async createDetachedWorktree(repositoryPath: string, destinationPath: string, ref: string): Promise<void> {
    await this.git(repositoryPath, ['worktree', 'add', '--detach', destinationPath, ref]);
  }
  async materializeCheckpoint(worktreePath: string, checkpointCommitSha: string): Promise<void> {
    await this.git(worktreePath, ['reset', '--hard', checkpointCommitSha]);
    // A single -f removes ordinary untracked files but deliberately preserves
    // nested repositories/submodule working trees owned by other TIG members.
    await this.git(worktreePath, ['clean', '-fd']);
  }
  async mergeTrees(repositoryPath: string, base: string, current: string, incoming: string): Promise<{ treeSha?: string; conflicts: string[] }> {
    const result = await ExecHelper.execFile('git', ['merge-tree', '--write-tree', '--name-only', '--messages', '--merge-base', base, current, incoming], {
      cwd: repositoryPath,
      timeout: 60_000,
    });
    const lines = result.stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    if (result.exitCode === 0 && /^[0-9a-f]{40,64}$/i.test(lines[0] ?? '')) return { treeSha: lines[0], conflicts: [] };
    return { conflicts: lines.filter((line) => !/^[0-9a-f]{40,64}$/i.test(line)) };
  }
  async removeWorktree(repositoryPath: string, worktreePath: string): Promise<void> {
    await this.git(repositoryPath, ['worktree', 'remove', '--force', worktreePath]);
  }
  private async git(cwd: string, args: string[]): Promise<string> {
    const result = await ExecHelper.execFile('git', args, { cwd, timeout: 60_000 });
    if (result.exitCode !== 0) throw new Error(result.stderr.trim() || `git ${args[0]} failed`);
    return result.stdout.trim();
  }
}
