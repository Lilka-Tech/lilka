import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity()
@Index(['traceId', 'createdAt'])
export class ContextSnapshotEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  traceId!: string;

  @Column({ nullable: true })
  taskId?: string | null;

  @Column({ nullable: true })
  stepId?: string | null;

  @Column({ nullable: true })
  spanId?: string | null;

  @Column({ nullable: true })
  modelCallId?: string | null;

  @Column({ nullable: true })
  requestPreparedEventId?: string | null;

  @Column({ nullable: true })
  activeCheckpointId?: string | null;

  @Column({ nullable: true })
  logicalContextDigest?: string | null;

  @Column({ nullable: true })
  providerRequestDigest?: string | null;

  @Column({ default: 'logical_only' })
  transportCaptureLevel!: 'logical_only' | 'normalized_request' | 'exact_transport';

  @Column('integer', { default: 1 })
  schemaVersion!: number;

  @Column({ type: 'simple-json', nullable: true })
  context!: Record<string, unknown> | null;

  @Column({ nullable: true })
  bodyDigest?: string | null;

  @Column('integer', { default: 0 })
  byteLength!: number;

  @CreateDateColumn()
  createdAt!: Date;
}
