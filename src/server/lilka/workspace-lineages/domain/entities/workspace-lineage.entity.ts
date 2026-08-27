import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { WorkspaceLineageStatus } from '../enums/workspace-lineage.enum';

@Entity()
@Index(['projectId', 'repositoryPath'])
@Index(['repositoryPath', 'destinationBranch'])
@Index(['workspaceBundleId', 'repositoryRelativePath'], { unique: true, where: 'workspaceBundleId IS NOT NULL' })
export class WorkspaceLineageEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ nullable: true })
  projectId?: string | null;

  @Column({ nullable: true })
  workspaceBundleId?: string | null;

  /** Stable path of this repository relative to the bundle source root. */
  @Column('text', { nullable: true })
  repositoryRelativePath?: string | null;

  /** Stable member identity; independent from mutable filesystem paths. */
  @Column('text', { nullable: true })
  repositoryId?: string | null;

  @Column('text')
  repositoryPath!: string;

  /** Shared product-branch root. destinationBranch remains as a legacy mirror. */
  @Column({ nullable: true })
  workspaceRootId?: string | null;

  @Column('text', { nullable: true })
  rootTaskId?: string | null;

  @Column('text', { nullable: true })
  rootConversationId?: string | null;

  @Column({ nullable: true })
  parentLineageId?: string | null;

  @Column({ nullable: true })
  forkedFromRevisionId?: string | null;

  @Column('text')
  destinationBranch!: string;

  @Column('text')
  baseSha!: string;

  @Column('text')
  continuationHeadSha!: string;

  @Column('text', { nullable: true })
  activeWorktreePath?: string | null;

  @Column('text', { nullable: true })
  activeBranch?: string | null;

  @Column('text', { nullable: true })
  activeTaskId?: string | null;

  @Column('text', { nullable: true })
  activeSessionId?: string | null;

  @Column('text', { default: WorkspaceLineageStatus.ACTIVE })
  status!: WorkspaceLineageStatus;

  @Column({ nullable: true })
  promotedRevisionId?: string | null;

  @Column({ type: 'datetime', nullable: true })
  retentionUntil?: Date | null;

  @Column({ type: 'datetime', nullable: true })
  promotedAt?: Date | null;

  @Column({ type: 'datetime', nullable: true })
  abandonedAt?: Date | null;

  @Column({ type: 'datetime', nullable: true })
  lastMeaningfulActivityAt?: Date | null;

  @Column({ type: 'datetime', nullable: true })
  promotionEligibleAt?: Date | null;

  @Column({ type: 'boolean', default: false })
  pendingFeedback!: boolean;

  @Column('text', { nullable: true })
  promotionError?: string | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
