import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { WorkspaceLineageStatus } from '../enums/workspace-lineage.enum';

@Entity()
@Index(['projectId', 'repositoryPath'])
@Index(['repositoryPath', 'destinationBranch'])
export class WorkspaceLineageEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ nullable: true })
  projectId?: string | null;

  @Column('text')
  repositoryPath!: string;

  @Column('text')
  rootTaskId!: string;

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

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
