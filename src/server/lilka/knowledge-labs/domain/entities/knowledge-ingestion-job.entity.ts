import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import type { UUID } from '@/server/shared/types/uuid';

export type KnowledgeJobStatus = 'pending' | 'running' | 'completed' | 'failed' | 'cancelled';

@Entity()
@Index(['idempotencyKey'], { unique: true })
export class KnowledgeIngestionJobEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: UUID;
  @Column({ type: 'uuid' })
  projectId!: UUID;
  @Column({ type: 'uuid' })
  labId!: UUID;
  @Column({ type: 'uuid' })
  sourceId!: UUID;
  @Column({ type: 'uuid', nullable: true })
  sourceVersionId?: UUID | null;
  @Column({ type: 'varchar' })
  idempotencyKey!: string;
  @Column({ type: 'varchar' })
  status!: KnowledgeJobStatus;
  @Column({ type: 'varchar' })
  stage!: string;
  @Column({ type: 'integer', default: 0 })
  attempt!: number;
  @Column({ type: 'float', default: 0 })
  progress!: number;
  @Column({ type: 'varchar', nullable: true })
  leaseOwner?: string | null;
  @Column({ type: 'datetime', nullable: true })
  leaseExpiresAt?: Date | null;
  @Column({ type: 'datetime', nullable: true })
  nextAttemptAt?: Date | null;
  @Column({ type: 'text', nullable: true })
  errorMessage?: string | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
