import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import { TaskRevisionExecutionStatus, TaskRevisionKind, TaskRevisionReviewStatus } from '../enums/workspace-lineage.enum';

@Entity()
@Index(['taskId', 'attempt', 'lineageId'], { unique: true })
@Index(['taskId', 'executionAttemptId', 'lineageId'], { unique: true })
@Index(['workspaceSessionId', 'createdAt'])
export class TaskRevisionEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column('text')
  taskId!: string;

  @Column('integer', { default: 1 })
  attempt!: number;

  /**
   * Stable identity of the task execution which produced this revision.
   * Unlike the numeric display attempt, this survives retries after a
   * partially observed transaction and prevents SHA-based deduplication from
   * attaching the wrong revision to a later task execution.
   */
  @Column('text', { nullable: true })
  executionAttemptId?: string | null;

  @Column('text', { nullable: true })
  revisionSetId?: string | null;

  @Column('text')
  lineageId!: string;

  @Column({ nullable: true })
  workspaceRootId?: string | null;

  @Column('text', { nullable: true })
  workspaceSessionId?: string | null;

  @Column('text', { nullable: true })
  parentRevisionId?: string | null;

  @Column('text', { nullable: true })
  observedStartSha?: string | null;

  @Column('text')
  baseSha!: string;

  @Column('text')
  headSha!: string;

  @Column('text')
  branch!: string;

  @Column('text', { nullable: true })
  worktreePath?: string | null;

  @Column('simple-json', { nullable: true })
  changedFiles?: string[] | null;

  @Column('text', { nullable: true })
  patch?: string | null;

  @Column('text', { nullable: true })
  integrationCommitSha?: string | null;

  @Column('text', { default: TaskRevisionKind.AGENT_CHANGE })
  kind!: TaskRevisionKind;

  @Column('text', { nullable: true })
  validationSummary?: string | null;

  @Column('text')
  executionStatus!: TaskRevisionExecutionStatus;

  @Column({ nullable: true })
  traceId?: string | null;

  @Column('text', { default: TaskRevisionReviewStatus.UNREVIEWED })
  reviewStatus!: TaskRevisionReviewStatus;

  @Column({ nullable: true })
  reviewedBy?: string | null;

  @Column('text', { nullable: true })
  reviewNote?: string | null;

  @Column({ type: 'datetime', nullable: true })
  reviewedAt?: Date | null;

  @Column({ type: 'datetime', nullable: true })
  promotedAt?: Date | null;

  @Column('text', { nullable: true })
  promotionError?: string | null;

  @CreateDateColumn()
  createdAt!: Date;
}
