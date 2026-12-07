import { describe, expect, it, mock } from 'bun:test';
import { UsageLedgerService } from '@/server/api/billing/domain/services/usage-ledger.service';
import { ProjectStorageMeteringService } from '@/server/apps/coding-agents/cloud/domain/services/project-storage-metering.service';

// Spec anchors: CLOUD-03 (medir o volume usado sem bloquear a escrita por volume) and CLOUD-18
// (contabilizar uso sem rejeitar a escrita). Mirrors CloudRunBillingService: Math.floor, skip <= 0.

function buildService() {
  const recorded: Array<{ metric: string; quantity: number }> = [];
  const ledger = {
    record: mock(async (input: { metric: string; quantity: number }) => {
      recorded.push({ metric: input.metric, quantity: input.quantity });
      return 'created' as const;
    }),
  } as unknown as UsageLedgerService;
  return { service: new ProjectStorageMeteringService(ledger), recorded };
}

describe('ProjectStorageMeteringService', () => {
  it('does not record when the sampled byte-hours is zero (never blocks, just skips)', async () => {
    const { service, recorded } = buildService();

    await service.recordStorageDelta('t1', 'p1', 0, new Date());

    expect(recorded).toHaveLength(0);
  });

  it('does not record when the sampled byte-hours is negative', async () => {
    const { service, recorded } = buildService();

    await service.recordStorageDelta('t1', 'p1', -5, new Date());

    expect(recorded).toHaveLength(0);
  });

  it('records a floored positive quantity with the storage_byte_hours metric (CLOUD-03)', async () => {
    const { service, recorded } = buildService();

    await service.recordStorageDelta('t1', 'p1', 10.9, new Date());

    expect(recorded).toEqual([{ metric: 'storage_byte_hours', quantity: 10 }]);
  });
});
