import { Column, CreateDateColumn, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

export type UsageQuotaSnapshotStatus = 'ok' | 'stale' | 'rate_limited' | 'unavailable';

@Entity()
export class UsageQuotaSnapshotEntity {
  @PrimaryColumn({ type: 'varchar' })
  provider!: string;

  @Column({ type: 'varchar' })
  status!: UsageQuotaSnapshotStatus;

  @Column({ type: 'varchar', nullable: true })
  planLabel?: string | null;

  @Column({ type: 'text' })
  windowsJson!: string;

  @Column({ type: 'varchar', nullable: true })
  errorCode?: string | null;

  @Column({ type: 'varchar', nullable: true })
  errorDetail?: string | null;

  @Column({ type: 'integer' })
  fetchedAtMs!: number;

  @Column({ type: 'integer', nullable: true })
  retryAfterMs?: number | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
