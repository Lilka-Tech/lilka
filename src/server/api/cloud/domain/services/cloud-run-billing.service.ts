import { Injectable } from '@nestjs/common';
import { CloudUsageLedgerContract } from '../contracts/cloud-usage-ledger.contract';

@Injectable()
export class CloudRunBillingService {
  constructor(private readonly ledger: CloudUsageLedgerContract) {}

  async recordAttemptCompute(input: { attemptId: string; runId: string; tenantId: string; durationMs: number; occurredAt: Date }) {
    const quantity = Math.floor(input.durationMs);
    if (!Number.isSafeInteger(quantity) || quantity <= 0) return;
    await this.ledger.recordAttemptCompute(input);
  }
}
