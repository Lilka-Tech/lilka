import { ForbiddenException, Injectable } from '@nestjs/common';
import { TenantStatusContract } from '../contracts/tenant-status.contract';
import { BillingRepository } from '../repositories/billing.repository';

export type PaidCapability = 'cloud_runs' | 'webhooks' | 'project_secrets' | 'cloud_sharing';
@Injectable()
export class EntitlementPolicy {
  constructor(
    private billing: BillingRepository,
    private tenants: TenantStatusContract,
  ) {}
  async effective(tenantId: string) {
    if (!(await this.tenants.isActive(tenantId)))
      return {
        capabilities: [] as string[],
        limits: { webhookEndpoints: 0, monthlyTriggers: 0, concurrentRuns: 0, monthlyComputeMs: 0, monthlyBudgetCents: 0 },
      };
    const plan = await this.billing.currentPlan(tenantId);
    return { plan: plan.code, capabilities: plan.capabilities, limits: plan.limits };
  }
  async require(tenantId: string, capability: PaidCapability) {
    const entitlement = await this.effective(tenantId);
    if (!entitlement.capabilities.includes(capability)) throw new ForbiddenException(`The ${capability} capability requires an active paid plan`);
    return entitlement;
  }
}
