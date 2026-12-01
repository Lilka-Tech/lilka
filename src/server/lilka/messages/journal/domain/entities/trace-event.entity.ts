import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, Unique } from 'typeorm';

@Entity()
@Unique(['traceId', 'sequence'])
@Unique(['traceId', 'sourceReference'])
@Unique(['traceId', 'idempotencyKey'])
@Unique(['modelCallId', 'modelCallSequence'])
@Index(['traceId', 'occurredAt'])
@Index(['traceId', 'type', 'sequence'])
@Index(['messageId', 'sequence'])
@Index(['toolCallId'])
@Index(['checkpointId'])
export class TraceEventEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  traceId!: string;

  @Column('integer')
  sequence!: number;

  @Column()
  type!: string;

  @Column({ nullable: true })
  spanId?: string | null;

  @Column({ nullable: true })
  parentSpanId?: string | null;

  @Column({ nullable: true })
  actorType?: string | null;

  @Column({ nullable: true })
  actorId?: string | null;

  @Column({ nullable: true })
  source?: string | null;

  @Column({ nullable: true })
  sourceReference?: string | null;

  @Column({ nullable: true })
  idempotencyKey?: string | null;

  @Column({ nullable: true })
  modelCallId?: string | null;

  @Column('integer', { nullable: true })
  modelCallSequence?: number | null;

  @Column({ nullable: true })
  messageId?: string | null;

  @Column({ nullable: true })
  attemptId?: string | null;

  @Column({ nullable: true })
  stepId?: string | null;

  @Column({ nullable: true })
  stepVisitId?: string | null;

  @Column({ nullable: true })
  toolCallId?: string | null;

  @Column({ nullable: true })
  checkpointId?: string | null;

  @Column({ nullable: true })
  parentEventId?: string | null;

  @Column({ nullable: true })
  status?: string | null;

  @Column('integer', { default: 1 })
  payloadVersion!: number;

  @Column({ type: 'simple-json', nullable: true })
  payload?: Record<string, unknown> | null;

  @Column({ type: 'datetime' })
  occurredAt!: Date;

  @Column({ type: 'datetime', nullable: true })
  sourceOccurredAt?: Date | null;

  @Column({ type: 'datetime', nullable: true })
  ingestedAt?: Date | null;

  @Column({ type: 'simple-json', nullable: true })
  redactionMetadata?: Record<string, unknown> | null;

  @CreateDateColumn()
  createdAt!: Date;
}
