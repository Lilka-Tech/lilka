import 'reflect-metadata';
import { describe, expect, test } from 'bun:test';
import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { MODULE_METADATA } from '@nestjs/common/constants';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { ApiAccessTokenService } from '@/server/api/auth/domain/services/api-access-token.service';
import { EntitlementPolicy } from '@/server/api/billing/domain/services/entitlement.policy';
import { UsageLedgerService } from '@/server/api/billing/domain/services/usage-ledger.service';
import { ProjectMembershipService } from '@/server/api/projects/domain/services/project-membership.service';
import { SecretVaultJournalService } from '@/server/api/shared/secrets/secret-vault-journal.service';
import { CloudModule } from '@/server/apps/coding-agents/cloud/cloud.module';
import {
  CloudProjectMembershipContract,
  CloudSharingEntitlementContract,
} from '@/server/apps/coding-agents/cloud/domain/contracts/cloud-project-access.contract';
import { CloudStorageLedgerContract } from '@/server/apps/coding-agents/cloud/domain/contracts/cloud-storage-ledger.contract';
import { SecretManagementService } from '@/server/apps/coding-agents/cloud/domain/services/secret-management.service';
import { CloudSecretsController } from '@/server/apps/coding-agents/cloud/inbound/cloud-secrets.controller';
import { DesktopSessionController } from '@/server/apps/coding-agents/cloud/inbound/desktop-session.controller';
import { RestTenantContextService } from '@/server/apps/coding-agents/cloud/inbound/rest-tenant-context.service';
import { createPinoLoggerMock } from '../../../../utils/logger.mock';

describe('CloudModule contract bindings', () => {
  test.each([
    [CloudProjectMembershipContract, ProjectMembershipService],
    [CloudSharingEntitlementContract, EntitlementPolicy],
    [CloudStorageLedgerContract, UsageLedgerService],
  ])('cloud contract %p resolves the existing provider instance', async (contract, implementation) => {
    const providers = Reflect.getMetadata(MODULE_METADATA.PROVIDERS, CloudModule) as Array<{ provide?: unknown; useExisting?: unknown }>;
    const binding = providers.find((provider) => provider.provide === contract);
    const instance = { marker: 'existing-singleton' };
    expect(binding?.useExisting).toBe(implementation);
    const module = await Test.createTestingModule({ providers: [binding as never, { provide: implementation, useValue: instance }] }).compile();
    try {
      expect(module.get(contract)).toBe(instance);
    } finally {
      await module.close();
    }
  });
});

describe('CloudSecretsController HTTP integration', () => {
  test('cloud secret HTTP requires tenant permission and Pro writes; refuses identity overrides and reveals no value', async () => {
    const id = '11111111-1111-4111-8111-111111111111';
    const calls: unknown[] = [];
    const safe = { id, name: 'API_KEY', version: 1, status: 'active' };
    const module = await Test.createTestingModule({
      controllers: [CloudSecretsController],
      providers: [
        {
          provide: SecretVaultJournalService,
          useValue: { status: async (_tenantId: string) => ({ counts: { retired: 1 }, cleanupFailures: 0, lastCheckedAt: null }) },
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
});

describe('DesktopSessionController HTTP integration', () => {
  test('desktop session verifies JWT and tenant, exposes only resolved identity and forbids API keys', async () => {
    const old = process.env.API_JWT_SECRET;
    process.env.API_JWT_SECRET = 'isolated-desktop-session-test-signing-key';
    const tokens = new ApiAccessTokenService(createPinoLoggerMock() as any);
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
});
