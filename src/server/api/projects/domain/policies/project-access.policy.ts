export type ProjectRole = 'manager' | 'non_manager';

export type ProjectPermission = 'project:read' | 'project:manage' | 'members:manage' | 'secrets:read' | 'secrets:write' | 'resources:write';

const PERMISSIONS: Record<ProjectRole, ReadonlySet<ProjectPermission>> = {
  manager: new Set(['project:read', 'project:manage', 'members:manage', 'secrets:read', 'secrets:write', 'resources:write']),
  non_manager: new Set(['project:read', 'resources:write']),
};

export class ProjectAccessPolicy {
  static allows(role: ProjectRole, permission: ProjectPermission): boolean {
    return PERMISSIONS[role].has(permission);
  }
}
