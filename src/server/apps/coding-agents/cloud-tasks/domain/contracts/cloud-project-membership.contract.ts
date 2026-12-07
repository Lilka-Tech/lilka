export type CloudProjectMinRole = 'editor' | 'viewer';

export abstract class CloudProjectMembershipContract {
  abstract assertValidProjectId(projectId: string): void;
  abstract assertProjectInTenant(tenantId: string, projectId: string): Promise<void>;
  abstract assertProjectMember(userId: string, projectId: string, minRole: CloudProjectMinRole, tenantId?: string): Promise<void>;
  abstract assertRunProjectAccess(userId: string, projectId: string, minRole: CloudProjectMinRole, tenantId: string): Promise<void>;
  abstract listMemberProjectIds(userId: string, tenantId: string): Promise<Set<string>>;
}
