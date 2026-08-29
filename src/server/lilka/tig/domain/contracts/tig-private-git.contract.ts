export abstract class TigPrivateGitContract {
  abstract createDetachedWorktree(repositoryPath: string, destinationPath: string, ref: string): Promise<void>;
  abstract materializeCheckpoint(worktreePath: string, checkpointCommitSha: string): Promise<void>;
  abstract mergeTrees(repositoryPath: string, base: string, current: string, incoming: string): Promise<{ treeSha?: string; conflicts: string[] }>;
  abstract removeWorktree(repositoryPath: string, worktreePath: string): Promise<void>;
}
