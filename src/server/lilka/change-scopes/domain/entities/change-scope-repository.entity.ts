import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { ChangeScopeFreshness, ChangeScopeStatus } from '../enums/change-scope.enum';

/** Repository-qualified mutable state owned by one logical change scope. */
@Entity()
@Index(['scopeId', 'repositoryId'], { unique: true })
@Index(['scopeId', 'repositoryRelativePath'], { unique: true })
export class ChangeScopeRepositoryEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column('text')
  scopeId!: string;

  @Column('text')
  repositoryId!: string;

  @Column('text')
  repositoryRelativePath!: string;

  @Column('text')
  repositoryPath!: string;

  @Column('text', { nullable: true })
  workspacePath?: string | null;

  @Column('text', { nullable: true })
  workspaceBundleId?: string | null;

  @Column('text', { nullable: true })
  lineageId?: string | null;

  @Column('text', { nullable: true })
  workspaceSessionId?: string | null;

  @Column('text')
  destinationBranch!: string;

  @Column('text')
  baseSha!: string;

  @Column('text', { nullable: true })
  headSha?: string | null;

  @Column('integer', { default: 0 })
  changeVersion!: number;

  @Column('text', { default: ChangeScopeStatus.PREPARING })
  status!: ChangeScopeStatus;

  @Column('text', { default: ChangeScopeFreshness.RECONCILING })
  freshness!: ChangeScopeFreshness;

  @Column('text', { nullable: true })
  statusReason?: string | null;

  @Column('text', { nullable: true })
  latestSnapshotId?: string | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
