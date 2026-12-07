import { describe, expect, it } from 'bun:test';
import { RestTenantContextService } from '@server/apps/coding-agents/cloud/inbound/rest-tenant-context.service';

describe('API key tenant isolation', () => {
  const context = new RestTenantContextService(
    {
      verifyAccessToken: async () => {
        throw new Error('JWT should not be used');
      },
    } as any,
    {
      require: async () => {
        throw new Error('membership should not select an API-key tenant');
      },
    } as any,
    { authenticate: async (_token: string, scope: string) => ({ keyId: 'key-1', tenantId: 'tenant-a', scopes: [scope] }) } as any,
  );
  it('derives tenant from key and rejects caller-selected cross-tenant ids', async () => {
    await expect(context.require('Bearer lk_live_prefix.secret', undefined, 'resources:read', 'runs:read')).resolves.toMatchObject({
      tenantId: 'tenant-a',
      userId: 'api-key:key-1',
    });
    await expect(context.require('Bearer lk_live_prefix.secret', 'tenant-b', 'resources:read', 'runs:read')).rejects.toThrow();
  });
  it('rejects API keys on administration routes without an explicit scope mapping', async () => {
    await expect(context.require('Bearer lk_live_prefix.secret', undefined, 'tenant:manage')).rejects.toThrow();
  });
});
