import type { TenantRole } from '../entities/tenant-member.entity';

export type TenantPermission =
  | 'tenant:read'
  | 'tenant:manage'
  | 'members:manage'
  | 'billing:manage'
  | 'resources:read'
  | 'resources:write'
  | 'secrets:read'
  | 'secrets:write';

const PERMISSIONS: Record<TenantRole, ReadonlySet<TenantPermission>> = {
  owner: new Set(['tenant:read', 'tenant:manage', 'members:manage', 'billing:manage', 'resources:read', 'resources:write', 'secrets:read', 'secrets:write']),
  admin: new Set(['tenant:read', 'tenant:manage', 'members:manage', 'resources:read', 'resources:write', 'secrets:read', 'secrets:write']),
  member: new Set(['tenant:read', 'resources:read', 'resources:write']),
  billing: new Set(['tenant:read', 'billing:manage']),
  viewer: new Set(['tenant:read', 'resources:read']),
};

export class TenantRbacPolicy {
  static allows(role: TenantRole, permission: TenantPermission): boolean {
    return PERMISSIONS[role].has(permission);
  }
}
