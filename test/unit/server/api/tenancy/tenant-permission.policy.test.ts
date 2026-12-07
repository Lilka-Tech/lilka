import { describe, expect, it } from 'bun:test';
import { hasTenantPermission } from '@/server/api/tenancy/domain/policies/tenant-permission.policy';

describe('hasTenantPermission', () => {
  it('grants everything to owners and admins', () => {
    expect(hasTenantPermission('owner', 'tenant:manage')).toBe(true);
    expect(hasTenantPermission('admin', 'resources:write')).toBe(true);
  });

  it('limits members to product resources', () => {
    expect(hasTenantPermission('member', 'resources:write')).toBe(true);
    expect(hasTenantPermission('member', 'secrets:write')).toBe(true);
    expect(hasTenantPermission('member', 'tenant:manage')).toBe(false);
  });

  it('keeps billing and viewers read-only', () => {
    expect(hasTenantPermission('billing', 'tenant:read')).toBe(true);
    expect(hasTenantPermission('billing', 'resources:write')).toBe(false);
    expect(hasTenantPermission('viewer', 'resources:write')).toBe(false);
    expect(hasTenantPermission('viewer', 'resources:read')).toBe(true);
  });

  it('treats a missing permission as a membership-only check', () => {
    expect(hasTenantPermission('viewer', undefined)).toBe(true);
  });
});
