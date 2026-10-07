import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import type { MemoryBackendKind } from '../memory-runtime.types';

export type HistoryDeletionProviderOperation = {
  writeId: string;
  /** All affected write intents for this provider record (legacy sagas omit it). */
  writeIds?: string[];
  backend: MemoryBackendKind;
  scopeType: string;
  scopeId: string;
  removedSourceIds: string[];
  retainedSourceIds: string[];
  action: 'remove' | 'reassess';
  state: 'pending' | 'unknown' | 'logical-removed' | 'verified' | 'reassessed';
  residuals: 'not-inspected' | 'present' | 'absent';
  checkpointEvidence?: { checkpoint: string; inspectedAt: string; commits: number; objects: number };
  /** Native SQLite/projection cleanup only; never claims legacy Git/backups erased. */
  nativeCleanup?: { version: 1; state: 'unknown' | 'processed'; coverage?: 'database' | 'database-and-projection'; verifiedAt?: string };
  sqlCleanup?: {
    version: 1;
    state: 'unknown' | 'processed';
    beforeHash: string;
    afterHash: string;
    removedPageIds: string[];
    reservedAt: string;
    processedAt?: string;
  };
  errorCode?: string;
  reassessmentBatchId?: string;
  absenceVerifiedAt?: string;
  /** Only the pinned MemPalace audit log, never all provider residuals. */
  walCleanup?: { state: 'unknown' | 'verified'; verifiedAt?: string; idRecipe?: 'v3' };
};

/** Private durable saga. No evidence text or provider payload is copied here. */
@Entity()
@Index('IDX_history_deletion_request', ['principalId', 'requestKey'], { unique: true })
export class HistoryDeletionEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('varchar') principalId!: string;
  @Column('varchar') requestKey!: string;
  @Column('simple-json') sourceIds!: string[];
  @Column('simple-json') chronicleIds!: string[];
  @Column('simple-json') batchIds!: string[];
  @Column('simple-json') providerOperations!: HistoryDeletionProviderOperation[];
  /** Progress of private execution artifacts, separate from provider erasure. */
  @Column('simple-json', { nullable: true }) executionCleanup!: {
    version: 1 | 2 | 3 | 4 | 5 | 6;
    afterTaskId: string;
    state: 'pending' | 'waiting' | 'snapshots-processed' | 'messages-processed' | 'responses-processed' | 'events-processed' | 'tasks-processed';
    checkpointsPurged: number;
    snapshotsPurged: number;
    messagesPurged?: number;
    responsesPurged?: number;
    eventsPurged?: number;
    tasksPurged?: number;
    modelCallsPurged?: number;
    sweepHadWaiting?: boolean;
  } | null;
  @Column('varchar', { default: 'pending' }) state!: 'pending' | 'local-removed' | 'provider-pending' | 'completed';
  @Column('text', { nullable: true }) errorCode!: string | null;
  @CreateDateColumn() createdAt!: Date;
  @UpdateDateColumn() updatedAt!: Date;
}
