import { describe, expect, mock, test } from 'bun:test';
import { CloudRunBillingService } from '@/server/api/cloud/domain/services/cloud-run-billing.service';

describe('CloudRunBillingService', () => {
  test('records compute_ms for terminal attempts using stable idempotency keys', async () => {
    const ledger = { record: mock(async () => 'created') };
    const billing = new CloudRunBillingService(ledger as never);
    const occurredAt = new Date('2026-09-10T12:00:00Z');
    await billing.recordAttemptCompute({ attemptId: 'attempt-1', runId: 'run-1', tenantId: 'tenant-a', durationMs: 1_250, occurredAt });
    expect(ledger.record).toHaveBeenCalledWith({
      idempotencyKey: 'attempt:attempt-1:compute_ms',
      tenantId: 'tenant-a',
      runId: 'run-1',
      metric: 'compute_ms',
      quantity: 1_250,
      costCents: 0,
      occurredAt,
      metadata: { attemptId: 'attempt-1', source: 'runner-complete' },
    });
  });

  test('skips zero or negative compute durations', async () => {
    const ledger = { record: mock(async () => 'created') };
    const billing = new CloudRunBillingService(ledger as never);
    await billing.recordAttemptCompute({
      attemptId: 'attempt-1',
      runId: 'run-1',
      tenantId: 'tenant-a',
      durationMs: 0,
      occurredAt: new Date(),
    });
    expect(ledger.record).not.toHaveBeenCalled();
  });
});
