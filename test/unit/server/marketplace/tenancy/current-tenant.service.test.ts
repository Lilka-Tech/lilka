import { describe, expect, mock, test } from 'bun:test';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { CurrentTenantService } from '@/server/api/tenancy/domain/services/current-tenant.service';

const ctx = { externalIdentity: 'auth|1', displayName: 'User', email: 'u@example.com', avatarUrl: null, userId: null, tenantId: 'tenant-a' };

describe('CurrentTenantService', () => {
  test('provisions personal tenant and resolves explicit membership', async () => {
    const tenants = {
      ensurePersonal: mock(async () => ({})),
      findTenant: mock(async () => ({ status: 'active' })),
      findMembership: mock(async () => ({ role: 'admin' })),
    };
    const service = new CurrentTenantService({ requireUserId: mock(async () => 'user-a') } as never, tenants as never);
    expect(await service.require(ctx, 'resources:write')).toEqual({ tenantId: 'tenant-a', userId: 'user-a', role: 'admin' });
    expect(tenants.ensurePersonal).toHaveBeenCalledTimes(1);
  });

  test('defaults an absent tenant header to the authenticated user personal tenant', async () => {
    const base = {
      ensurePersonal: mock(async () => ({ id: 'personal-a' })),
      findTenant: mock(async () => ({ status: 'active' })),
      findMembership: mock(async () => ({ role: 'owner' })),
    };
    const service = new CurrentTenantService({ requireUserId: mock(async () => 'user-a') } as never, base as never);
    expect(await service.require({ ...ctx, tenantId: null })).toEqual({ tenantId: 'personal-a', userId: 'user-a', role: 'owner' });
    expect(base.findTenant).toHaveBeenCalledWith('personal-a');
  });

  test('fails closed for unknown and unauthorized explicit tenants', async () => {
    const base = { ensurePersonal: mock(async () => ({ id: 'personal-a' })), findTenant: mock(async () => null), findMembership: mock(async () => null) };
    const service = new CurrentTenantService({ requireUserId: mock(async () => 'user-a') } as never, base as never);
    base.findTenant.mockImplementation(async () => null);
    await expect(service.require(ctx)).rejects.toBeInstanceOf(NotFoundException);
    base.findTenant.mockImplementation(async () => ({ status: 'active' }));
    await expect(service.require(ctx)).rejects.toBeInstanceOf(ForbiddenException);
  });

  test('billing role cannot access secrets', async () => {
    const tenants = {
      ensurePersonal: mock(async () => ({})),
      findTenant: mock(async () => ({ status: 'active' })),
      findMembership: mock(async () => ({ role: 'billing' })),
    };
    const service = new CurrentTenantService({ requireUserId: mock(async () => 'user-a') } as never, tenants as never);
    await expect(service.require(ctx, 'secrets:read')).rejects.toBeInstanceOf(ForbiddenException);
  });
});
