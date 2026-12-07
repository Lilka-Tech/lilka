import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
export type SubscriptionStatus = 'free' | 'trialing' | 'active' | 'past_due' | 'canceled';
@Entity('billing_subscription')
export class BillingSubscriptionEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Index() @Column() tenantId!: string;
  @Column() planId!: string;
  @Column({ unique: true, nullable: true }) providerSubscriptionId!: string | null;
  @Column({ type: 'varchar' }) status!: SubscriptionStatus;
  @Column({ default: 1 }) quantity!: number;
  @Column() effectiveAt!: Date;
  @Column({ nullable: true }) currentPeriodEnd!: Date | null;
  @Column({ nullable: true }) gracePeriodEnd!: Date | null;
  @Column({ nullable: true }) canceledAt!: Date | null;
  @CreateDateColumn() createdAt!: Date;
  @UpdateDateColumn() updatedAt!: Date;
}
