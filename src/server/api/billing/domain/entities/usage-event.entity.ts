import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
export type UsageMetric = 'run' | 'compute_ms' | 'memory_mib_ms' | 'input_tokens' | 'output_tokens' | 'egress_bytes' | 'trigger' | 'storage_byte_hours';
@Entity('billing_usage_event')
@Index(['tenantId', 'occurredAt'])
export class UsageEventEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ unique: true }) idempotencyKey!: string;
  @Column() tenantId!: string;
  @Column({ nullable: true }) runId!: string | null;
  @Column({ type: 'varchar' }) metric!: UsageMetric;
  @Column({ type: 'bigint' }) quantity!: number;
  @Column({ default: 0 }) costCents!: number;
  @Column() occurredAt!: Date;
  @Column({ nullable: true }) correctionOfId!: string | null;
  @Column({ type: 'simple-json', nullable: true }) metadata!: Record<string, unknown> | null;
  @CreateDateColumn() recordedAt!: Date;
}
