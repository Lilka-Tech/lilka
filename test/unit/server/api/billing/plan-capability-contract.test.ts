import { expect, it, mock } from 'bun:test';
import { EntitlementPolicy } from '@/server/api/billing/domain/services/entitlement.policy';
import { QuotaService } from '@/server/api/billing/domain/services/quota.service';
import { BillingTenantLimitReader } from '@/server/api/cloud/outbound/typeorm-cloud-control-plane.adapter';
import { ProjectSecretRouter } from '@/server/api/projects/inbound/routers/project-secret.router';
import { type PaidCapability, planCapabilities } from '@/shared/billing/plan-capabilities';

const limits = { webhookEndpoints: 10, monthlyTriggers: 100, concurrentRuns: 3, monthlyComputeMs: 100000, monthlyBudgetCents: 10000 };
function policy(code: string, active = true) {
  return new EntitlementPolicy(
    { currentPlan: async () => ({ code, capabilities: ['cloud_runs', 'webhooks', 'project_secrets', 'cloud_sharing'], limits }) } as any,
    { isActive: async () => active } as any,
  );
}

it('enforces the canonical product matrix even when legacy rows claim every capability', async () => {
  for (const code of ['free', 'plus', 'pro', 'unknown', 'toString', '__proto__']) {
    const current = policy(code);
    expect((await current.effective('tenant')).capabilities).toEqual(planCapabilities(code));
    for (const capability of ['cloud_runs', 'webhooks', 'project_secrets', 'cloud_sharing'] as PaidCapability[]) {
      if (planCapabilities(code).includes(capability)) await expect(current.require('tenant', capability)).resolves.toBeDefined();
      else await expect(current.require('tenant', capability)).rejects.toThrow('requires an active paid plan');
    }
  }
  expect((await policy('pro', false).effective('tenant')).capabilities).toEqual([]);
  const detached = planCapabilities('pro');
  detached.length = 0;
  expect(planCapabilities('pro')).toHaveLength(4);
});

it('permits Plus cloud quota while denying both creation and ingestion of webhooks before repository effects', async () => {
  const endpoints = { countBy: mock(async () => 0) };
  const plus = policy('plus');
  const reader = new BillingTenantLimitReader(plus, endpoints as any);
  await expect(reader.assertCanCreateWebhook('tenant')).rejects.toThrow('webhooks capability');
  await expect(reader.assertCanUseWebhook('tenant')).rejects.toThrow('webhooks capability');
  expect(endpoints.countBy).not.toHaveBeenCalled();
  const reserveRun = mock(async () => ({ id: 'reservation', expiresAt: new Date() }));
  const reserveTrigger = mock(async () => 'created');
  const quotas = new QuotaService(plus, { aggregateUsage: async () => ({}), reserveRun, reserveTrigger } as any);
  await quotas.reserveCloudRun('tenant', 'run');
  expect(reserveRun).toHaveBeenCalledTimes(1);
  await expect(quotas.reserveWebhookTrigger('tenant', 'delivery')).rejects.toThrow('webhooks capability');
  expect(reserveTrigger).not.toHaveBeenCalled();
  const pro = new BillingTenantLimitReader(policy('pro'), endpoints as any);
  await pro.assertCanCreateWebhook('tenant');
  await pro.assertCanUseWebhook('tenant');
  expect(endpoints.countBy).toHaveBeenCalledTimes(1);
});

it('routes managed secret writes through Pro while preserving authorized reads after downgrade', async () => {
  const writes = mock(async () => ({ id: 'secret' }));
  const row = { id: 'secret', name: 'KEY', createdAt: new Date(), updatedAt: new Date(), createdBy: 'user', status: 'active', version: 1 };
  const reads = mock(async () => [row]);
  const service = { create: writes, list: reads };
  const membership = { require: async () => ({}) };
  const tenant = { require: async () => ({ userId: 'user', tenantId: 'tenant' }) };
  const plus = new ProjectSecretRouter(service as any, policy('plus'), membership as any, tenant as any, {} as any);
  await expect(plus.createProjectSecret({} as any, { projectId: 'project', name: 'KEY', value: 'fixture' })).rejects.toThrow('project_secrets capability');
  expect(writes).not.toHaveBeenCalled();
  await plus.listProjectSecrets({} as any, { projectId: 'project' });
  expect(reads).toHaveBeenCalledTimes(1);
  const pro = new ProjectSecretRouter(service as any, policy('pro'), membership as any, tenant as any, {} as any);
  expect(await pro.createProjectSecret({} as any, { projectId: 'project', name: 'KEY', value: 'fixture' })).toEqual({ id: 'secret' });
});
