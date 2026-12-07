/** Access capabilities required by cloud file operations; implementations are bound by CloudModule. */
export abstract class CloudProjectMembershipContract {
  abstract require(userId: string, projectId: string, permission: 'project:manage' | 'project:read' | 'resources:write', tenantId: string): Promise<unknown>;
}

export abstract class CloudSharingEntitlementContract {
  abstract require(tenantId: string, capability: 'cloud_sharing'): Promise<unknown>;
}
