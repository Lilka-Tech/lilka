export type RemoteGitBranchOwnerKind = 'conversation' | 'task';

export type RemoteGitBranchOwner = {
  kind: RemoteGitBranchOwnerKind;
  id: string;
};

export type RemoteGitBranchScope = {
  projectId?: string | null;
  conversationId?: string | null;
  taskId?: string | null;
};

export type RemoteGitBranchSession = {
  ownerKind: RemoteGitBranchOwnerKind;
  ownerId: string;
  projectId: string | null;
  remoteUrl: string;
  sanitizedRemoteUrl: string;
  remoteName: string;
  branch: string;
  baseBranch: string | null;
  checkoutPath: string;
  repoLabel: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ListBranchesInput = {
  repository?: string;
  remoteUrl?: string;
};

export type ListBranchesResult = {
  repository: string | null;
  defaultBranch: string | null;
  branches: string[];
  activeBranch: string | null;
};

export type UseBranchInput = {
  branch: string;
  baseBranch?: string;
  repository?: string;
  remoteUrl?: string;
  reset?: boolean;
};

export type UseBranchResult = {
  branch: string;
  baseBranch: string | null;
  repository: string | null;
  created: boolean;
  headSha: string | null;
  dirty: boolean;
  ahead: number;
  behind: number;
};

export type BranchStatusInput = {
  fetch?: boolean;
};

export type BranchFileStatus = {
  path: string;
  status: string;
};

export type BranchStatusResult = {
  active: boolean;
  branch: string | null;
  actualBranch: string | null;
  branchDrift: boolean;
  repository: string | null;
  headSha: string | null;
  dirty: boolean;
  files: BranchFileStatus[];
  ahead: number;
  behind: number;
};

export type SyncBranchInput = {
  strategy?: 'ff-only' | 'rebase' | 'merge';
  fromBranch?: string;
};

export type SyncBranchResult = {
  branch: string;
  sourceBranch: string;
  strategy: 'ff-only' | 'rebase' | 'merge';
  headSha: string | null;
  updated: boolean;
  output: string;
};

export type PublishBranchInput = {
  message?: string;
  files?: string[];
  commitChanges?: boolean;
  forceWithLease?: boolean;
};

export type PublishBranchResult = {
  published: boolean;
  branch: string;
  commitSha: string | null;
  committedFiles: string[];
  alreadyUpToDate: boolean;
  output: string;
};

export type WorkspaceReadFileInput = {
  path: string;
  startLine?: number;
  endLine?: number;
};

export type WorkspaceWriteFileInput = {
  path: string;
  content: string;
  createOnly?: boolean;
};

export type WorkspaceEditFileInput = {
  path: string;
  oldText?: string;
  newText?: string;
  replaceAll?: boolean;
  startLine?: number;
  endLine?: number;
  content?: string;
};

export type WorkspaceDeleteFileInput = {
  path: string;
};

export type WorkspaceListFilesInput = {
  path?: string;
  recursive?: boolean;
  maxDepth?: number;
};

export type WorkspaceSearchCodeInput = {
  query: string;
  path?: string;
  regex?: boolean;
  ignoreCase?: boolean;
  maxResults?: number;
};

export type WorkspaceRunCommandInput = {
  command: string;
  cwd?: string;
  timeoutMs?: number;
};

export type WorkspaceCommandResult = {
  output: string;
  exitCode: number | null;
  signal: string | null;
  timedOut: boolean;
};
