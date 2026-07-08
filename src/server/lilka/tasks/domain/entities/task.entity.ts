import { Column, CreateDateColumn, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { CommandEntity } from '@/server/lilka/commands/domain/entities/command.entity';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { TaskStatus as TaskStatusEnum } from '@/server/shared/enums/workflows/task-status.enum';
import { TaskType as TaskTypeEnum } from '@/server/shared/enums/workflows/task-type.enum';
import type { AgentVersionSnapshot, StepExecutionRecord, TaskStatus, TaskType, WorktreeCompletionAction } from '../types/task.types';

@Entity()
export class TaskEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column('text', { default: TaskTypeEnum.RAW })
  type!: TaskType;

  @Column('text', { default: TaskStatusEnum.PENDING })
  status!: TaskStatus;

  @Column('text', { nullable: true })
  input!: string;

  @Column('text', { nullable: true })
  output?: string | null;

  @Column({ type: 'simple-json', nullable: true })
  attachments?: { path: string; mimeType?: string }[] | null;

  @Column({ nullable: true })
  agencyId?: string | null;

  @ManyToOne(() => AgencyEntity, { nullable: true, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'agencyId' })
  agency?: AgencyEntity | null;

  @Column({ nullable: true })
  stepId?: string | null;

  @ManyToOne(() => StepEntity, { nullable: true, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'stepId' })
  step?: StepEntity | null;

  @Column({ nullable: true })
  commandId?: string | null;

  @ManyToOne(() => CommandEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'commandId' })
  command?: CommandEntity | null;

  @Column({ nullable: true })
  targetStepId?: string;

  @Column({ nullable: true })
  startStepId?: string;

  @Column({ nullable: true })
  dependsOnTaskId?: string;

  @Column('simple-array', { nullable: true })
  completedStepIds?: string[];

  @Column('simple-json', { nullable: true })
  stepExecutions?: StepExecutionRecord[] | null;

  @Column({ nullable: true })
  agencyVersionId?: string | null;

  @Column({ nullable: true })
  agencyVersionLabel?: string | null;

  @Column('simple-json', { nullable: true })
  agentVersions?: AgentVersionSnapshot[] | null;

  @Column('simple-json', { nullable: true })
  context?: { currentPath?: string } | null;

  @Column('boolean', { default: false })
  useWorktree!: boolean;

  @Column('text', { nullable: true })
  worktreeBaseBranch?: string | null;

  @Column('text', { default: 'none' })
  worktreeCompletionAction!: WorktreeCompletionAction;

  @Column('text', { nullable: true })
  worktreeBranch?: string | null;

  @Column('text', { nullable: true })
  worktreePath?: string | null;

  @Column({ nullable: true })
  prAgentId?: string | null;

  @Column('integer', { nullable: true })
  tokensIn?: number | null;

  @Column('integer', { nullable: true })
  tokensOut?: number | null;

  @Column('real', { nullable: true })
  costUsd?: number | null;

  @Column('integer', { nullable: true })
  durationMs?: number | null;

  @Column({ nullable: true })
  agentId?: string | null;

  /**
   * Owner scope — UserProfile.id. Populated by CreateTaskUseCase /
   * task orchestration via GetOrCreateUserProfile. Nullable
   * today only to keep existing rows importable; new writes should
   * always supply it so `queryAgentUsage` / `queryPlanQuota` aggregate
   * per-owner and not across the whole DB.
   */
  @Column({ nullable: true })
  userProfileId?: string | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
