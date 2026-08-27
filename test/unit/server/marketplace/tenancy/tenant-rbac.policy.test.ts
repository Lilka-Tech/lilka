import { describe, expect, test } from 'bun:test';
import { TenantRbacPolicy } from '@/server/api/tenancy/domain/policies/tenant-rbac.policy';

describe('TenantRbacPolicy', () => {
  test('billing can manage billing without gaining secret access', () => { expect(TenantRbacPolicy.allows('billing', 'billing:manage')).toBe(true); expect(TenantRbacPolicy.allows('billing', 'secrets:read')).toBe(false); });
  test('viewer is read-only and member can operate resources', () => { expect(TenantRbacPolicy.allows('viewer', 'resources:write')).toBe(false); expect(TenantRbacPolicy.allows('member', 'resources:write')).toBe(true); });
  test('only owner and admin manage members', () => { for (const role of ['owner', 'admin'] as const) expect(TenantRbacPolicy.allows(role, 'members:manage')).toBe(true); for (const role of ['member', 'billing', 'viewer'] as const) expect(TenantRbacPolicy.allows(role, 'members:manage')).toBe(false); });
});
