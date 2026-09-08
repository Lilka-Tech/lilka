import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import type { HistorySourceReference } from '../history.types';
import { MemoryStoreScopeType } from '../memory-runtime.types';
import type { ChronicleEntry } from '../chronicle-content';

/** Local-only derived artifact. Never projected into Harness snapshots. */
@Entity()
@Index('IDX_chronicle_scope_day_revision', ['scopeType', 'scopeId', 'localDate', 'revision'], { unique: true })
export class ChronicleEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('varchar') scopeType!: MemoryStoreScopeType;
  @Column('varchar') scopeId!: string;
  @Column('varchar') localDate!: string;
  @Column('integer') revision!: number;
  @Column('text') summary!: string;
  @Column('simple-json', { nullable: true }) entries!: ChronicleEntry[] | null;
  @Column('simple-json') sources!: HistorySourceReference[];
  @Column('varchar') batchId!: string;
  @Column('varchar') taskId!: string;
  @Column('varchar') agencyVersion!: string;
  @Column('varchar') promptVersion!: string;
  @CreateDateColumn() createdAt!: Date;
}
