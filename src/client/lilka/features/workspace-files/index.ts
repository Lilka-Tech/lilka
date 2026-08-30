export type { WorkspaceFileContextMenuAction, WorkspaceFileContextMenuProps } from './components/WorkspaceFileContextMenu';
export { WorkspaceFileContextMenu } from './components/WorkspaceFileContextMenu';
export { WorkspaceGitStatusBadge, type WorkspaceGitStatusBadgeProps } from './components/WorkspaceGitStatusBadge';
export {
  createGitStatusDecorationSnapshot,
  GIT_STATUS_META,
  type GitStatusDecorationSnapshot,
  type GitStatusEntry,
  type GitStatusKind,
  type GitTreeStatus,
  isPathIgnoredByGitPaths,
  normalizeGitPath,
  statusKindForEntry,
  toRelativePath,
  useGitStatusDecorations,
} from './hooks/useGitStatusDecorations';
export {
  createPromptFileCandidate,
  getPromptMentionDirectory,
  isHiddenPromptFileCandidateName,
  isPromptFileCandidateVisible,
  type PromptDirectoryEntry,
  useRootPromptFileCandidates,
} from './hooks/usePromptFileCandidates';
export { useWorkspaceFileActions } from './hooks/useWorkspaceFileActions';
export type { WorkspaceFileActionSettledHandler, WorkspaceFileEntry } from './types';
export { joinWorkspacePath, suggestedDuplicatePath, workspaceFileName, workspaceFileParentPath, workspaceRelativePath } from './workspaceFilePath.helpers';
