import { Column, type ColumnOptions, CreateDateColumn, Entity, Index, JoinColumn, OneToMany, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { CloudRunEntity } from '@/server/apps/coding-agents/cloud/domain/entities/cloud-execution.entity';

const API_USES_POSTGRES = /^postgres(?:ql)?:\/\//.test(process.env.DATABASE_URL ?? process.env.RUNNER_DATABASE_URL ?? '');
const TIMESTAMP_COLUMN: ColumnOptions = {
  type: API_USES_POSTGRES ? 'timestamptz' : 'datetime',
};
const NULLABLE_TIMESTAMP_COLUMN: ColumnOptions = {
  ...TIMESTAMP_COLUMN,
  nullable: true,
};

export type CloudTaskStatus = 'pending' | 'running' | 'completed' | 'failed' | 'cancelled';

@Entity('cloud_task')
@Index(['tenantId', 'agencyId', 'status', 'createdAt'])
@Index(['tenantId', 'projectId', 'createdAt'])
export class CloudTaskEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  tenantId!: string;

  @Column({ type: 'uuid' })
  projectId!: string;

  @Column({ type: 'uuid' })
  agencyId!: string;

  @Column({ type: 'uuid', unique: true })
  cloudRunId!: string;

  @JoinColumn({ name: 'cloudRunId' })
  cloudRun?: CloudRunEntity;

  @Column({ type: 'varchar', default: 'pending' })
  status!: CloudTaskStatus;

  @Column({ type: 'varchar', default: 'cloud' })
  executionVenue!: 'cloud';

  @Column({ type: 'simple-json' })
  trigger!: Record<string, unknown>;

  @Column({ type: 'text', nullable: true })
  output?: string | null;

  @Column(NULLABLE_TIMESTAMP_COLUMN)
  terminalAt?: Date | null;

  @CreateDateColumn(TIMESTAMP_COLUMN)
  createdAt!: Date;

  @UpdateDateColumn(TIMESTAMP_COLUMN)
  updatedAt!: Date;

  @OneToMany(
    () => CloudTaskCommentEntity,
    (comment) => comment.task,
  )
  comments?: CloudTaskCommentEntity[];
}

@Entity('cloud_task_comment')
@Index(['taskId', 'createdAt'])
export class CloudTaskCommentEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  tenantId!: string;

  @Column({ type: 'uuid' })
  taskId!: string;

  @JoinColumn({ name: 'taskId' })
  task?: CloudTaskEntity;

  @Column({ type: 'uuid', nullable: true })
  stepId?: string | null;

  @Column({ type: 'varchar', default: 'agent' })
  authorType!: 'agent' | 'user' | 'system';

  @Column({ nullable: true })
  authorName?: string | null;

  @Column({ type: 'text' })
  body!: string;

  @CreateDateColumn(TIMESTAMP_COLUMN)
  createdAt!: Date;
}
