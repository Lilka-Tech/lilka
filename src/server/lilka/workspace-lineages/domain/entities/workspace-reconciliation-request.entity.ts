import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export type WorkspaceReconciliationRequestStatus = 'pending' | 'running' | 'completed' | 'failed';

@Entity()
@Index(['status', 'createdAt'])
export class WorkspaceReconciliationRequestEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('text') lineageId!: string;
  @Column('text') sessionId!: string;
  @Column('text') ownerTaskId!: string;
  @Column('text') rootHeadSha!: string;
  @Column('text', { nullable: true }) promotionId?: string | null;
  @Column('text', { nullable: true }) technicalWorktreePath?: string | null;
  @Column('text', { nullable: true }) originalRevisionId?: string | null;
  @Column('text', { nullable: true }) originalPatch?: string | null;
  @Column('simple-json', { nullable: true }) conflictData?: Record<string, unknown> | null;
  @Column('integer', { default: 1 }) attempt!: number;
  @Column('text', { default: 'pending' }) status!: WorkspaceReconciliationRequestStatus;
  @Column('text', { nullable: true }) reconciliationTaskId?: string | null;
  @Column('text', { nullable: true }) error?: string | null;
  @Column({ type: 'datetime', nullable: true }) completedAt?: Date | null;
  @CreateDateColumn() createdAt!: Date;
  @UpdateDateColumn() updatedAt!: Date;
}
