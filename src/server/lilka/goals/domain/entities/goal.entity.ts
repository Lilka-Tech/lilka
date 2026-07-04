import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export type GoalStatus = 'active' | 'paused' | 'completed' | 'failed' | 'blocked' | 'cancelled';
export type GoalExecutorType = 'agent' | 'agency';

export type GoalIterationRecord = {
  taskId: string;
  iteration: number;
  status: 'created' | 'completed' | 'failed' | 'cancelled';
  output?: string | null;
  decision?: 'continue' | 'complete' | 'blocked' | 'failed';
  createdAt: string;
  completedAt?: string;
};

@Entity()
export class GoalEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  title!: string;

  @Column('text')
  objective!: string;

  @Column('text', { nullable: true })
  successCriteria!: string | null;

  @Column('text', { nullable: true })
  stopConditions!: string | null;

  @Column('integer')
  maxIterations!: number;

  @Column('integer', { default: 0 })
  iterationCount!: number;

  @Column({ type: 'varchar', default: 'active' })
  status!: GoalStatus;

  @Column({ type: 'varchar' })
  executorType!: GoalExecutorType;

  @Column({ nullable: true })
  agentId!: string | null;

  @Column({ nullable: true })
  agencyId!: string | null;

  @Column({ nullable: true })
  currentTaskId!: string | null;

  @Column({ nullable: true })
  lastTaskId!: string | null;

  @Column('text', { nullable: true })
  summary!: string | null;

  @Column('text', { nullable: true })
  lastDecisionReason!: string | null;

  @Column('simple-json', { nullable: true })
  iterations!: GoalIterationRecord[] | null;

  @Column('simple-json', { nullable: true })
  context!: { currentPath?: string } | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
