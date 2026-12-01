import type { GitStatusEntity } from '../entities/git-status.entity';

export interface GitRepositoryOverview {
  branch: string;
  detached: boolean;
  dirtyCount: number;
  stagedCount: number;
  ahead: number | null;
  behind: number | null;
  hasUpstream: boolean;
  hasOrigin: boolean;
}

export abstract class GitServiceContract {
  abstract getCurrentBranch(cwd: string): Promise<{ branch: string; detached: boolean }>;
  abstract getGitStatus(cwd: string, options?: { includeIgnoredPaths?: boolean }): Promise<GitStatusEntity>;
  abstract getRepositoryOverview(cwd: string): Promise<GitRepositoryOverview>;
  abstract listLocalBranches(cwd: string): Promise<string[]>;
}
