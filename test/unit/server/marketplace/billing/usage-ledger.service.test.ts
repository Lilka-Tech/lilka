import { describe, expect, mock, test } from 'bun:test';
import { BadRequestException } from '@nestjs/common';
import { UsageLedgerService } from '@/server/api/billing/domain/services/usage-ledger.service';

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
