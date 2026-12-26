import { Column, CreateDateColumn, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { CommandEntity } from '@/server/lilka/commands/domain/entities/command.entity';
import type { WorkspaceExecutionSnapshot, WorkspaceSelection } from '@/server/lilka/projects/worktrees/domain/workspace-selection';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import type { TriggerExecutionEnvelope } from '@/server/lilka/triggers/domain/types/trigger-execution.types';
import { TaskStatus as TaskStatusEnum } from '@/server/shared/enums/workflows/task-status.enum';
import { TaskType as TaskTypeEnum } from '@/server/shared/enums/workflows/task-type.enum';
import { WorkspaceStrategy } from '../enums/workspace-strategy.enum';
import type { AgentIdentitySnapshot, PendingHumanGateState, PendingResumeRoute, StepExecutionRecord, TaskStatus, TaskType } from '../types/task.types';

@Entity()
export class TaskEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column('text', { default: TaskTypeEnum.RAW })
  type!: TaskType;

  @Column('text', { default: TaskStatusEnum.PENDING })
  status!: TaskStatus;

  @Column('text', { nullable: true })
  title?: string | null;

  /** Durable ownership of an in-process execution. Never expose this as product state. */
  @Column('text', { nullable: true })
  executionRunnerId?: string | null;

  /** Last successful runner heartbeat; a stale value makes the task recoverable. */
  @Column({ type: 'datetime', nullable: true })
  executionHeartbeatAt?: Date | null;

  /**
   * Collaboration protocol used by this task execution.
   *
   * Null identifies rows created before ADR-0004 and keeps their historical
   * send_task-to-terminal traversal readable. New tasks are always version 2.
   */
  @Column('integer', { nullable: true })
  collaborationProtocolVersion?: number | null;

  @Column('text', { nullable: true })
  input!: string;

  @Column('text', { nullable: true })
  output?: string | null;

  @Column({ type: 'simple-json', nullable: true })
  attachments?: { path: string; mimeType?: string }[] | null;

  @Column({ nullable: true })
  agencyId?: string | null;

  /** Owning project for authorization and project-scoped diagnostics. */
  @Column({ nullable: true })
  projectId?: string | null;

  /** Immutable server-authored source for tasks created by a user-configured trigger. */
  @Column('simple-json', { nullable: true })
  triggerExecution?: TriggerExecutionEnvelope | null;

  /** Latest durable execution trace. Nullable for legacy tasks. */
  @Column({ nullable: true })
  debugTraceId?: string | null;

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

  /** Task that was running when an agent invoked create_task (provenance chain). */
  @Column({ nullable: true })
  spawnedByTaskId?: string | null;

  @Column('simple-array', { nullable: true })
  completedStepIds?: string[];

  @Column('simple-json', { nullable: true })
  stepExecutions?: StepExecutionRecord[] | null;

  @Column('simple-json', { nullable: true })
  agentVersions?: AgentIdentitySnapshot[] | null;

  @Column('simple-json', { nullable: true })
  context?: { currentPath?: string; originConversationId?: string; originAgentId?: string; originModelId?: string } | null;

  @Column('boolean', { default: false })
  useWorktree!: boolean;

  @Column('text', { nullable: true })
  worktreeBaseBranch?: string | null;

  @Column('text', { nullable: true })
  worktreeBranch?: string | null;

  @Column('text', { nullable: true })
  worktreePath?: string | null;

  @Column('text', { nullable: true })
  worktreeHeadSha?: string | null;

  @Column('simple-json', { nullable: true })
  workspaceSelection?: WorkspaceSelection | null;

  @Column('simple-json', { nullable: true })
  workspaceExecutionSnapshot?: WorkspaceExecutionSnapshot | null;

  @Column('text', { nullable: true })
  workspaceStrategy?: WorkspaceStrategy | null;

  @Column('text', { nullable: true })
  workspaceBaseSha?: string | null;

  @Column('text', { nullable: true })
  taskRevisionId?: string | null;

  @Column('text', { nullable: true })
  agentFinalReport?: string | null;

  @Column('simple-json', { nullable: true })
  terminalOutcome?: {
    status: 'completed' | 'failed' | 'cancelled';
    summary: string | null;
    walkthrough?: string | null;
    validation?: string | null;
    revisionId?: string | null;
    failureCode?: string | null;
    failureMessage?: string | null;
    evidence?: Array<{ kind: string; ref: string; label?: string }>;
    reason?: string | null;
    executionAttemptId?: string | null;
  } | null;

  /** Durable snapshot when paused at a human_gate station awaiting human send_task routing. */
  @Column('simple-json', { nullable: true })
  pendingHumanGate?: PendingHumanGateState | null;

  /** Durable continuation route written by ResolveHumanGateUseCase and consumed on resume. */
  @Column('simple-json', { nullable: true })
  pendingResumeRoute?: PendingResumeRoute | null;

  @Column({ type: 'datetime', nullable: true })
  worktreePersistedAt?: Date | null;

  @Column({ nullable: true })
  prAgentId?: string | null;

  @Column('integer', { nullable: true })
  tokensIn?: number | null;

  @Column('integer', { nullable: true })
  tokensOut?: number | null;

  @Column('real', { nullable: true })
  costUsd?: number | null;

  @Column({ type: 'varchar', nullable: true })
  costStatus?: 'local' | 'calculated' | 'unavailable' | null;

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

  /** User-initiated archive timestamp. Archived tasks leave the active agency board. */
  @Column({ type: 'datetime', nullable: true })
  archivedAt?: Date | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
