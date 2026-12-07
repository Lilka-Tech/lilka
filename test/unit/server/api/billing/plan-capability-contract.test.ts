import { expect, it, mock } from 'bun:test';
import { EntitlementPolicy } from '@/server/api/billing/domain/services/entitlement.policy';
import { QuotaService } from '@/server/api/billing/domain/services/quota.service';
import { ProjectSecretRouter } from '@/server/api/projects/inbound/routers/project-secret.router';
import { BillingTenantLimitReader } from '@/server/apps/coding-agents/cloud/outbound/typeorm-cloud-control-plane.adapter';
import { type PaidCapability, planCapabilities } from '@/shared/billing/plan-capabilities';

const limits = { webhookEndpoints: 10, monthlyTriggers: 100, concurrentRuns: 3, monthlyComputeMs: 100000, monthlyBudgetCents: 10000 };
function policy(code: string, active = true) {
  return new EntitlementPolicy(
    { currentPlan: async () => ({ code, capabilities: ['cloud_runs', 'webhooks', 'project_secrets', 'cloud_sharing'], limits }) } as any,
    { isActive: async () => active } as any,
  );
}

it('enforces the canonical product matrix even when legacy rows claim every capability', async () => {
  for (const code of ['free', 'team', 'enterprise', 'unknown', 'toString', '__proto__']) {
    const current = policy(code);
    expect((await current.effective('tenant')).capabilities).toEqual(planCapabilities(code));
    for (const capability of ['cloud_runs', 'webhooks', 'project_secrets', 'cloud_sharing'] as PaidCapability[]) {
      if (planCapabilities(code).includes(capability)) await expect(current.require('tenant', capability)).resolves.toBeDefined();
      else await expect(current.require('tenant', capability)).rejects.toThrow('requires an active paid plan');
    }
  }
  expect((await policy('enterprise', false).effective('tenant')).capabilities).toEqual([]);
  const detached = planCapabilities('enterprise');
  detached.length = 0;
  expect(planCapabilities('enterprise')).toHaveLength(8);
});

it('permits team cloud quota and webhooks only through the canonical matrix', async () => {
  const endpoints = { countBy: mock(async () => 0) };
  const team = policy('team');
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
  const free = new ProjectSecretRouter(service as any, policy('free'), membership as any, tenant as any, {} as any);
  await expect(free.createProjectSecret({} as any, { projectId: 'project', name: 'KEY', value: 'fixture' })).rejects.toThrow('project_secrets capability');
  expect(writes).not.toHaveBeenCalled();
  await free.listProjectSecrets({} as any, { projectId: 'project' });
  expect(reads).toHaveBeenCalledTimes(1);
  const team = new ProjectSecretRouter(service as any, policy('team'), membership as any, tenant as any, {} as any);
  expect(await team.createProjectSecret({} as any, { projectId: 'project', name: 'KEY', value: 'fixture' })).toEqual({ id: 'secret' });
});
