import { describe, expect, mock, test } from 'bun:test';
import { ForbiddenException } from '@nestjs/common';
import { EntitlementPolicy } from '@/server/api/billing/domain/services/entitlement.policy';
import { QuotaService } from '@/server/api/billing/domain/services/quota.service';

const freePlan = {
  code: 'free',
  capabilities: [],
  limits: { webhookEndpoints: 0, monthlyTriggers: 0, concurrentRuns: 0, monthlyComputeMs: 0, monthlyBudgetCents: 0 },
};
const proPlan = {
  code: 'pro',
  capabilities: ['cloud_runs', 'webhooks'],
  limits: { webhookEndpoints: 20, monthlyTriggers: 10_000, concurrentRuns: 5, monthlyComputeMs: 1000, monthlyBudgetCents: 100 },
};

describe('cloud entitlements and quotas', () => {
  test('free tenant cannot execute paid capabilities', async () => {
    const billing = { currentPlan: mock(async () => freePlan) };
    const tenants = { isActive: mock(async () => true) };
    const policy = new EntitlementPolicy(billing as never, tenants as never);
    await expect(policy.require('tenant-a', 'webhooks')).rejects.toBeInstanceOf(ForbiddenException);
  });
  test('suspended tenant loses capabilities even with Pro', async () => {
    const billing = { currentPlan: mock(async () => proPlan) };
    const tenants = { isActive: mock(async () => false) };
    const policy = new EntitlementPolicy(billing as never, tenants as never);
    expect((await policy.effective('tenant-a')).capabilities).toEqual([]);
    expect(billing.currentPlan).not.toHaveBeenCalled();
  });
  test('hard budget blocks before reserving a run', async () => {
    const entitlements = { require: mock(async () => ({ ...proPlan })) };
    const billing = { aggregateUsage: mock(async () => ({ cost_cents: 100 })), reserveRun: mock(async () => ({ id: 'reservation' })) };
    const quotas = new QuotaService(entitlements as never, billing as never);
    await expect(quotas.reserveCloudRun('tenant-a', 'run-a')).rejects.toBeInstanceOf(ForbiddenException);
    expect(billing.reserveRun).not.toHaveBeenCalled();
  });
  test('monthly compute budget blocks before reserving a run', async () => {
    const entitlements = { require: mock(async () => ({ ...proPlan })) };
    const billing = { aggregateUsage: mock(async () => ({ compute_ms: 1000 })), reserveRun: mock(async () => ({ id: 'reservation' })) };
    const quotas = new QuotaService(entitlements as never, billing as never);
    await expect(quotas.reserveCloudRun('tenant-a', 'run-a')).rejects.toBeInstanceOf(ForbiddenException);
    expect(billing.reserveRun).not.toHaveBeenCalled();
  });
});
