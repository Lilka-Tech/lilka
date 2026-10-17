import { ConflictException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, LessThanOrEqual, MoreThan, QueryFailedError, Repository } from 'typeorm';
import { planCapabilities } from '@/shared/billing/plan-capabilities';
import { BillingCustomerEntity } from '../../domain/entities/billing-customer.entity';
import { BillingEventEntity } from '../../domain/entities/billing-event.entity';
import { BillingPlanEntity } from '../../domain/entities/billing-plan.entity';
import { BillingSubscriptionEntity, type SubscriptionStatus } from '../../domain/entities/billing-subscription.entity';
import { QuotaReservationEntity } from '../../domain/entities/quota-reservation.entity';
import { UsageEventEntity, type UsageMetric } from '../../domain/entities/usage-event.entity';
import { UsageMeterExportEntity } from '../../domain/entities/usage-meter-export.entity';
import { BillingRepository } from '../../domain/repositories/billing.repository';

const FREE_PLAN = {
  code: 'free',
  version: 1,
  name: 'Free',
  capabilities: [],
  limits: { webhookEndpoints: 0, monthlyTriggers: 0, concurrentRuns: 0, monthlyComputeMs: 0, monthlyBudgetCents: 0 },
  active: true,
};
// Plus grants cloud execution. Pro adds managed secrets, sharing and webhook triggers.
const PLUS_PLAN = {
  code: 'plus',
  version: 1,
  name: 'Plus',
  capabilities: planCapabilities('plus'),
  limits: { webhookEndpoints: 10, monthlyTriggers: 5_000, concurrentRuns: 3, monthlyComputeMs: 18_000_000, monthlyBudgetCents: 5_000 },
  active: true,
};
// Pro tier is a superset of Plus: cloud execution PLUS managed project secrets and in-tenant sharing.
const PRO_PLAN = {
  code: 'pro',
  version: 1,
  name: 'Pro',
  capabilities: planCapabilities('pro'),
  limits: { webhookEndpoints: 20, monthlyTriggers: 10_000, concurrentRuns: 5, monthlyComputeMs: 36_000_000, monthlyBudgetCents: 10_000 },
  active: true,
};

@Injectable()
export class TypeOrmBillingRepository extends BillingRepository {
  constructor(
    @InjectRepository(BillingCustomerEntity) private customers: Repository<BillingCustomerEntity>,
    @InjectRepository(BillingPlanEntity) private plans: Repository<BillingPlanEntity>,
    private dataSource: DataSource,
  ) {
    super();
  }
  findCustomer(tenantId: string) {
    return this.customers.findOne({ where: { tenantId } });
  }
  async saveCustomer(input: Partial<BillingCustomerEntity>) {
    try {
      return await this.customers.save(this.customers.create(input));
    } catch (error) {
      if (error instanceof QueryFailedError && input.tenantId) {
        const winner = await this.findCustomer(input.tenantId);
        if (winner) return winner;
      }
      throw error;
    }
  }
  async currentPlan(tenantId: string, now = new Date()) {
    await this.ensurePlans();
    const subscription = await this.dataSource.getRepository(BillingSubscriptionEntity).findOne({ where: { tenantId }, order: { effectiveAt: 'DESC' } });
    const entitled =
      subscription &&
      (subscription.status === 'active' ||
        subscription.status === 'trialing' ||
        (subscription.status === 'past_due' && Boolean(subscription.gracePeriodEnd && subscription.gracePeriodEnd > now)));
    const plan = entitled
      ? ((await this.plans.findOne({ where: { id: subscription.planId, active: true } })) ?? (await this.plans.findOneByOrFail({ code: 'free', active: true })))
      : await this.plans.findOneByOrFail({ code: 'free', active: true });
    // Project legacy persisted plan rows onto the current product contract, preserving
    // their IDs, limits and subscription references. No pricing migration is implied.
    return Object.assign(plan, { capabilities: planCapabilities(plan.code) });
  }
  async upsertProviderSubscription(input: {
    tenantId: string;
    providerSubscriptionId: string;
    planCode: string;
    status: SubscriptionStatus;
    providerCreatedAt: Date;
    periodEnd?: Date | null;
  }) {
    await this.ensurePlans();
    const plan = await this.plans.findOneByOrFail({ code: input.planCode, active: true });
    const repo = this.dataSource.getRepository(BillingSubscriptionEntity);
    const current = await repo.findOne({ where: { providerSubscriptionId: input.providerSubscriptionId } });
    if (current && current.effectiveAt > input.providerCreatedAt) return;
    await repo.save(
      repo.create({
        ...current,
        tenantId: input.tenantId,
        providerSubscriptionId: input.providerSubscriptionId,
        planId: plan.id,
        status: input.status,
        effectiveAt: input.providerCreatedAt,
        currentPeriodEnd: input.periodEnd ?? null,
        gracePeriodEnd: input.status === 'past_due' ? new Date(input.providerCreatedAt.getTime() + 3 * 86_400_000) : null,
        canceledAt: input.status === 'canceled' ? input.providerCreatedAt : null,
      }),
    );
  }
  async recordProviderEvent(input: { id: string; type: string; tenantId: string | null; createdAt: Date; payload: Record<string, unknown> }) {
    const repo = this.dataSource.getRepository(BillingEventEntity);
    if (await repo.findOne({ where: { providerEventId: input.id } })) return 'duplicate' as const;
    try {
      await repo.save(
        repo.create({
          providerEventId: input.id,
          type: input.type,
          tenantId: input.tenantId,
          providerCreatedAt: input.createdAt,
          payload: input.payload,
          status: 'pending',
          attempts: 0,
        }),
      );
      return 'created' as const;
    } catch (error) {
      if (error instanceof QueryFailedError && (await repo.findOne({ where: { providerEventId: input.id } }))) return 'duplicate' as const;
      throw error;
    }
  }
  async markProviderEvent(id: string, status: 'processed' | 'failed' | 'dead_letter', error?: string) {
    const repo = this.dataSource.getRepository(BillingEventEntity);
    const event = await repo.findOneByOrFail({ providerEventId: id });
    await repo.update(event.id, { status, error: error ?? null, attempts: event.attempts + 1, processedAt: status === 'processed' ? new Date() : null });
  }
  findProviderEvent(id: string) {
    return this.dataSource.getRepository(BillingEventEntity).findOne({ where: { providerEventId: id } });
  }
  listRetryableProviderEvents(limit: number) {
    return this.dataSource
      .getRepository(BillingEventEntity)
      .find({ where: [{ status: 'failed' }, { status: 'pending' }], order: { providerCreatedAt: 'ASC' }, take: limit });
  }
  async recordUsage(input: {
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
    const repo = this.dataSource.getRepository(UsageEventEntity);
    if (await repo.findOne({ where: { idempotencyKey: input.idempotencyKey } })) return 'duplicate' as const;
    try {
      await repo.save(
        repo.create({
          ...input,
          runId: input.runId ?? null,
          costCents: input.costCents ?? 0,
          correctionOfId: input.correctionOfId ?? null,
          metadata: input.metadata ?? null,
        }),
      );
      return 'created' as const;
    } catch (error) {
      if (error instanceof QueryFailedError && (await repo.findOne({ where: { idempotencyKey: input.idempotencyKey } }))) return 'duplicate' as const;
      throw error;
    }
  }
  async aggregateUsage(tenantId: string, from: Date, to: Date) {
    const events = await this.dataSource
      .getRepository(UsageEventEntity)
      .createQueryBuilder('usage')
      .where('usage.tenantId = :tenantId', { tenantId })
      .andWhere('usage.occurredAt >= :from AND usage.occurredAt < :to', { from, to })
      .getMany();
    return events.reduce<Record<string, number>>((totals, event) => {
      totals[event.metric] = (totals[event.metric] ?? 0) + Number(event.quantity);
      totals.cost_cents = (totals.cost_cents ?? 0) + event.costCents;
      return totals;
    }, {});
  }
  async reserveRun(tenantId: string, idempotencyKey: string, limit: number, ttlMs: number) {
    return this.dataSource.transaction(async (manager) => {
      if (this.dataSource.options.type === 'postgres') await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`quota:${tenantId}:cloud_run`]);
      const repo = manager.getRepository(QuotaReservationEntity);
      await repo.update({ tenantId, status: 'active', expiresAt: LessThanOrEqual(new Date()) }, { status: 'expired' });
      const existing = await repo.findOne({ where: { idempotencyKey, tenantId } });
      if (existing) return { id: existing.id, expiresAt: existing.expiresAt };
      const active = await repo.count({ where: { tenantId, status: 'active', expiresAt: MoreThan(new Date()) } });
      if (active >= limit) throw new ConflictException('Concurrent cloud run quota exceeded');
      const reservation = await repo.save(
        repo.create({ tenantId, idempotencyKey, resource: 'cloud_run', status: 'active', expiresAt: new Date(Date.now() + ttlMs) }),
      );
      return { id: reservation.id, expiresAt: reservation.expiresAt };
    });
  }
  async reserveTrigger(tenantId: string, idempotencyKey: string, limit: number, occurredAt: Date) {
    return this.dataSource.transaction(async (manager) => {
      if (this.dataSource.options.type === 'postgres') await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`quota:${tenantId}:trigger`]);
      const repo = manager.getRepository(UsageEventEntity);
      if (await repo.existsBy({ tenantId, idempotencyKey })) return 'duplicate' as const;
      const from = new Date(Date.UTC(occurredAt.getUTCFullYear(), occurredAt.getUTCMonth(), 1));
      const to = new Date(Date.UTC(occurredAt.getUTCFullYear(), occurredAt.getUTCMonth() + 1, 1));
      const total = await repo
        .createQueryBuilder('usage')
        .select('COALESCE(SUM(usage.quantity), 0)', 'total')
        .where('usage.tenantId=:tenantId AND usage.metric=:metric', { tenantId, metric: 'trigger' })
        .andWhere('usage.occurredAt >= :from AND usage.occurredAt < :to', { from, to })
        .getRawOne<{ total: string }>();
      if (Number(total?.total ?? 0) >= limit) throw new ConflictException('Monthly webhook trigger quota exceeded');
      await repo.save(
        repo.create({ tenantId, idempotencyKey, metric: 'trigger', quantity: 1, costCents: 0, occurredAt, runId: null, correctionOfId: null, metadata: null }),
      );
      return 'created' as const;
    });
  }
  async releaseRun(idempotencyKey: string) {
    await this.dataSource.getRepository(QuotaReservationEntity).update({ idempotencyKey, status: 'active' }, { status: 'released', releasedAt: new Date() });
  }
  listUnexportedUsage(limit: number) {
    return this.dataSource
      .getRepository(UsageEventEntity)
      .createQueryBuilder('usage')
      .leftJoin(UsageMeterExportEntity, 'export', 'export.usageEventId = usage.id')
      .where('export.id IS NULL')
      .orderBy('usage.recordedAt', 'ASC')
      .addOrderBy('usage.id', 'ASC')
      .take(limit)
      .getMany();
  }
  async markUsageExported(usageEventId: string, providerEventId: string) {
    const repo = this.dataSource.getRepository(UsageMeterExportEntity);
    if (await repo.existsBy({ usageEventId })) return;
    try {
      await repo.save(repo.create({ usageEventId, providerEventId, status: 'exported', error: null }));
    } catch (error) {
      if (!(error instanceof QueryFailedError) || !(await repo.existsBy({ usageEventId }))) throw error;
    }
  }
  private async ensurePlans() {
    for (const plan of [FREE_PLAN, PLUS_PLAN, PRO_PLAN]) {
      await this.plans.createQueryBuilder().insert().into(BillingPlanEntity).values(plan).orIgnore().execute();
    }
  }
}
