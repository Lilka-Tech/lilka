import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, Unique } from 'typeorm';

@Entity()
@Unique(['traceId', 'sequence'])
@Unique(['traceId', 'sourceReference'])
@Index(['traceId', 'occurredAt'])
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

  @Column('integer', { default: 1 })
  payloadVersion!: number;

  @Column({ type: 'simple-json', nullable: true })
  payload?: Record<string, unknown> | null;

  @Column({ type: 'datetime' })
  occurredAt!: Date;

  @CreateDateColumn()
  createdAt!: Date;
}
