import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { WorkspaceLeaseMode } from '../enums/change-scope.enum';

@Entity()
@Index(['scopeId', 'releasedAt'])
@Index(['scopeId', 'executionId', 'attemptId'], { unique: true })
export class WorkspaceLeaseEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column('text')
  scopeId!: string;

  @Column('text')
  executionId!: string;

  @Column('text')
  agentId!: string;

  @Column('text', { nullable: true })
  stepId?: string | null;

  @Column('text')
  attemptId!: string;

  @Column('text', { default: WorkspaceLeaseMode.WRITE })
  mode!: WorkspaceLeaseMode;

  @Column({ type: 'datetime' })
  startedAt!: Date;

  @Column({ type: 'datetime' })
  heartbeatAt!: Date;

  @Column({ type: 'datetime', nullable: true })
  releasedAt?: Date | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
