import type { BillingCustomerEntity } from '../entities/billing-customer.entity';
import type { BillingEventEntity } from '../entities/billing-event.entity';
import type { BillingPlanEntity } from '../entities/billing-plan.entity';
import type { BillingSubscriptionEntity, SubscriptionStatus } from '../entities/billing-subscription.entity';
import type { UsageEventEntity, UsageMetric } from '../entities/usage-event.entity';
export abstract class BillingRepository {
  abstract findCustomer(tenantId: string): Promise<BillingCustomerEntity | null>;
  abstract saveCustomer(input: Partial<BillingCustomerEntity>): Promise<BillingCustomerEntity>;
  abstract currentPlan(tenantId: string, now?: Date): Promise<BillingPlanEntity>;
  abstract upsertProviderSubscription(input: {
    tenantId: string;
    providerSubscriptionId: string;
    planCode: string;
    status: SubscriptionStatus;
    providerCreatedAt: Date;
    periodEnd?: Date | null;
    quantity?: number;
  }): Promise<void>;
  abstract recordProviderEvent(input: {
    id: string;
    type: string;
    tenantId: string | null;
    createdAt: Date;
    payload: Record<string, unknown>;
  }): Promise<'created' | 'duplicate'>;
  abstract markProviderEvent(id: string, status: 'processed' | 'failed' | 'dead_letter', error?: string): Promise<void>;
  abstract findProviderEvent(id: string): Promise<BillingEventEntity | null>;
  abstract listRetryableProviderEvents(limit: number): Promise<BillingEventEntity[]>;
  abstract recordUsage(input: {
    idempotencyKey: string;
    tenantId: string;
    runId?: string;
    metric: UsageMetric;
    quantity: number;
    costCents?: number;
    occurredAt: Date;
    correctionOfId?: string;
    metadata?: Record<string, unknown>;
  }): Promise<'created' | 'duplicate'>;
  abstract aggregateUsage(tenantId: string, from: Date, to: Date): Promise<Record<string, number>>;
  abstract reserveRun(tenantId: string, idempotencyKey: string, limit: number, ttlMs: number): Promise<{ id: string; expiresAt: Date }>;
  abstract reserveTrigger(tenantId: string, idempotencyKey: string, limit: number, occurredAt: Date): Promise<'created' | 'duplicate'>;
  abstract releaseRun(idempotencyKey: string): Promise<void>;
  abstract listUnexportedUsage(limit: number): Promise<UsageEventEntity[]>;
  abstract markUsageExported(usageEventId: string, providerEventId: string): Promise<void>;
}
