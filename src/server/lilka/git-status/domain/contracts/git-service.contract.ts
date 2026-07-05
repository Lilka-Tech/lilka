import type { GitStatusEntity } from '../entities/git-status.entity';

export abstract class GitServiceContract {
  abstract getCurrentBranch(cwd: string): Promise<{ branch: string; detached: boolean }>;
  abstract getGitStatus(cwd: string, options?: { includeIgnoredPaths?: boolean }): Promise<GitStatusEntity>;
  abstract stageFile(cwd: string, path: string): Promise<{ success: boolean }>;
  abstract unstageFile(cwd: string, path: string): Promise<{ success: boolean }>;
}
