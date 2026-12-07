import type { TenantPermission } from '../contracts/current-tenant.contract';
import type { TenantRole } from '../entities/tenant-member.entity';

const READ_ONLY: readonly TenantPermission[] = ['resources:read', 'tenant:read'];
const MEMBER: readonly TenantPermission[] = [...READ_ONLY, 'resources:write', 'secrets:read', 'secrets:write'];

const PERMISSIONS_BY_ROLE: Record<TenantRole, readonly TenantPermission[] | 'all'> = {
  owner: 'all',
  admin: 'all',
  member: MEMBER,
  billing: READ_ONLY,
  viewer: READ_ONLY,
};

/** Product permissions are granted by tenant role at the multi-tenant boundary. */
export function hasTenantPermission(role: TenantRole, permission: TenantPermission | undefined): boolean {
  if (!permission) return true;
  const granted = PERMISSIONS_BY_ROLE[role] ?? READ_ONLY;
  return granted === 'all' || granted.includes(permission);
}
