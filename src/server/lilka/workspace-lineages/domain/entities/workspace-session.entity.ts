import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { WorkspaceSessionStatus, WorkspaceSyncStatus } from '../enums/workspace-lineage.enum';

@Entity()
@Index(['lineageId', 'ordinal'], { unique: true })
@Index(['lineageId', 'status'])
export class WorkspaceSessionEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column('text')
  lineageId!: string;

  @Column({ nullable: true })
  workspaceRootId?: string | null;

  @Column('integer')
  ordinal!: number;

  @Column('text')
  initialSha!: string;

  @Column('text', { nullable: true })
  finalSha?: string | null;

  @Column('text', { nullable: true })
  integrationCommitSha?: string | null;

  @Column('text')
  worktreePath!: string;

  @Column('text')
  branch!: string;

  @Column('text', { default: WorkspaceSessionStatus.ACTIVE })
  status!: WorkspaceSessionStatus;

  @Column('text', { nullable: true })
  syncedRootSha?: string | null;

  @Column('text', { nullable: true })
  pendingRootSha?: string | null;

  @Column('text', { default: WorkspaceSyncStatus.SYNCED })
  syncStatus!: WorkspaceSyncStatus;

  @Column('simple-json', { nullable: true })
  conflictData?: Record<string, unknown> | null;

  @Column('integer', { default: 0 })
  reconciliationAttempts!: number;

  @Column({ type: 'datetime', nullable: true })
  closedAt?: Date | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
