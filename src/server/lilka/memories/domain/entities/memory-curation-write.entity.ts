import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { MemoryBackendKind, MemoryStoreScopeType } from '../memory-runtime.types';

@Entity()
@Index('IDX_memory_curation_write_idempotency', ['taskId', 'requestHash'], { unique: true })
@Index('IDX_memory_curation_write_operation_key', ['operationKey'], { unique: true })
@Index('IDX_memory_curation_write_reuse', ['backend', 'scopeType', 'scopeId', 'requestHash', 'status', 'supersededByBatchId', 'createdAt', 'id'])
export class MemoryCurationWriteEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') taskId!: string;
  @Column('uuid') triggerExecutionId!: string;
  @Column('varchar') backend!: MemoryBackendKind;
  @Column('varchar') scopeType!: MemoryStoreScopeType;
  @Column('varchar') operation!: string;
  @Column('varchar') requestHash!: string;
  @Column('varchar', { nullable: true }) operationKey?: string | null;
  @Column('varchar', { nullable: true }) batchId?: string | null;
  @Column('varchar', { nullable: true }) scopeId?: string | null;
  @Column('simple-json', { nullable: true }) sourceIds?: string[] | null;
  @Column('simple-json', { nullable: true }) request?: Record<string, unknown> | null;
  /** Historical audit remains; only unsuperseded writes contribute current facts. */
  @Column('varchar', { nullable: true }) supersededByBatchId?: string | null;
  @Column('varchar') status!: 'running' | 'completed' | 'failed' | 'unknown';
  @Column('simple-json', { nullable: true }) result?: unknown;
  @Column('text', { nullable: true }) error?: string | null;
  @CreateDateColumn() createdAt!: Date;
  @UpdateDateColumn() updatedAt!: Date;
}
