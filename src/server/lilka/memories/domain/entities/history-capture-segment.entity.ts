import { Column, Entity, PrimaryColumn } from 'typeorm';

/** Immutable capture segment recorded by the history pipeline. */
@Entity('history_capture_segment')
export class HistoryCaptureSegmentEntity {
  @PrimaryColumn('varchar') id!: string;
  @Column('varchar') principalId!: string;
  @Column('varchar') deviceId!: string;
  @Column('varchar') sessionId!: string;
  @Column('integer') policyVersion!: number;
  @Column('varchar') hash!: string;
  @Column('integer') firstSequence!: number;
  @Column('integer') lastSequence!: number;
  @Column('datetime') startedAt!: Date;
  @Column('datetime') endedAt!: Date;
  @Column('text') sourceIds!: string;
  @Column('datetime', { default: () => 'CURRENT_TIMESTAMP' }) createdAt!: Date;
}
