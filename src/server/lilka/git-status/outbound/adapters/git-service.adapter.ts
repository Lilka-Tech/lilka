import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { ExecHelper } from '@server/shared/helpers/exec.helper';
import { PathHelper } from '@server/shared/helpers/path.helper';
import { ResultHelper } from '@server/shared/helpers/result.helper';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { isUserFacingGitBranch } from '@/server/shared/helpers/git-branch.helper';
import { GitServiceContract, type GitCommandResult, type GitPushOptions, type GitRepositoryOverview } from '../../domain/contracts/git-service.contract';
import type { GitStatusEntity } from '../../domain/entities/git-status.entity';
import { GitStatusPorcelainParser } from '../helpers/git.helper';

@Injectable()
export class GitServiceAdapter implements GitServiceContract {
  constructor(
    @InjectPinoLogger(GitServiceAdapter.name)
    private readonly logger: PinoLogger,
  ) {}

  async getCurrentBranch(cwd: string): Promise<{ branch: string; detached: boolean }> {
    const [result, error] = await ResultHelper.execute(async () => {
      const { stdout, exitCode } = await ExecHelper.execFile('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
        cwd,
        timeout: 5000,
      });

      if (exitCode !== null && exitCode !== 0) {
        throw new Error(`Git exited with code ${exitCode}`);
      }

      const branch = stdout.trim();

      return { branch, detached: branch === 'HEAD' };
    });

    if (error) {
      this.logger.error({ cwd, error }, 'Failed to get current branch');
      throw new InternalServerErrorException(`Git operation failed: ${error.message}`);
    }

    return result;
  }

  async getGitStatus(cwd: string, options?: { includeIgnoredPaths?: boolean }): Promise<GitStatusEntity> {
    const includeIgnoredPaths = options?.includeIgnoredPaths ?? true;
    const [result, error] = await ResultHelper.execute(async () => {
      const gitCwd = await PathHelper.resolveCwd(cwd);
      const [statusResult, branchResult, rootResult, ignoredResult] = await Promise.all([
        GitStatusPorcelainParser.execGit(['status', '--porcelain=v1', '-z'], {
          cwd: gitCwd,
          maxBuffer: GitStatusPorcelainParser.GIT_STATUS_MAX_BUFFER,
          timeout: 8000,
        }).catch(() =>
          GitStatusPorcelainParser.execGit(['status', '--porcelain=v1'], {
            cwd: gitCwd,
            maxBuffer: GitStatusPorcelainParser.GIT_STATUS_MAX_BUFFER,
            timeout: 8000,
          }).catch(() => ({
            stdout: '',
          })),
        ),
        GitStatusPorcelainParser.execGit(['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: gitCwd, timeout: 5000 }).catch(() => ({ stdout: '' })),
        GitStatusPorcelainParser.execGit(['rev-parse', '--show-toplevel'], { cwd: gitCwd, timeout: 5000 }).catch(() => ({ stdout: '' })),
        includeIgnoredPaths
          ? GitStatusPorcelainParser.execGit(['ls-files', '--others', '--ignored', '--exclude-standard', '--directory', '--full-name', '-z'], {
              cwd: gitCwd,
              maxBuffer: GitStatusPorcelainParser.GIT_STATUS_MAX_BUFFER,
              timeout: 8000,
            }).catch(() => ({ stdout: '' }))
          : Promise.resolve({ stdout: '' }),
      ]);

      const entries = GitStatusPorcelainParser.parse(statusResult.stdout);
      const branch = branchResult.stdout.trim();
      const rawRoot = rootResult.stdout.trim() || gitCwd;
      const root = await GitStatusPorcelainParser.resolveWorkspaceRootAlias(cwd, gitCwd, rawRoot);
      const ignoredPaths = GitStatusPorcelainParser.parseGitPathList(ignoredResult.stdout);

      return { entries, branch, root, ignoredPaths } as GitStatusEntity;
    });

    if (error) {
      this.logger.error({ cwd, error }, 'Failed to get git status');
      throw new InternalServerErrorException(`Git status check failed: ${error.message}`);
    }

    return result;
  }

  async stageFile(cwd: string, filePath: string): Promise<{ success: boolean }> {
    const [result, error] = await ResultHelper.execute(async () => {
      const execResult = await ExecHelper.execFile('git', ['add', '--', filePath], { cwd, timeout: 8000 });

      if (execResult.exitCode !== null && execResult.exitCode !== 0) {
        throw new Error(`Git exited with code ${execResult.exitCode}: ${execResult.stderr || execResult.stdout}`);
      }

      return { success: true };
    });

    if (error) {
      this.logger.error({ cwd, filePath, error }, 'Failed to stage file');
      throw new InternalServerErrorException(`Git stage failed: ${error.message}`);
    }

    return result;
  }

  async unstageFile(cwd: string, filePath: string): Promise<{ success: boolean }> {
    const [result, error] = await ResultHelper.execute(async () => {
      const execResult = await ExecHelper.execFile('git', ['restore', '--staged', '--', filePath], { cwd, timeout: 8000 });

      if (execResult.exitCode !== null && execResult.exitCode !== 0) {
        throw new Error(`Git exited with code ${execResult.exitCode}: ${execResult.stderr || execResult.stdout}`);
      }

      return { success: true };
    });

    if (error) {
      this.logger.error({ cwd, filePath, error }, 'Failed to unstage file');
      throw new InternalServerErrorException(`Git unstage failed: ${error.message}`);
    }

    return result;
  }

  async getRepositoryOverview(cwd: string): Promise<GitRepositoryOverview> {
    const status = await this.getGitStatus(cwd, { includeIgnoredPaths: false });
    const { branch, detached } = await this.getCurrentBranch(cwd);
    const stagedCount = status.entries.filter((entry) => entry.staged).length;
    const dirtyCount = status.entries.length;
    const upstream = await this.readUpstream(cwd);
    const aheadBehind = upstream ? await this.readAheadBehind(cwd) : null;
    const hasOrigin = await this.readHasOrigin(cwd);

    return {
      branch,
      detached,
      dirtyCount,
      stagedCount,
      ahead: aheadBehind?.ahead ?? null,
      behind: aheadBehind?.behind ?? null,
      hasUpstream: Boolean(upstream),
      hasOrigin,
    };
  }

  async listLocalBranches(cwd: string): Promise<string[]> {
    const [result, error] = await ResultHelper.execute(async () => {
      const { stdout, exitCode } = await ExecHelper.execFile('git', ['for-each-ref', '--sort=-committerdate', 'refs/heads/', '--format=%(refname:short)'], {
        cwd,
        timeout: 8000,
      });
      if (exitCode !== null && exitCode !== 0) {
        throw new Error(`Git exited with code ${exitCode}: ${stdout}`);
      }
      return stdout
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .filter(isUserFacingGitBranch);
    });

    if (error) {
      this.logger.error({ cwd, error }, 'Failed to list branches');
      throw new InternalServerErrorException(`Git branch list failed: ${error.message}`);
    }

    return result;
  }

  async checkoutBranch(cwd: string, branch: string): Promise<GitCommandResult> {
    return this.runGitCommand(cwd, ['checkout', branch], 'checkout');
  }

  async createBranch(cwd: string, name: string, startPoint?: string): Promise<GitCommandResult> {
    const args = startPoint ? ['branch', name, startPoint] : ['branch', name];
    return this.runGitCommand(cwd, args, 'create branch');
  }

  async pullRepository(cwd: string, remote?: string, branch?: string): Promise<GitCommandResult> {
    const upstream = await this.readUpstream(cwd);
    const resolvedRemote = remote ?? upstream?.remote;
    const resolvedBranch = branch ?? upstream?.branch;
    if (!resolvedRemote || !resolvedBranch) {
      throw new InternalServerErrorException('Nenhum upstream configurado para pull.');
    }
    return this.runGitCommand(cwd, ['pull', '--ff-only', resolvedRemote, resolvedBranch], 'pull');
  }

  async pushRepository(cwd: string, remote?: string, branch?: string, options: GitPushOptions = {}): Promise<GitCommandResult> {
    const { setUpstream = false, force = false, forceWithLease = false } = options;
    if (force && forceWithLease) {
      throw new InternalServerErrorException('Escolha apenas um tipo de push forçado.');
    }
    const current = await this.getCurrentBranch(cwd);
    if (current.detached) {
      throw new InternalServerErrorException('Não é possível fazer push em HEAD detached.');
    }
    const upstream = await this.readUpstream(cwd);
    const resolvedRemote = remote ?? upstream?.remote ?? 'origin';
    const resolvedBranch = branch ?? upstream?.branch ?? current.branch;
    if (resolvedRemote === 'origin' && !(await this.readHasOrigin(cwd))) {
      throw new InternalServerErrorException('Nenhum remote origin configurado.');
    }
    const args = ['push'];
    if (setUpstream || !upstream) args.push('--set-upstream');
    if (forceWithLease) args.push('--force-with-lease');
    else if (force) args.push('--force');
    args.push(resolvedRemote, resolvedBranch);
    return this.runGitCommand(cwd, args, 'push');
  }

  async commitRepository(cwd: string, message: string): Promise<GitCommandResult> {
    return this.runGitCommand(cwd, ['commit', '-m', message], 'commit');
  }

  private async readHasOrigin(cwd: string): Promise<boolean> {
    const [result] = await ResultHelper.execute(async () => {
      const { stdout, exitCode } = await ExecHelper.execFile('git', ['remote'], { cwd, timeout: 5000 });
      if (exitCode !== null && exitCode !== 0) return false;
      return stdout
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .includes('origin');
    });
    return result ?? false;
  }

  private async readUpstream(cwd: string): Promise<{ remote: string; branch: string } | null> {
    const [result] = await ResultHelper.execute(async () => {
      const { stdout, exitCode } = await ExecHelper.execFile('git', ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'], {
        cwd,
        timeout: 5000,
      });
      if (exitCode !== null && exitCode !== 0) return null;
      const value = stdout.trim();
      const slash = value.indexOf('/');
      if (slash <= 0) return null;
      return { remote: value.slice(0, slash), branch: value.slice(slash + 1) };
    });
    return result ?? null;
  }

  private async readAheadBehind(cwd: string): Promise<{ ahead: number; behind: number } | null> {
    const [result] = await ResultHelper.execute(async () => {
      const { stdout, exitCode } = await ExecHelper.execFile('git', ['rev-list', '--left-right', '--count', '@{u}...HEAD'], {
        cwd,
        timeout: 5000,
      });
      if (exitCode !== null && exitCode !== 0) return null;
      const [behindRaw, aheadRaw] = stdout.trim().split(/\s+/);
      const behind = Number(behindRaw);
      const ahead = Number(aheadRaw);
      if (!Number.isFinite(ahead) || !Number.isFinite(behind)) return null;
      return { ahead, behind };
    });
    return result ?? null;
  }

  private async runGitCommand(cwd: string, args: string[], label: string): Promise<GitCommandResult> {
    const [result, error] = await ResultHelper.execute(async () => {
      const execResult = await ExecHelper.execFile('git', args, { cwd, timeout: 120_000 });
      if (execResult.exitCode !== null && execResult.exitCode !== 0) {
        throw new Error(execResult.stderr || execResult.stdout || `Git ${label} failed`);
      }
      return { success: true, output: (execResult.stdout || execResult.stderr || '').trim() };
    });

    if (error) {
      this.logger.error({ cwd, args, error }, `Failed to run git ${label}`);
      throw new InternalServerErrorException(error.message);
    }

    return result;
  }
}
