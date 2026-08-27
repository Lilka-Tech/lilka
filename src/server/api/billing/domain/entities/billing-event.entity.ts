import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
@Entity('billing_event_inbox')
export class BillingEventEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Index({ unique: true }) @Column() providerEventId!: string;
  @Column() type!: string;
  @Column({ nullable: true }) tenantId!: string | null;
  @Column() providerCreatedAt!: Date;
  @Column({ type: 'simple-json' }) payload!: Record<string, unknown>;
  @Column({ type: 'varchar', default: 'pending' }) status!: 'pending' | 'processed' | 'failed' | 'dead_letter';
  @Column({ default: 0 }) attempts!: number;
  @Column({ type: 'text', nullable: true }) error!: string | null;
  @Column({ nullable: true }) processedAt!: Date | null;
  @CreateDateColumn() receivedAt!: Date;
}
