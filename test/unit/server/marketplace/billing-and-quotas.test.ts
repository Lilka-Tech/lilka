import { describe, expect, mock, test } from 'bun:test';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { EntitlementPolicy } from '@/server/api/billing/domain/services/entitlement.policy';
import { QuotaService } from '@/server/api/billing/domain/services/quota.service';
import { QuotaStatusService } from '@/server/api/billing/domain/services/quota-status.service';
import { StripeEventService } from '@/server/api/billing/domain/services/stripe-event.service';
import { UsageLedgerService } from '@/server/api/billing/domain/services/usage-ledger.service';
import { UsageMeterExportService } from '@/server/api/billing/domain/services/usage-meter-export.service';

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

describe('quota status and usage meter export', () => {
  test('emits warning at 80% and critical at the hard cap without blocking', async () => {
    const entitlements = {
      effective: mock(async () => ({
        limits: { webhookEndpoints: 20, monthlyTriggers: 100, concurrentRuns: 5, monthlyComputeMs: 1000, monthlyBudgetCents: 100 },
      })),
    };
    const billing = { aggregateUsage: mock(async () => ({ compute_ms: 800, cost_cents: 100 })) };
    const status = await new QuotaStatusService(entitlements as never, billing as never).current('tenant-a', new Date('2026-08-27T00:00:00Z'));
    expect(status.warnings).toEqual([
      { metric: 'compute_ms', severity: 'warning', used: 800, limit: 1000, percentage: 80 },
      { metric: 'cost_cents', severity: 'critical', used: 100, limit: 100, percentage: 100 },
    ]);
    expect(status.resetAt.toISOString()).toBe('2026-09-01T00:00:00.000Z');
  });

  test('exports positive billable events once with stable identifiers', async () => {
    const event = { id: 'usage-1', tenantId: 'tenant-a', metric: 'compute_ms', quantity: 42, occurredAt: new Date('2026-08-27T00:00:00Z') };
    const billing = {
      listUnexportedUsage: mock(async () => [event]),
      findCustomer: mock(async () => ({ providerCustomerId: 'cus_1' })),
      markUsageExported: mock(async () => {}),
    };
    const provider = { reportMeterEvent: mock(async () => 'lilka_usage_usage-1') };
    const result = await new UsageMeterExportService(billing as never, provider as never).exportPending();
    expect(result).toEqual({ scanned: 1, exported: 1, skipped: 0 });
    expect(provider.reportMeterEvent).toHaveBeenCalledWith({
      identifier: 'lilka_usage_usage-1',
      eventName: 'lilka_compute_ms',
      customerId: 'cus_1',
      value: 42,
      occurredAt: event.occurredAt,
    });
    expect(billing.markUsageExported).toHaveBeenCalledWith('usage-1', 'lilka_usage_usage-1');
  });

  test('does not export corrections or usage without a billing customer', async () => {
    const events = [
      { id: 'negative', tenantId: 'tenant-a', metric: 'compute_ms', quantity: -1, occurredAt: new Date() },
      { id: 'no-customer', tenantId: 'tenant-b', metric: 'run', quantity: 1, occurredAt: new Date() },
    ];
    const billing = { listUnexportedUsage: mock(async () => events), findCustomer: mock(async () => null), markUsageExported: mock(async () => {}) };
    const provider = { reportMeterEvent: mock(async () => '') };
    expect(await new UsageMeterExportService(billing as never, provider as never).exportPending()).toEqual({ scanned: 2, exported: 0, skipped: 2 });
    expect(provider.reportMeterEvent).not.toHaveBeenCalled();
  });
});

describe('UsageLedgerService', () => {
  test('delegates immutable usage with idempotency key', async () => {
    const repository = { recordUsage: mock(async () => 'created') };
    const ledger = new UsageLedgerService(repository as never);
    const input = { idempotencyKey: 'run:1:compute', tenantId: 'tenant-a', metric: 'compute_ms' as const, quantity: 500, occurredAt: new Date() };
    expect(await ledger.record(input)).toBe('created');
    expect(repository.recordUsage).toHaveBeenCalledWith(input);
  });

  test('requires correction reference for negative usage', async () => {
    const ledger = new UsageLedgerService({ recordUsage: mock() } as never);
    expect(() => ledger.record({ idempotencyKey: 'adjustment', tenantId: 'tenant-a', metric: 'compute_ms', quantity: -1, occurredAt: new Date() })).toThrow(
      BadRequestException,
    );
  });
});

function stripeEvent(id = 'evt_1', tenantId: string | null = 'tenant-a') {
  return {
    id,
    type: 'customer.subscription.updated',
    created: 1_700_000_000,
    data: { object: { id: 'sub_1', status: 'active', current_period_end: 1_700_100_000, metadata: tenantId ? { tenant_id: tenantId } : {} } },
  };
}

function stored(payload: Record<string, unknown>, status: 'pending' | 'failed' | 'processed' = 'pending', attempts = 0) {
  return { providerEventId: String(payload.id), payload, status, attempts, tenantId: 'tenant-a' };
}

describe('StripeEventService', () => {
  test('persists before applying and treats a processed duplicate as no-op', async () => {
    const payload = stripeEvent();
    const payments = { verifyWebhook: mock(async () => payload) };
    const billing = {
      recordProviderEvent: mock(async () => 'created'),
      findProviderEvent: mock(async () => stored(payload)),
      upsertProviderSubscription: mock(async () => {}),
      markProviderEvent: mock(async () => {}),
    };
    const service = new StripeEventService(payments as never, billing as never);
    expect(await service.receive('{}', 'signature')).toEqual({ duplicate: false });
    expect(billing.upsertProviderSubscription).toHaveBeenCalledTimes(1);
    billing.recordProviderEvent.mockImplementation(async () => 'duplicate');
    billing.findProviderEvent.mockImplementation(async () => stored(payload, 'processed'));
    expect(await service.receive('{}', 'signature')).toEqual({ duplicate: true });
    expect(billing.upsertProviderSubscription).toHaveBeenCalledTimes(1);
  });

  test('retries failed duplicate events instead of dropping them', async () => {
    const payload = stripeEvent();
    const billing = {
      recordProviderEvent: mock(async () => 'duplicate'),
      findProviderEvent: mock(async () => stored(payload, 'failed', 1)),
      upsertProviderSubscription: mock(async () => {}),
      markProviderEvent: mock(async () => {}),
    };
    const service = new StripeEventService({ verifyWebhook: mock(async () => payload) } as never, billing as never);
    expect(await service.receive('{}', 'signature')).toEqual({ duplicate: true });
    expect(billing.upsertProviderSubscription).toHaveBeenCalledTimes(1);
  });

  test('acknowledges signed subscription fixtures that are not bound to a Lilka tenant', async () => {
    const payload = stripeEvent('evt_fixture', null);
    const billing = {
      recordProviderEvent: mock(async () => 'created'),
      findProviderEvent: mock(async () => stored(payload)),
      upsertProviderSubscription: mock(async () => {}),
      markProviderEvent: mock(async () => {}),
    };
    const service = new StripeEventService({ verifyWebhook: mock(async () => payload) } as never, billing as never);

    expect(await service.receive('{}', 'signature')).toEqual({ duplicate: false });
    expect(billing.upsertProviderSubscription).not.toHaveBeenCalled();
    expect(billing.markProviderEvent).toHaveBeenCalledWith('evt_fixture', 'processed');
  });

  test('moves exhausted reconciliation events to dead letter', async () => {
    const payload = stripeEvent();
    const billing = { listRetryableProviderEvents: mock(async () => [stored(payload, 'failed', 5)]), markProviderEvent: mock(async () => {}) };
    const service = new StripeEventService({} as never, billing as never);
    expect(await service.reconcile()).toEqual({ scanned: 1, processed: 0, deadLettered: 1 });
    expect(billing.markProviderEvent).toHaveBeenCalledWith('evt_1', 'dead_letter', expect.any(String));
  });

  test('administrative replay cannot cross tenant boundary', async () => {
    const billing = { findProviderEvent: mock(async () => stored(stripeEvent())) };
    const service = new StripeEventService({} as never, billing as never);
    await expect(service.replay('tenant-b', 'evt_1')).rejects.toBeInstanceOf(ForbiddenException);
  });
});
