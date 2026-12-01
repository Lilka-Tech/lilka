import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, Unique } from 'typeorm';

export type ContextCheckpointOwnerType = 'conversation' | 'execution';
export type ContextCheckpointStatus = 'completed' | 'failed';

@Entity()
@Unique(['ownerType', 'ownerId', 'version'])
@Unique(['ownerType', 'ownerId', 'idempotencyKey'])
@Index(['ownerType', 'ownerId', 'createdAt'])
@Index(['traceId', 'createdAt'])
export class ContextCheckpointEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar' })
  ownerType!: ContextCheckpointOwnerType;

  @Column()
  ownerId!: string;

  @Column('integer')
  version!: number;

  @Column({ nullable: true })
  previousCheckpointId?: string | null;

  @Column()
  idempotencyKey!: string;

  @Column()
  reason!: string;

  @Column({ type: 'varchar' })
  status!: ContextCheckpointStatus;

  @Column({ type: 'simple-json', default: '[]' })
  sourceReferences!: string[];

  @Column({ nullable: true })
  sourceStartReference?: string | null;

  @Column({ nullable: true })
  sourceEndReference?: string | null;

  @Column({ type: 'text', nullable: true })
  summary?: string | null;

  @Column({ type: 'simple-json', default: '[]' })
  retainedSourceReferences!: string[];

  @Column('integer', { default: 0 })
  tokensBefore!: number;

  @Column('integer', { default: 0 })
  summaryTokens!: number;

  @Column('integer', { default: 0 })
  retainedTokens!: number;

  @Column('integer', { default: 0 })
  tokensAfter!: number;

  @Column({ type: 'simple-json', nullable: true })
  modelMetadata?: Record<string, unknown> | null;

  @Column({ default: 'context-checkpoint/v1' })
  policyVersion!: string;

  @Column({ nullable: true })
  traceId?: string | null;

  @Column({ nullable: true })
  contextSnapshotId?: string | null;

  @Column({ nullable: true })
  traceEventId?: string | null;

  @Column({ nullable: true })
  modelCallId?: string | null;

  @Column({ nullable: true })
  resumeModelCallId?: string | null;

  @Column('integer', { nullable: true })
  sourceExecutionSequenceStart?: number | null;

  @Column('integer', { nullable: true })
  sourceExecutionSequenceEnd?: number | null;

  @Column({ type: 'datetime', nullable: true })
  startedAt?: Date | null;

  @Column({ type: 'datetime', nullable: true })
  completedAt?: Date | null;

  @Column({ type: 'datetime', nullable: true })
  failedAt?: Date | null;

  @Column({ type: 'simple-json', nullable: true })
  failure?: Record<string, unknown> | null;

  @CreateDateColumn()
  createdAt!: Date;
}
