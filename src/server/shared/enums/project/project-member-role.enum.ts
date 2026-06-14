export enum ProjectMemberRole {
  OWNER = 'owner',
  EDITOR = 'editor',
  VIEWER = 'viewer',
}

const ROLE_RANK: Record<ProjectMemberRole, number> = {
  [ProjectMemberRole.OWNER]: 3,
  [ProjectMemberRole.EDITOR]: 2,
  [ProjectMemberRole.VIEWER]: 1,
};

export function projectMemberRoleRank(role: string): number {
  return ROLE_RANK[role as ProjectMemberRole] ?? 0;
}

export function hasMinProjectMemberRole(role: string, minimum: ProjectMemberRole): boolean {
  return projectMemberRoleRank(role) >= projectMemberRoleRank(minimum);
}
