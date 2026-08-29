import { Injectable } from '@nestjs/common';
import { PaymentProviderContract } from '../contracts/payment-provider.contract';
import { BillingRepository } from '../repositories/billing.repository';

const EXPORTABLE_METRICS = new Set(['run', 'compute_ms', 'input_tokens', 'output_tokens', 'egress_bytes', 'trigger']);

@Injectable()
export class UsageMeterExportService {
  constructor(
    private readonly billing: BillingRepository,
    private readonly provider: PaymentProviderContract,
  ) {}
  async exportPending(limit = 100) {
    const events = await this.billing.listUnexportedUsage(limit);
    let exported = 0;
    let skipped = 0;
    for (const event of events) {
      if (!EXPORTABLE_METRICS.has(event.metric) || event.quantity <= 0) {
        skipped += 1;
        continue;
      }
      const customer = await this.billing.findCustomer(event.tenantId);
      if (!customer?.providerCustomerId) {
        skipped += 1;
        continue;
      }
      const identifier = `lilka_usage_${event.id}`;
      const providerEventId = await this.provider.reportMeterEvent({
        identifier,
        eventName: `lilka_${event.metric}`,
        customerId: customer.providerCustomerId,
        value: Number(event.quantity),
        occurredAt: event.occurredAt,
      });
      await this.billing.markUsageExported(event.id, providerEventId);
      exported += 1;
    }
    return { scanned: events.length, exported, skipped };
  }
}
