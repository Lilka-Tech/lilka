import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { WorkspaceBundleStatus } from '../enums/workspace-lineage.enum';

@Entity()
@Index(['projectId', 'status'])
@Index(['rootConversationId'], { unique: true, where: 'rootConversationId IS NOT NULL' })
export class WorkspaceBundleEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ nullable: true })
  projectId?: string | null;

  @Column('text', { nullable: true })
  rootTaskId?: string | null;

  @Column('text', { nullable: true })
  rootConversationId?: string | null;

  /** Canonical user-selected project folder. */
  @Column('text')
  sourceRootPath!: string;

  /** Lilka-managed root containing the member worktrees for the active session. */
  @Column('text', { nullable: true })
  activeCompositeRootPath?: string | null;

  @Column('text', { default: WorkspaceBundleStatus.PREPARING })
  status!: WorkspaceBundleStatus;

  @Column('integer', { default: 1 })
  schemaVersion!: number;

  @Column('text', { nullable: true })
  preparationError?: string | null;

  @Column({ type: 'datetime', nullable: true })
  retentionUntil?: Date | null;

  @Column({ type: 'datetime', nullable: true })
  lastMeaningfulActivityAt?: Date | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
