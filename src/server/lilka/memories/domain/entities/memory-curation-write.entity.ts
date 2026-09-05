import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { MemoryBackendKind, MemoryStoreScopeType } from '../memory-runtime.types';

@Entity()
@Index('IDX_memory_curation_write_idempotency', ['taskId', 'requestHash'], { unique: true })
export class MemoryCurationWriteEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') taskId!: string;
  @Column('uuid') triggerExecutionId!: string;
  @Column('varchar') backend!: MemoryBackendKind;
  @Column('varchar') scopeType!: MemoryStoreScopeType;
  @Column('varchar') operation!: string;
  @Column('varchar') requestHash!: string;
  @Column('varchar') status!: 'running' | 'completed' | 'failed';
  @Column('simple-json', { nullable: true }) result?: unknown;
  @Column('text', { nullable: true }) error?: string | null;
  @CreateDateColumn() createdAt!: Date;
  @UpdateDateColumn() updatedAt!: Date;
}
