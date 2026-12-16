import type { WorkspaceSelectionMember } from '@/server/lilka/projects/worktrees/domain/workspace-selection';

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
