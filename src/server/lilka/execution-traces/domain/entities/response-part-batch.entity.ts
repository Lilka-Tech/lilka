import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, Unique } from 'typeorm';

@Entity()
@Unique(['modelCallId', 'partIndexStart', 'partIndexEnd'])
@Index(['executionId', 'modelCallId', 'partIndexStart'])
@Index('IDX_response_part_batch_eventId', ['eventId'])
export class ResponsePartBatchEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column() executionId!: string;
  @Column() modelCallId!: string;
  @Column({ nullable: true }) messageId?: string | null;
  @Column({ nullable: true }) eventId?: string | null;
  @Column('integer') partIndexStart!: number;
  @Column('integer') partIndexEnd!: number;
  @Column('integer') partCount!: number;
  @Column('integer') byteLength!: number;
  @Column() digest!: string;
  @Column({ default: 'json' }) encoding!: string;
  @Column('integer', { default: 1 }) schemaVersion!: number;
  @Column({ type: 'datetime' }) firstOccurredAt!: Date;
  @Column({ type: 'datetime' }) lastOccurredAt!: Date;
  @Column({ type: 'text', nullable: true }) body?: string | null;
  // Private canonical transcript storage. Timeline/replay queries continue to
  // expose the redacted body; full-source consumers opt in under a byte owner.
  @Column({ type: 'text', nullable: true, select: false }) canonicalBody?: string | null;
  @Column({ nullable: true, select: false }) canonicalDigest?: string | null;
  @Column('integer', { nullable: true, select: false }) canonicalByteLength?: number | null;
  @Column({ default: false }) purged!: boolean;
  @Column({ type: 'datetime', nullable: true }) purgedAt?: Date | null;
  @Column({ nullable: true }) purgeReason?: string | null;
  @CreateDateColumn() createdAt!: Date;
}
