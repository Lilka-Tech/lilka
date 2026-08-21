import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { TaskRevisionExecutionStatus, TaskRevisionSetStatus } from '../enums/workspace-lineage.enum';

@Entity()
@Index(['taskId', 'attempt'], { unique: true })
@Index(['taskId', 'executionAttemptId'], { unique: true, where: 'executionAttemptId IS NOT NULL' })
@Index(['workspaceBundleId', 'createdAt'])
export class TaskRevisionSetEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column('text')
  taskId!: string;

  @Column('integer', { default: 1 })
  attempt!: number;

  @Column('text', { nullable: true })
  executionAttemptId?: string | null;

  @Column('text')
  workspaceBundleId!: string;

  @Column('text', { default: TaskRevisionSetStatus.OPEN })
  status!: TaskRevisionSetStatus;

  @Column('text', { nullable: true })
  executionStatus?: TaskRevisionExecutionStatus | null;

  @Column('integer', { default: 0 })
  expectedMemberCount!: number;

  @Column('integer', { default: 0 })
  capturedMemberCount!: number;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
