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

export interface GitCommandResult {
  success: boolean;
  output: string;
}

export interface GitPushOptions {
  setUpstream?: boolean;
  force?: boolean;
  forceWithLease?: boolean;
}

export abstract class GitServiceContract {
  abstract getCurrentBranch(cwd: string): Promise<{ branch: string; detached: boolean }>;
  abstract getGitStatus(cwd: string, options?: { includeIgnoredPaths?: boolean }): Promise<GitStatusEntity>;
  abstract getRepositoryOverview(cwd: string): Promise<GitRepositoryOverview>;
  abstract listLocalBranches(cwd: string): Promise<string[]>;
  abstract checkoutBranch(cwd: string, branch: string): Promise<GitCommandResult>;
  abstract createBranch(cwd: string, name: string, startPoint?: string): Promise<GitCommandResult>;
  abstract pullRepository(cwd: string, remote?: string, branch?: string): Promise<GitCommandResult>;
  abstract pushRepository(cwd: string, remote?: string, branch?: string, options?: GitPushOptions): Promise<GitCommandResult>;
  abstract commitRepository(cwd: string, message: string): Promise<GitCommandResult>;
  abstract stageFile(cwd: string, path: string): Promise<{ success: boolean }>;
  abstract unstageFile(cwd: string, path: string): Promise<{ success: boolean }>;
}
