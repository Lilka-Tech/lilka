import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { WorkspaceSessionStatus } from '../enums/workspace-lineage.enum';

@Entity()
@Index(['lineageId', 'ordinal'], { unique: true })
@Index(['lineageId', 'status'])
export class WorkspaceSessionEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column('text')
  lineageId!: string;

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

  @Column({ type: 'datetime', nullable: true })
  closedAt?: Date | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
