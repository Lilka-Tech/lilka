import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

@Entity()
@Index(['projectId', 'taskId'])
export class ExecutionTraceEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  projectId!: string;

  @Column({ nullable: true })
  conversationId?: string | null;

  @Column({ nullable: true })
  agencyId?: string | null;

  @Column({ nullable: true })
  taskId?: string | null;

  @Column({ nullable: true })
  taskStepId?: string | null;

  @Column('integer', { nullable: true })
  attempt?: number | null;

  @Column({ nullable: true })
  workspaceLineageId?: string | null;

  @Column('text', { default: 'running' })
  status!: 'running' | 'completed' | 'failed' | 'cancelled' | 'abandoned';

  @Column('integer', { default: 1 })
  schemaVersion!: number;

  @Column({ type: 'datetime', nullable: true })
  completedAt?: Date | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
