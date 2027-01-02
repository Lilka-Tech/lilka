import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, Unique, UpdateDateColumn } from 'typeorm';

@Entity()
@Unique(['executionId', 'idempotencyKey'])
@Index(['executionId', 'status', 'preparedAt'])
export class ExecutionModelCallEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  executionId!: string;

  @Column()
  idempotencyKey!: string;

  @Column({ nullable: true })
  attemptId?: string | null;

  @Column({ nullable: true })
  stepId?: string | null;

  @Column({ nullable: true })
  stepVisitId?: string | null;

  @Column({ default: 'initial' })
  phase!: 'initial' | 'protocol_nudge' | 'retry' | 'recovery' | 'compaction' | 'resume';

  @Column('integer', { default: 1 })
  backendAttempt!: number;

  @Column({ nullable: true })
  providerKind?: string | null;

  @Column({ nullable: true })
  modelId?: string | null;

  @Column({ nullable: true })
  credentialId?: string | null;

  @Column({ default: 'prepared' })
  status!: 'prepared' | 'sent' | 'streaming' | 'completed' | 'failed' | 'cancelled' | 'abandoned' | 'compacted';

  @Column({ type: 'datetime' })
  preparedAt!: Date;

  @Column({ type: 'datetime', nullable: true })
  sentAt?: Date | null;

  @Column({ type: 'datetime', nullable: true })
  responseStartedAt?: Date | null;

  @Column({ type: 'datetime', nullable: true })
  lastResponsePartAt?: Date | null;

  @Column({ type: 'datetime', nullable: true })
  completedAt?: Date | null;

  @Column({ type: 'datetime', nullable: true })
  failedAt?: Date | null;

  @Column({ type: 'datetime', nullable: true })
  cancelledAt?: Date | null;

  @Column({ nullable: true })
  requestSnapshotId?: string | null;

  @Column({ nullable: true })
  activeCheckpointId?: string | null;

  @Column({ type: 'simple-json', nullable: true })
  usage?: Record<string, unknown> | null;

  /** Next part index expected by the durable response journal. */
  @Column('integer', { default: 0 })
  nextPartIndex!: number;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
