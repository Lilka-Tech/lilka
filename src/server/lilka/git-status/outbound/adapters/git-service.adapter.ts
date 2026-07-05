import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { ExecHelper } from '@server/shared/helpers/exec.helper';
import { PathHelper } from '@server/shared/helpers/path.helper';
import { ResultHelper } from '@server/shared/helpers/result.helper';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { GitServiceContract } from '../../domain/contracts/git-service.contract';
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
}
