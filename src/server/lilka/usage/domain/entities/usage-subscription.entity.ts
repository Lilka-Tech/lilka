import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export type UsageSubscriptionPlanTier = 'subscription' | 'enterprise' | 'metered' | 'free';
export type UsageSubscriptionBillingPeriod = 'monthly' | 'annual';
export type UsageSubscriptionQuotaLimitType = 'none' | 'usd_equiv' | 'tokens' | 'credits' | 'requests';
export type UsageSubscriptionQuotaWindow = 'daily' | 'weekly' | 'monthly' | 'rolling_5h';

@Entity()
export class UsageSubscriptionEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar' })
  name!: string;

  @Column({ type: 'varchar' })
  providerKey!: string;

  @Column({ type: 'varchar', default: 'subscription' })
  planTier!: UsageSubscriptionPlanTier;

  @Column({ type: 'varchar', nullable: true })
  presetId?: string | null;

  @Column({ type: 'varchar', default: 'monthly' })
  billingPeriod!: UsageSubscriptionBillingPeriod;

  @Column({ type: 'real', default: 0 })
  monthlyPriceUsd!: number;

  @Column({ type: 'boolean', default: false })
  companyFunded!: boolean;

  @Column({ type: 'real', nullable: true })
  seatMonthlyCostUsd?: number | null;

  @Column({ type: 'varchar', default: 'none' })
  quotaLimitType!: UsageSubscriptionQuotaLimitType;

  @Column({ type: 'real', nullable: true })
  quotaLimitValue?: number | null;

  @Column({ type: 'varchar', default: 'monthly' })
  quotaWindow!: UsageSubscriptionQuotaWindow;

  @Column({ type: 'int', nullable: true })
  renewalDayOfMonth?: number | null;

  @Column({ type: 'int', default: 80 })
  alertThresholdPct!: number;

  @Column({ type: 'varchar', nullable: true })
  linkedProviderId?: string | null;

  @Column({ type: 'varchar', nullable: true })
  linkedAcpProviderId?: string | null;

  @Column({ type: 'varchar', nullable: true })
  linkedOAuthConnectionId?: string | null;

  @Column({ type: 'simple-json', nullable: true })
  externalSources?: string[] | null;

  @Column({ type: 'boolean', default: true })
  liveQuotaEnabled!: boolean;

  @Column({ type: 'boolean', default: true })
  active!: boolean;

  @Column({ type: 'text', nullable: true })
  notes?: string | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
