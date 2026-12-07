import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export type CloudHarnessSessionStatus = 'bootstrapping' | 'running' | 'completed' | 'failed' | 'cancelled';

@Entity('cloud_harness_session')
@Index(['taskId'])
@Index(['projectId', 'status'])
export class CloudHarnessSessionEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', unique: true })
  runId!: string;

  @Column({ type: 'uuid' })
  taskId!: string;

  @Column({ type: 'uuid' })
  projectId!: string;

  @Column()
  bundleDigest!: string;

  @Column({ type: 'varchar', nullable: true })
  workspaceRef?: string | null;

  @Column({ type: 'varchar', default: 'bootstrapping' })
  status!: CloudHarnessSessionStatus;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
