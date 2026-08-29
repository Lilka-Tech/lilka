import { describe, expect, test } from 'bun:test';
import type { TenantRole } from '@/server/api/tenancy/domain/entities/tenant-member.entity';
import type { TenantPermission } from '@/server/api/tenancy/domain/policies/tenant-rbac.policy';
import { TenantRbacPolicy } from '@/server/api/tenancy/domain/policies/tenant-rbac.policy';

describe('TenantRbacPolicy', () => {
  test('billing can manage billing without gaining secret access', () => {
    expect(TenantRbacPolicy.allows('billing', 'billing:manage')).toBe(true);
    expect(TenantRbacPolicy.allows('billing', 'secrets:read')).toBe(false);
  });
  test('viewer is read-only and member can operate resources', () => {
    expect(TenantRbacPolicy.allows('viewer', 'resources:write')).toBe(false);
    expect(TenantRbacPolicy.allows('member', 'resources:write')).toBe(true);
  });
  test('only owner and admin manage members', () => {
    for (const role of ['owner', 'admin'] as const) expect(TenantRbacPolicy.allows(role, 'members:manage')).toBe(true);
    for (const role of ['member', 'billing', 'viewer'] as const) expect(TenantRbacPolicy.allows(role, 'members:manage')).toBe(false);
  });
  test('matches the complete positive and negative permission matrix for every role', () => {
    const permissions: TenantPermission[] = [
      'tenant:read',
      'tenant:manage',
      'members:manage',
      'billing:manage',
      'resources:read',
      'resources:write',
      'secrets:read',
      'secrets:write',
    ];
    const expected: Record<TenantRole, TenantPermission[]> = {
      owner: permissions,
      admin: ['tenant:read', 'tenant:manage', 'members:manage', 'resources:read', 'resources:write', 'secrets:read', 'secrets:write'],
      member: ['tenant:read', 'resources:read', 'resources:write'],
      billing: ['tenant:read', 'billing:manage'],
      viewer: ['tenant:read', 'resources:read'],
    };
    for (const role of Object.keys(expected) as TenantRole[]) {
      for (const permission of permissions) expect(TenantRbacPolicy.allows(role, permission)).toBe(expected[role].includes(permission));
    }
  });
});
