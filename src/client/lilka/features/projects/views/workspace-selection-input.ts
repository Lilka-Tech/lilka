import type { WorkspaceSelection, WorkspaceSelectionMember } from '@/server/lilka/projects/worktrees/domain/workspace-selection';

export function selectProjectWorkspace(
  current: WorkspaceSelection | null,
  repositories: ReadonlyArray<{ repositoryPath: string; worktrees: ReadonlyArray<WorkspaceSelectionMember> }>,
  selected: WorkspaceSelectionMember,
): WorkspaceSelection | null {
  const repository = repositories.find((item) => item.repositoryPath === selected.repositoryPath);
  if (!current || !repository?.worktrees.some((item) => item.worktreePath === selected.worktreePath)) return null;
  if (current.members.length !== repositories.length || new Set(current.members.map((item) => item.repositoryPath)).size !== repositories.length) return null;
  if (!repositories.every((item) => current.members.some((member) => member.repositoryPath === item.repositoryPath))) return null;
  if (current.members.find((item) => item.repositoryPath === selected.repositoryPath)?.worktreePath === selected.worktreePath) return null;
  return { version: 1, members: current.members.map((item) => toWorkspaceSelectionInput(item.repositoryPath === selected.repositoryPath ? selected : item)) };
}

export function toWorkspaceSelectionInput(member: WorkspaceSelectionMember): WorkspaceSelectionMember {
  return {
    repositoryPath: member.repositoryPath,
    repositoryRelativePath: member.repositoryRelativePath,
    worktreePath: member.worktreePath,
    branch: member.branch,
    detached: member.detached,
    managed: member.managed,
    ...(member.baseBranch !== undefined ? { baseBranch: member.baseBranch } : {}),
    ...(member.baseSha !== undefined ? { baseSha: member.baseSha } : {}),
    ...(member.createdAt !== undefined ? { createdAt: member.createdAt } : {}),
  };
}
