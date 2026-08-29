import { BadRequestException, Injectable } from '@nestjs/common';
import type { UsageMetric } from '../entities/usage-event.entity';
import { BillingRepository } from '../repositories/billing.repository';
@Injectable()
export class UsageLedgerService {
  constructor(private billing: BillingRepository) {}
  record(input: {
    idempotencyKey: string;
    tenantId: string;
    runId?: string;
    metric: UsageMetric;
    quantity: number;
    costCents?: number;
    occurredAt: Date;
    correctionOfId?: string;
    metadata?: Record<string, unknown>;
  }) {
    if (!Number.isSafeInteger(input.quantity) || input.quantity === 0) throw new BadRequestException('Usage quantity must be a non-zero safe integer');
    if (input.quantity < 0 && !input.correctionOfId) throw new BadRequestException('Negative usage requires correctionOfId');
    return this.billing.recordUsage(input);
  }
  aggregate(tenantId: string, from: Date, to: Date) {
    return this.billing.aggregateUsage(tenantId, from, to);
  }
}
