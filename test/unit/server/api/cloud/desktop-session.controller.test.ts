import { expect, test } from 'bun:test';
import { UnauthorizedException } from '@nestjs/common';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { ApiAccessTokenService } from '@/server/api/auth/domain/services/api-access-token.service';
import { DesktopSessionController } from '@/server/apps/coding-agents/cloud/inbound/desktop-session.controller';
import { RestTenantContextService } from '@/server/apps/coding-agents/cloud/inbound/rest-tenant-context.service';

test('desktop session verifies JWT and tenant, exposes only resolved identity and forbids API keys', async () => {
  const old = process.env.API_JWT_SECRET;
  process.env.API_JWT_SECRET = 'isolated-desktop-session-test-signing-key';
  const tokens = new ApiAccessTokenService({ warn() {} } as any);
  if (old === undefined) delete process.env.API_JWT_SECRET;
  else process.env.API_JWT_SECRET = old;
  const context = new RestTenantContextService(
    tokens,
    {
      require: async (ctx: any) => {
        if (ctx.tenantId !== 'tenant-a') throw new UnauthorizedException('Tenant denied');
        return { tenantId: 'tenant-a', userId: 'resolved-user', role: 'owner' };
      },
    } as any,
    {
      authenticate: async () => {
        throw Error('must not accept API keys');
      },
    } as any,
  );
  const module = await Test.createTestingModule({
    controllers: [DesktopSessionController],
    providers: [
      { provide: ApiAccessTokenService, useValue: tokens },
      { provide: RestTenantContextService, useValue: context },
    ],
  }).compile();
  const app = module.createNestApplication(new FastifyAdapter(), { logger: false });
  await app.init();
  const http = app.getHttpAdapter().getInstance();
  try {
    const token = await tokens.signAccessToken({ sub: 'account|actual', email: 'qa@example.invalid', name: 'QA' });
    const headers = { authorization: `Bearer ${token}`, 'x-lilka-tenant-id': 'tenant-a' };
    const response = await http.inject({ method: 'GET', url: '/v1/desktop/session', headers });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ principalId: 'account|actual', userId: 'resolved-user', tenantId: 'tenant-a' });
    expect(response.headers['cache-control']).toBe('no-store');
    expect((await http.inject({ method: 'GET', url: '/v1/desktop/session' })).statusCode).toBe(401);
    expect((await http.inject({ method: 'GET', url: '/v1/desktop/session', headers: { ...headers, 'x-lilka-tenant-id': 'tenant-other' } })).statusCode).toBe(
      401,
    );
    expect((await http.inject({ method: 'GET', url: '/v1/desktop/session', headers: { ...headers, authorization: 'Bearer invalid' } })).statusCode).toBe(401);
    expect(
      (await http.inject({ method: 'GET', url: '/v1/desktop/session', headers: { ...headers, authorization: 'Bearer lk_live_not_a_user' } })).statusCode,
    ).toBe(401);
  } finally {
    await app.close();
  }
});
