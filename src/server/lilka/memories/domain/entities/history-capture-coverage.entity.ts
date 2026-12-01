import { Column, Entity, PrimaryColumn } from 'typeorm';

/** Raw capture coverage used by the history sequence guard. */
@Entity('history_capture_coverage')
export class HistoryCaptureCoverageEntity {
  @PrimaryColumn('varchar') principalId!: string;
  @PrimaryColumn('varchar') deviceId!: string;
  @PrimaryColumn('varchar') sessionId!: string;
  @Column('integer') lastSequence!: number;
  @Column('text') missing!: string;
  @Column('datetime', { default: () => 'CURRENT_TIMESTAMP' }) updatedAt!: Date;
}
