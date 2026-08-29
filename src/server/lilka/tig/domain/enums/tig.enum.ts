export enum TigRootStatus {
  ACTIVE = 'active',
  INTEGRATING = 'integrating',
  CONFLICTED = 'conflicted',
  ARCHIVED = 'archived',
  FAILED = 'failed',
}

export enum TigMemberStatus {
  ACTIVE = 'active',
  INTEGRATING = 'integrating',
  CONFLICTED = 'conflicted',
  FAILED = 'failed',
}

export enum TigSessionStatus {
  ACTIVE = 'active',
  CLOSED = 'closed',
  CONFLICTED = 'conflicted',
  FAILED = 'failed',
}

export enum TigCheckpointSource {
  SCOPE = 'scope',
  ROOT = 'root',
  PRE_GIT = 'pre_git',
  POST_GIT = 'post_git',
  MIGRATION = 'migration',
  INTEGRATION = 'integration',
}

export enum TigGitOperationStatus {
  RUNNING = 'running',
  SUCCEEDED = 'succeeded',
  FAILED = 'failed',
  BLOCKED = 'blocked',
}

export const TIG_GIT_MUTATIONS = [
  'stage',
  'commit',
  'branch',
  'checkout',
  'merge',
  'rebase',
  'fetch',
  'pull',
  'push',
  'stash',
  'tag',
  'reset',
  'clean',
  'clone',
  'apply',
  'cherry_pick',
  'revert',
  'restore',
  'move',
  'remove',
  'worktree',
  'remote',
  'config',
] as const;

export type TigGitMutation = (typeof TIG_GIT_MUTATIONS)[number];
