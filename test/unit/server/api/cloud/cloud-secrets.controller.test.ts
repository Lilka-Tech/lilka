import { expect, test } from 'bun:test';
import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { EntitlementPolicy } from '@/server/api/billing/domain/services/entitlement.policy';
import { SecretVaultJournalService } from '@/server/api/shared/secrets/secret-vault-journal.service';
import { SecretManagementService } from '@/server/apps/coding-agents/cloud/domain/services/secret-management.service';
import { CloudSecretsController } from '@/server/apps/coding-agents/cloud/inbound/cloud-secrets.controller';
import { RestTenantContextService } from '@/server/apps/coding-agents/cloud/inbound/rest-tenant-context.service';

test('cloud secret HTTP requires tenant permission and Pro writes; refuses identity overrides and reveals no value', async () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const calls: unknown[] = [];
  const safe = { id, name: 'API_KEY', version: 1, status: 'active' };
  const module = await Test.createTestingModule({
    controllers: [CloudSecretsController],
    providers: [
      {
        provide: SecretVaultJournalService,
        useValue: { status: async (tenantId: string) => ({ counts: { retired: 1 }, cleanupFailures: 0, lastCheckedAt: null }) },
      },
      {
        provide: SecretManagementService,
        useValue: {
          list: async (tenant: string) => {
            calls.push(['list', tenant]);
            return [safe];
          },
          create: async (...args: unknown[]) => {
            calls.push(['create', ...args]);
            return safe;
          },
          rotate: async (...args: unknown[]) => {
            calls.push(['rotate', ...args]);
            return { ...safe, version: 2 };
          },
          revoke: async (...args: unknown[]) => {
            calls.push(['revoke', ...args]);
          },
        },
      },
      {
        provide: RestTenantContextService,
        useValue: {
          require: async (auth: string, tenantId: string, permission: string) => {
            if (!auth || auth === 'Bearer invalid') throw new UnauthorizedException();
            if (!['qa-tenant', 'qa-free'].includes(tenantId)) throw new ForbiddenException();
            if (auth === 'Bearer readonly' && permission !== 'secrets:read') throw new ForbiddenException();
            return { tenantId, userId: 'resolved-actor' };
          },
        },
      },
      {
        provide: EntitlementPolicy,
        useValue: {
          require: async (tenant: string, feature: string) => {
            expect(feature).toBe('project_secrets');
            if (tenant === 'qa-free') throw new ForbiddenException();
          },
        },
      },
    ],
  }).compile();
  const app = module.createNestApplication(new FastifyAdapter(), { logger: false });
  await app.init();
  const http = app.getHttpAdapter().getInstance();
  const headers = { authorization: 'Bearer owner', 'x-lilka-tenant-id': 'qa-tenant' };
  try {
    expect((await http.inject({ method: 'GET', url: '/v1/cloud/secrets' })).statusCode).toBe(401);
    expect((await http.inject({ method: 'GET', url: '/v1/cloud/secrets/maintenance-status' })).statusCode).toBe(401);
    expect((await http.inject({ method: 'GET', url: '/v1/cloud/secrets/maintenance-status', headers })).json()).toEqual({
      counts: { retired: 1 },
      cleanupFailures: 0,
      lastCheckedAt: null,
    });
    expect((await http.inject({ method: 'GET', url: '/v1/cloud/secrets', headers: { ...headers, 'x-lilka-tenant-id': 'foreign' } })).statusCode).toBe(403);
    expect((await http.inject({ method: 'GET', url: '/v1/cloud/secrets', headers: { ...headers, authorization: 'Bearer readonly' } })).statusCode).toBe(200);
    for (const suffix of ['', `/${id}/rotate`, `/${id}/revoke`]) {
      expect(
        (await http.inject({ method: 'POST', url: `/v1/cloud/secrets${suffix}`, headers: { ...headers, authorization: 'Bearer readonly' }, payload: {} }))
          .statusCode,
      ).toBe(403);
      expect(
        (await http.inject({ method: 'POST', url: `/v1/cloud/secrets${suffix}`, headers: { ...headers, 'x-lilka-tenant-id': 'qa-free' }, payload: {} }))
          .statusCode,
      ).toBe(403);
    }
    const before = calls.length;
    expect(
      (
        await http.inject({
          method: 'POST',
          url: '/v1/cloud/secrets',
          headers,
          payload: { name: 'API_KEY', value: 'synthetic', tenantId: 'foreign', actorId: 'forged' },
        })
      ).statusCode,
    ).toBe(400);
    expect((await http.inject({ method: 'POST', url: `/v1/cloud/secrets/${id}/revoke`, headers, payload: { value: 'unexpected' } })).statusCode).toBe(400);
    expect((await http.inject({ method: 'POST', url: '/v1/cloud/secrets/not-uuid/rotate', headers, payload: { value: 'synthetic' } })).statusCode).toBe(400);
    expect(calls).toHaveLength(before);
    const created = await http.inject({ method: 'POST', url: '/v1/cloud/secrets', headers, payload: { name: 'API_KEY', value: 'synthetic-only' } });
    expect(created.statusCode).toBe(201);
    expect(created.body).not.toContain('synthetic-only');
    expect(calls.at(-1)).toEqual(['create', 'qa-tenant', 'resolved-actor', 'API_KEY', 'synthetic-only']);
    expect((await http.inject({ method: 'POST', url: `/v1/cloud/secrets/${id}/rotate`, headers, payload: { value: 'synthetic-rotated' } })).statusCode).toBe(
      201,
    );
    expect((await http.inject({ method: 'POST', url: `/v1/cloud/secrets/${id}/revoke`, headers, payload: {} })).json()).toEqual({ success: true });
  } finally {
    await app.close();
  }
});
