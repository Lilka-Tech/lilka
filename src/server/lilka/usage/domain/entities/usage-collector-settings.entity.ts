import { Column, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

@Entity()
export class UsageCollectorSettingsEntity {
  @PrimaryColumn({ type: 'varchar', default: 'default' })
  id!: string;

  @Column({ type: 'boolean', default: true })
  externalSyncEnabled!: boolean;

  @Column({ type: 'simple-json' })
  enabledSources!: Record<string, boolean>;

  @Column({ type: 'boolean', default: true })
  liveQuotasEnabled!: boolean;

  @Column({ type: 'simple-json' })
  enabledQuotaProbes!: Record<string, boolean>;

  @Column({ type: 'varchar', nullable: true })
  timezone?: string | null;

  @UpdateDateColumn()
  updatedAt!: Date;
}
