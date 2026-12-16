import { describe, expect, it, mock } from 'bun:test';
import { ForbiddenException } from '@nestjs/common';
import { EntitlementPolicy } from '@/server/api/billing/domain/services/entitlement.policy';
import { QuotaService } from '@/server/api/billing/domain/services/quota.service';
import { ProjectSecretRouter } from '@/server/api/projects/inbound/routers/project-secret.router';
import { BillingTenantLimitReader } from '@/server/apps/coding-agents/cloud/outbound/typeorm-cloud-control-plane.adapter';
import { type PaidCapability, planCapabilities } from '@/shared/billing/plan-capabilities';

const ZERO_LIMITS = { webhookEndpoints: 0, monthlyTriggers: 0, concurrentRuns: 0, monthlyComputeMs: 0, monthlyBudgetCents: 0 };
const TEAM_LIMITS = { webhookEndpoints: 10, monthlyTriggers: 100, concurrentRuns: 3, monthlyComputeMs: 100000, monthlyBudgetCents: 10000 };

function policyWithCapabilities(capabilities: string[], active = true) {
  const code = capabilities.includes('cloud_sharing') || capabilities.includes('project_secrets') ? 'enterprise' : 'free';
  const billing = { currentPlan: mock(async () => ({ code, capabilities, limits: ZERO_LIMITS })) } as any;
  const tenants = { isActive: mock(async () => active) } as any;
  return new EntitlementPolicy(billing, tenants);
}

function policyForPlan(code: string, active = true) {
  return new EntitlementPolicy(
    { currentPlan: async () => ({ code, capabilities: ['cloud_runs', 'webhooks', 'project_secrets', 'cloud_sharing'], limits: TEAM_LIMITS }) } as any,
    { isActive: async () => active } as any,
  );
}

describe('EntitlementPolicy cloud_sharing gating', () => {
  it('throws when the tenant plan does not grant cloud_sharing (CLOUD-02 non-Pro denied)', async () => {
    const policy = policyWithCapabilities(['cloud_runs', 'webhooks']);

    await expect(policy.require('tenant-free', 'cloud_sharing')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(policy.require('tenant-free', 'cloud_sharing')).rejects.toThrow('cloud_sharing capability requires an active paid plan');
  });

  it('resolves the entitlement when the plan grants cloud_sharing (CLOUD-02 Pro path allowed)', async () => {
    const policy = policyWithCapabilities(['cloud_runs', 'webhooks', 'cloud_sharing']);

    const entitlement = await policy.require('tenant-pro', 'cloud_sharing');

    expect(entitlement.capabilities).toContain('cloud_sharing');
  });
});

describe('EntitlementPolicy project_secrets gating', () => {
  it('throws when the tenant plan does not grant project_secrets (SEC-10 read-only fallback)', async () => {
    const policy = policyWithCapabilities(['cloud_runs', 'webhooks']);

    await expect(policy.require('tenant-free', 'project_secrets')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(policy.require('tenant-free', 'project_secrets')).rejects.toThrow('project_secrets capability requires an active paid plan');
  });

  it('resolves the entitlement when the plan grants project_secrets (SEC-01 Pro path)', async () => {
    const policy = policyWithCapabilities(['cloud_runs', 'webhooks', 'project_secrets']);

    const entitlement = await policy.require('tenant-pro', 'project_secrets');

    expect(entitlement.capabilities).toContain('project_secrets');
  });

  it('throws for an inactive tenant even if capabilities would otherwise include it', async () => {
    const policy = policyWithCapabilities(['project_secrets'], false);

    await expect(policy.require('tenant-suspended', 'project_secrets')).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe('Plan capability matrix contracts', () => {
  it('enforces the canonical product matrix even when legacy rows claim every capability', async () => {
    for (const code of ['free', 'team', 'enterprise', 'unknown', 'toString', '__proto__']) {
      const current = policyForPlan(code);
      expect((await current.effective('tenant')).capabilities).toEqual(planCapabilities(code));
      for (const capability of ['cloud_runs', 'webhooks', 'project_secrets', 'cloud_sharing'] as PaidCapability[]) {
        if (planCapabilities(code).includes(capability)) await expect(current.require('tenant', capability)).resolves.toBeDefined();
        else await expect(current.require('tenant', capability)).rejects.toThrow('requires an active paid plan');
      }
    }
    expect((await policyForPlan('enterprise', false).effective('tenant')).capabilities).toEqual([]);
    const detached = planCapabilities('enterprise');
    detached.length = 0;
    expect(planCapabilities('enterprise')).toHaveLength(8);
  });

  it('permits team cloud quota and webhooks only through the canonical matrix', async () => {
    const endpoints = { countBy: mock(async () => 0) };
    const team = policyForPlan('team');
    const reader = new BillingTenantLimitReader(team, endpoints as any);
    await reader.assertCanCreateWebhook('tenant');
    await reader.assertCanUseWebhook('tenant');
    expect(endpoints.countBy).toHaveBeenCalledTimes(1);
    const reserveRun = mock(async () => ({ id: 'reservation', expiresAt: new Date() }));
    const reserveTrigger = mock(async () => 'created');
    const quotas = new QuotaService(team, { aggregateUsage: async () => ({}), reserveRun, reserveTrigger } as any);
    await quotas.reserveCloudRun('tenant', 'run');
    expect(reserveRun).toHaveBeenCalledTimes(1);
    await quotas.reserveWebhookTrigger('tenant', 'delivery');
    expect(reserveTrigger).toHaveBeenCalledTimes(1);
  });

  it('routes managed secret writes through team while preserving authorized reads after downgrade', async () => {
    const writes = mock(async () => ({ id: 'secret' }));
    const row = { id: 'secret', name: 'KEY', createdAt: new Date(), updatedAt: new Date(), createdBy: 'user', status: 'active', version: 1 };
    const reads = mock(async () => [row]);
    const service = { create: writes, list: reads };
    const membership = { require: async () => ({}) };
    const tenant = { require: async () => ({ userId: 'user', tenantId: 'tenant' }) };
    const free = new ProjectSecretRouter(service as any, policyForPlan('free'), membership as any, tenant as any, {} as any);
    await expect(free.createProjectSecret({} as any, { projectId: 'project', name: 'KEY', value: 'fixture' })).rejects.toThrow('project_secrets capability');
    expect(writes).not.toHaveBeenCalled();
    await free.listProjectSecrets({} as any, { projectId: 'project' });
    expect(reads).toHaveBeenCalledTimes(1);
    const team = new ProjectSecretRouter(service as any, policyForPlan('team'), membership as any, tenant as any, {} as any);
    expect(await team.createProjectSecret({} as any, { projectId: 'project', name: 'KEY', value: 'fixture' })).toEqual({ id: 'secret' });
  });
});
