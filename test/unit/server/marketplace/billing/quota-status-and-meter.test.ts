import { describe, expect, mock, test } from 'bun:test';
import { QuotaStatusService } from '@/server/api/billing/domain/services/quota-status.service';
import { UsageMeterExportService } from '@/server/api/billing/domain/services/usage-meter-export.service';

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
