import { Column, CreateDateColumn, Entity, Index, JoinColumn, OneToMany, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { CloudRunEntity } from '@/server/api/cloud/domain/entities/cloud-execution.entity';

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

  @Column({ default: 'pending' })
  status!: CloudTaskStatus;

  @Column({ default: 'cloud' })
  executionVenue!: 'cloud';

  @Column({ type: 'simple-json' })
  trigger!: Record<string, unknown>;

  @Column({ type: 'text', nullable: true })
  output?: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  terminalAt?: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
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

  @Column({ default: 'agent' })
  authorType!: 'agent' | 'user' | 'system';

  @Column({ nullable: true })
  authorName?: string | null;

  @Column({ type: 'text' })
  body!: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}
