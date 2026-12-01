export type WorkspaceSelectionOwnerKind = 'project' | 'conversation' | 'task';

export type WorkspaceSelectionMember = {
  repositoryPath: string;
  repositoryRelativePath: string;
  worktreePath: string;
  branch: string;
  detached: boolean;
  managed: boolean;
  /** Branch/ref used when Lilka provisioned this managed worktree. */
  baseBranch?: string;
  /** Immutable creation point used by safe cleanup. Missing on legacy rows. */
  baseSha?: string;
  createdAt?: string;
};

export type WorkspaceSelection = {
  version: 1;
  members: WorkspaceSelectionMember[];
};

export type WorkspaceRequest =
  | { mode: 'current' }
  | {
      mode: 'isolated';
      baseBranches?: Record<string, string>;
      /** User-chosen branch name per repository path. Falls back to an auto-generated managed name when absent/blank. */
      branchNames?: Record<string, string>;
    };

export type WorkspaceExecutionSnapshot = {
  version: 1;
  members: Array<{
    repositoryPath: string;
    worktreePath: string;
    branch: string;
    baseSha: string;
    headSha: string;
  }>;
};

export type ManagedWorktreeCleanupResult = {
  repositoryPath: string;
  worktreePath: string;
  branch: string;
  outcome: 'removed' | 'preserved';
  reason?: 'dirty' | 'conflicted' | 'locked' | 'unpublished' | 'legacy' | 'unavailable' | 'outside-managed-root';
};

export type WorktreeDescriptor = WorkspaceSelectionMember & {
  isMain: boolean;
  assignedTo: Array<{ kind: Exclude<WorkspaceSelectionOwnerKind, 'project'>; id: string; label: string }>;
  /** No uncommitted changes and every commit already exists on a remote (or another local branch). Unknown when undefined. */
  clean?: boolean;
};

export type CreateManagedWorktreeInput = {
  projectId: string;
  ownerKind: 'conversation' | 'task';
  ownerId: string;
  repositoryPath: string;
  baseBranch: string;
  /** User-chosen branch name; sanitized server-side. Falls back to an auto-generated managed name when absent/blank. */
  branchName?: string;
};

export type CreateProjectWorktreeInput = {
  projectId: string;
  repositoryPath: string;
  baseBranch: string;
  branchName?: string;
};

export type SetOwnerWorkspaceInput = { kind: 'conversation' | 'task'; id: string; selection: WorkspaceSelection };
