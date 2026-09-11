import { Injectable } from '@nestjs/common';
import { UsageLedgerService } from '@/server/api/billing/domain/services/usage-ledger.service';

@Injectable()
export class CloudRunBillingService {
  constructor(private readonly ledger: UsageLedgerService) {}

  async recordAttemptCompute(input: { attemptId: string; runId: string; tenantId: string; durationMs: number; occurredAt: Date }) {
    const quantity = Math.floor(input.durationMs);
    if (!Number.isSafeInteger(quantity) || quantity <= 0) return;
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
