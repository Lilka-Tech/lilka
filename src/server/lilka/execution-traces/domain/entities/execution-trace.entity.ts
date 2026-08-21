import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, Unique, UpdateDateColumn } from 'typeorm';

@Entity()
@Index(['projectId', 'taskId'])
@Index(['projectId', 'conversationId', 'createdAt'])
@Unique(['projectId', 'conversationId', 'generationRunId'])
export class ExecutionTraceEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  projectId!: string;

  @Column({ nullable: true })
  conversationId?: string | null;

  @Column({ nullable: true })
  agencyId?: string | null;

  @Column({ nullable: true })
  taskId?: string | null;

  @Column({ nullable: true })
  taskStepId?: string | null;

  @Column('integer', { nullable: true })
  attempt?: number | null;

  @Column({ type: 'varchar', default: 'task' })
  kind!: 'conversation' | 'task';

  @Column({ nullable: true })
  generationRunId?: string | null;

  @Column('integer', { default: 0 })
  lastEventSequence!: number;

  @Column({ type: 'datetime', nullable: true })
  startedAt?: Date | null;

  @Column({ type: 'simple-json', nullable: true })
  metadata?: Record<string, unknown> | null;

  @Column({ nullable: true })
  workspaceLineageId?: string | null;

  @Column({ nullable: true })
  workspaceBundleId?: string | null;

  @Column('text', { default: 'running' })
  status!: 'running' | 'completed' | 'failed' | 'cancelled' | 'abandoned';

  @Column('integer', { default: 1 })
  schemaVersion!: number;

  @Column({ type: 'datetime', nullable: true })
  completedAt?: Date | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
