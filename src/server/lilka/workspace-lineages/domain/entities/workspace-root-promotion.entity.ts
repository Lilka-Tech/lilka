import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { WorkspaceRootPromotionStatus } from '../enums/workspace-lineage.enum';

@Entity()
@Index(['sourceRootId', 'createdAt'])
@Index(['promotedRootId', 'createdAt'])
export class WorkspaceRootPromotionEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  /** Destination root: the branch into which the feature is promoted. */
  @Column('text')
  sourceRootId!: string;

  /** Feature root being promoted. */
  @Column('text')
  promotedRootId!: string;

  @Column('text')
  expectedSourceHeadSha!: string;

  @Column('text')
  promotedHeadSha!: string;

  @Column('text', { nullable: true })
  resultHeadSha?: string | null;

  @Column('text', { nullable: true })
  mergeCommitSha?: string | null;

  @Column('text', { nullable: true })
  technicalWorktreePath?: string | null;

  @Column('text', { default: WorkspaceRootPromotionStatus.PENDING })
  status!: WorkspaceRootPromotionStatus;

  @Column('integer', { default: 0 })
  attempt!: number;

  @Column('simple-json', { nullable: true })
  conflictData?: Record<string, unknown> | null;

  @Column('text', { nullable: true })
  validationResult?: string | null;

  @Column('text', { nullable: true })
  error?: string | null;

  @Column({ type: 'datetime', nullable: true })
  completedAt?: Date | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
