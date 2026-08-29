import { Injectable } from '@nestjs/common';
import { BillingRepository } from '../repositories/billing.repository';
import { EntitlementPolicy } from './entitlement.policy';

export interface QuotaWarning {
  metric: 'compute_ms' | 'cost_cents';
  severity: 'warning' | 'critical';
  used: number;
  limit: number;
  percentage: number;
}
@Injectable()
export class QuotaStatusService {
  constructor(
    private readonly entitlements: EntitlementPolicy,
    private readonly billing: BillingRepository,
  ) {}
  async current(tenantId: string, now = new Date()) {
    const entitlement = await this.entitlements.effective(tenantId);
    const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const resetAt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
    const usage = await this.billing.aggregateUsage(tenantId, from, resetAt);
    const warnings: QuotaWarning[] = [];
    this.warning(warnings, 'compute_ms', usage.compute_ms ?? 0, entitlement.limits.monthlyComputeMs);
    this.warning(warnings, 'cost_cents', usage.cost_cents ?? 0, entitlement.limits.monthlyBudgetCents);
    return { usage, limits: entitlement.limits, warnings, resetAt };
  }
  private warning(target: QuotaWarning[], metric: QuotaWarning['metric'], used: number, limit: number) {
    if (limit <= 0) return;
    const percentage = Math.floor((used / limit) * 100);
    if (percentage >= 80) target.push({ metric, severity: percentage >= 100 ? 'critical' : 'warning', used, limit, percentage });
  }
}
