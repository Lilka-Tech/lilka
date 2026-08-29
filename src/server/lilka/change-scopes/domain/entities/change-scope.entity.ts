import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { ChangeScopeFreshness, ChangeScopeOwnerKind, ChangeScopeStatus } from '../enums/change-scope.enum';

@Entity()
@Index(['projectId', 'status'])
@Index(['taskId'], { unique: true, where: 'taskId IS NOT NULL' })
@Index(['generationRunId'], { where: 'generationRunId IS NOT NULL' })
@Index(['conversationId'], { where: 'conversationId IS NOT NULL' })
export class ChangeScopeEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column('text')
  projectId!: string;

  @Column('text')
  ownerKind!: ChangeScopeOwnerKind;

  @Column('text', { nullable: true })
  taskId?: string | null;

  @Column('text', { nullable: true })
  agentId?: string | null;

  @Column('text', { nullable: true })
  conversationId?: string | null;

  @Column('text', { nullable: true })
  generationRunId?: string | null;

  @Column('text', { nullable: true })
  terminalSessionId?: string | null;

  @Column('text')
  repositoryPath!: string;

  @Column('text')
  destinationBranch!: string;

  @Column('text')
  baseSha!: string;

  @Column('text', { nullable: true })
  headSha?: string | null;

  @Column('text', { nullable: true })
  workspacePath?: string | null;

  @Column('text', { default: 'git_worktree' })
  workspaceDriver!: string;

  @Column('text', { nullable: true })
  legacyLineageId?: string | null;

  @Column('text', { nullable: true })
  tigRootId?: string | null;

  @Column('text', { nullable: true })
  tigSessionId?: string | null;

  @Column('text', { nullable: true })
  rootCheckpointId?: string | null;

  @Column('text', { nullable: true })
  currentCheckpointId?: string | null;

  @Column('text', { nullable: true })
  gitHeadSha?: string | null;

  @Column('integer', { default: 0 })
  changeVersion!: number;

  @Column('text', { default: ChangeScopeStatus.PREPARING })
  status!: ChangeScopeStatus;

  @Column('text', { default: ChangeScopeFreshness.RECONCILING })
  freshness!: ChangeScopeFreshness;

  @Column('text', { nullable: true })
  statusReason?: string | null;

  @Column('boolean', { default: false })
  pendingFeedback!: boolean;

  @Column('text', { nullable: true })
  latestSnapshotId?: string | null;

  @Column('text', { nullable: true })
  integratedSnapshotId?: string | null;

  @Column({ type: 'datetime', nullable: true })
  lastMeaningfulActivityAt?: Date | null;

  @Column({ type: 'datetime', nullable: true })
  integrationEligibleAt?: Date | null;

  @Column({ type: 'datetime', nullable: true })
  integratedAt?: Date | null;

  @Column({ type: 'datetime', nullable: true })
  retentionUntil?: Date | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
