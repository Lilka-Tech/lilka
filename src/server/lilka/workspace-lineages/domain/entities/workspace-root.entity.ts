import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { WorkspaceRootKind, WorkspaceRootStatus } from '../enums/workspace-lineage.enum';

@Entity()
@Index(['gitCommonDir', 'branch'], { unique: true })
@Index(['projectId', 'repositoryId'])
export class WorkspaceRootEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ nullable: true })
  projectId?: string | null;

  @Column('text')
  repositoryId!: string;

  @Column('text')
  repositoryPath!: string;

  @Column('text')
  gitCommonDir!: string;

  @Column('text')
  branch!: string;

  @Column('text')
  worktreePath!: string;

  @Column('text', { default: WorkspaceRootKind.PHYSICAL_CHECKOUT })
  kind!: WorkspaceRootKind;

  @Column({ nullable: true })
  sourceRootId?: string | null;

  @Column('text', { nullable: true })
  sourceBaseSha?: string | null;

  @Column('text')
  headSha!: string;

  @Column('text', { nullable: true })
  lastPromotedHeadSha?: string | null;

  @Column('text', { default: WorkspaceRootStatus.ACTIVE })
  status!: WorkspaceRootStatus;

  @Column('text', { nullable: true })
  syncError?: string | null;

  @Column('text', { nullable: true })
  upstream?: string | null;

  @Column('integer', { nullable: true })
  ahead?: number | null;

  @Column('integer', { nullable: true })
  behind?: number | null;

  @Column('text', { nullable: true })
  publishedSha?: string | null;

  @Column('text', { nullable: true })
  publishError?: string | null;

  @Column({ type: 'datetime', nullable: true })
  publishedAt?: Date | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
