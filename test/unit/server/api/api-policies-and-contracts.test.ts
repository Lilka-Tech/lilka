import { describe, expect, it } from 'bun:test';
import { AppRegistryService } from '@/server/api/app-registry/domain/services/app-registry.service';
import { hasTenantPermission } from '@/server/api/tenancy/domain/policies/tenant-permission.policy';
import { UpdatePreferencesInputSchema, UserPreferencesResponseSchema } from '@/server/api/users/inbound/dtos/user.dto';

function registry(capabilities: string[]) {
  return new AppRegistryService({ effective: async () => ({ capabilities, limits: {} }) } as any);
}

describe('AppRegistryService', () => {
  it('disables coding-agents for personal/free tenants', async () => {
    const [app] = await registry([]).listForTenant('tenant-personal');
    expect(app.key).toBe('coding-agents');
    expect(app.enabled).toBe(false);
  });

  it('enables coding-agents when the organization plan grants the app capability', async () => {
    const [app] = await registry(['cloud_runs', 'app:coding-agents']).listForTenant('tenant-team');
    expect(app.enabled).toBe(true);
  });

  it('fails closed when only one required capability is present', async () => {
    const [app] = await registry(['cloud_runs']).listForTenant('tenant-partial');
    expect(app.enabled).toBe(false);
  });
});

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

describe('remote user preference revision contract', () => {
  it('accepts optimistic revision and a secret-free preference envelope', () => {
    expect(UpdatePreferencesInputSchema.safeParse({ expectedRevision: 2, preferences: { schemaVersion: 1, contextWindowCapTokens: 120000 } }).success).toBe(
      true,
    );
  });

  it('requires a revision in responses', () => {
    const response = {
      revision: 0,
      defaultTemperature: 0.7,
      defaultTopP: null,
      defaultPresencePenalty: null,
      defaultFrequencyPenalty: null,
      defaultTimeout: 120000,
      preferences: null,
    };
    expect(UserPreferencesResponseSchema.safeParse(response).success).toBe(true);
    expect(UserPreferencesResponseSchema.safeParse({ ...response, revision: undefined }).success).toBe(false);
  });
});
