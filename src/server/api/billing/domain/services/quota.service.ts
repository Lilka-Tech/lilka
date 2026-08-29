import { ForbiddenException, Injectable } from '@nestjs/common';
import { BillingRepository } from '../repositories/billing.repository';
import { EntitlementPolicy } from './entitlement.policy';
@Injectable()
export class QuotaService {
  constructor(
    private entitlements: EntitlementPolicy,
    private billing: BillingRepository,
  ) {}
  async reserveWebhookTrigger(tenantId: string, deliveryId: string, occurredAt = new Date()) {
    const entitlement = await this.entitlements.require(tenantId, 'webhooks');
    return this.billing.reserveTrigger(tenantId, `webhook:${deliveryId}:trigger`, entitlement.limits.monthlyTriggers, occurredAt);
  }
  async reserveCloudRun(tenantId: string, idempotencyKey: string, ttlMs = 15 * 60_000) {
    const entitlement = await this.entitlements.require(tenantId, 'cloud_runs');
    const now = new Date();
    const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const usage = await this.billing.aggregateUsage(tenantId, from, new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)));
    if ((usage.compute_ms ?? 0) >= entitlement.limits.monthlyComputeMs || (usage.cost_cents ?? 0) >= entitlement.limits.monthlyBudgetCents)
      throw new ForbiddenException('Monthly cloud budget exceeded');
    return this.billing.reserveRun(tenantId, idempotencyKey, entitlement.limits.concurrentRuns, ttlMs);
  }
  releaseCloudRun(idempotencyKey: string) {
    return this.billing.releaseRun(idempotencyKey);
  }
}
