import { describe, expect, it, mock, test } from 'bun:test';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { PublicApiExceptionFilter } from '@server/api/shared/public-api-exception.filter';
import { RestTenantContextService } from '@server/apps/coding-agents/cloud/inbound/rest-tenant-context.service';
import { DownloadAgencyUseCase } from '@server/marketplace/agency-catalog/domain/use-cases/download-agency.use-case';
import { CurrentTenantService } from '@/server/api/tenancy/domain/services/current-tenant.service';
import { AuthGuard } from '@/server/shared/middlewares/auth.guard';
import { createPinoLoggerMock } from '../../../utils/logger.mock';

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

describe('AuthGuard', () => {
  function mockContext(authHeader?: string) {
    return {
      switchToHttp: () => ({
        getRequest: () => ({
          headers: authHeader ? { authorization: authHeader } : {},
        }),
      }),
    } as any;
  }

  const guard = new AuthGuard({
    authIssuer: 'https://test.auth0.com/',
    authJwksUrl: new URL('https://test.auth0.com/.well-known/jwks.json'),
  } as any);

  it('rejects request with no Authorization header', async () => {
    await expect(guard.canActivate(mockContext())).rejects.toThrow('Invalid token');
  });

  it('rejects request with malformed Authorization header', async () => {
    await expect(guard.canActivate(mockContext('NotBearer token'))).rejects.toThrow('Invalid token');
  });

  it('rejects request with invalid JWT', async () => {
    await expect(guard.canActivate(mockContext('Bearer invalid.jwt.token'))).rejects.toThrow();
  });

  it('has canActivate method', () => {
    expect(typeof guard.canActivate).toBe('function');
  });
});

describe('CurrentTenantService', () => {
  const ctx = { externalIdentity: 'auth|1', displayName: 'User', email: 'u@example.com', avatarUrl: null, userId: null, tenantId: 'tenant-a' };

  test('provisions personal tenant and resolves explicit membership', async () => {
    const tenants = {
      ensurePersonal: mock(async () => ({})),
      findTenant: mock(async () => ({ status: 'active' })),
      findMembership: mock(async () => ({ role: 'admin' })),
    };
    const service = new CurrentTenantService({ requireUserId: mock(async () => 'user-a') } as never, tenants as never);
    expect(await service.require(ctx)).toEqual({ tenantId: 'tenant-a', userId: 'user-a', role: 'admin' });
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

  test('any membership grants tenant access', async () => {
    const tenants = {
      ensurePersonal: mock(async () => ({})),
      findTenant: mock(async () => ({ status: 'active' })),
      findMembership: mock(async () => ({ role: 'viewer' })),
    };
    const service = new CurrentTenantService({ requireUserId: mock(async () => 'user-a') } as never, tenants as never);
    await expect(service.require(ctx)).resolves.toEqual({ tenantId: 'tenant-a', userId: 'user-a', role: 'viewer' });
  });
});

describe('PublicApiExceptionFilter & unified marketplace entitlement', () => {
  it('returns a stable error envelope and propagates correlation id', () => {
    let status = 0;
    let body: any;
    const reply = {
      header: () => reply,
      status: (value: number) => {
        status = value;
        return reply;
      },
      send: (value: any) => {
        body = value;
      },
    };
    const host = { switchToHttp: () => ({ getRequest: () => ({ headers: { 'x-correlation-id': 'corr-1' } }), getResponse: () => reply }) };
    new PublicApiExceptionFilter().catch(new ForbiddenException('Cloud plan entitlement required'), host as any);
    expect(status).toBe(403);
    expect(body).toEqual({ error: { code: 'entitlement_required', message: 'Cloud plan entitlement required', correlationId: 'corr-1' } });
  });

  it('lets a tenant purchase authorize the existing catalog download path', async () => {
    const entry = {
      id: 'entry-1',
      ref: 'agency:incident',
      version: '1.0.0',
      publisherId: 'seller-user',
      status: 'published',
      price: 1000,
      packageJson: {},
      artifactId: null,
    };
    const repository = { findById: async () => entry, incrementDownloadCount: async () => {} };
    const legacy = { hasEntitlement: async () => false, findArtifactByRefAndVersion: async () => ({ payload: { name: 'paid package' } }) };
    const marketplace = {
      requireArtifactAccess: async (tenantId: string, artifact: { ref: string }) => tenantId === 'buyer-tenant' && artifact.ref === entry.ref,
    };
    const useCase = new DownloadAgencyUseCase(createPinoLoggerMock() as any, repository as any, legacy as any, marketplace as any);
    await expect(useCase.execute(entry.id, 'buyer-user', 'buyer-tenant')).resolves.toMatchObject({ packageJson: { name: 'paid package' } });
  });

  it('does not bypass either entitlement source when both deny access', async () => {
    const entry = {
      id: 'entry-1',
      ref: 'agency:incident',
      version: '1.0.0',
      publisherId: 'seller-user',
      status: 'published',
      price: 1000,
      packageJson: {},
      artifactId: null,
    };
    const useCase = new DownloadAgencyUseCase(
      createPinoLoggerMock() as any,
      { findById: async () => entry } as any,
      { hasEntitlement: async () => false } as any,
      { requireArtifactAccess: async () => false } as any,
    );
    await expect(useCase.execute(entry.id, 'buyer-user', 'buyer-tenant')).rejects.toThrow();
  });
});
