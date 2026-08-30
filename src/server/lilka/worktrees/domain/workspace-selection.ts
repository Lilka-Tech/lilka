export type WorkspaceSelectionOwnerKind = 'project' | 'conversation' | 'task';

export type WorkspaceSelectionMember = {
  repositoryPath: string;
  repositoryRelativePath: string;
  worktreePath: string;
  branch: string;
  detached: boolean;
  managed: boolean;
};

export type WorkspaceSelection = {
  version: 1;
  members: WorkspaceSelectionMember[];
};

export type WorktreeDescriptor = WorkspaceSelectionMember & {
  isMain: boolean;
  assignedTo: Array<{ kind: Exclude<WorkspaceSelectionOwnerKind, 'project'>; id: string; label: string }>;
};

export type CreateManagedWorktreeInput = {
  projectId: string;
  ownerKind: 'conversation' | 'task';
  ownerId: string;
  repositoryPath: string;
  baseBranch: string;
};

export type SetOwnerWorkspaceInput = { kind: 'conversation' | 'task'; id: string; selection: WorkspaceSelection };
