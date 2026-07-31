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
