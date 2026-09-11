import { Injectable } from '@nestjs/common';
import type { UsageLedgerService } from '@/server/api/billing/domain/services/usage-ledger.service';
import { CloudUsageLedgerContract } from '../domain/contracts/cloud-usage-ledger.contract';

@Injectable()
export class CloudUsageLedgerAdapter extends CloudUsageLedgerContract {
  constructor(private readonly ledger: UsageLedgerService) {
    super();
  }

  async recordAttemptCompute(input: { attemptId: string; runId: string; tenantId: string; durationMs: number; occurredAt: Date }) {
    const quantity = Math.floor(input.durationMs);
    await this.ledger.record({
      idempotencyKey: `attempt:${input.attemptId}:compute_ms`,
      tenantId: input.tenantId,
      runId: input.runId,
      metric: 'compute_ms',
      quantity,
      costCents: 0,
      occurredAt: input.occurredAt,
      metadata: { attemptId: input.attemptId, source: 'runner-complete' },
    });
  }
}
