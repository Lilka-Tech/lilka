import { Column, CreateDateColumn, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

export type UsageSyncRunStatus = 'ok' | 'skipped' | 'error';

@Entity()
export class UsageSyncRunEntity {
  @PrimaryColumn({ type: 'varchar' })
  source!: string;

  @Column({ type: 'varchar' })
  status!: UsageSyncRunStatus;

  @Column({ type: 'int', default: 0 })
  eventsUpserted!: number;

  @Column({ type: 'int', default: 0 })
  durationMs!: number;

  @Column({ type: 'varchar', nullable: true })
  errorCode?: string | null;

  @Column({ type: 'varchar', nullable: true })
  errorDetail?: string | null;

  @Column({ type: 'integer' })
  lastSyncAtMs!: number;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
