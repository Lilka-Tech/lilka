import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity()
export class DictationHistoryEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'text' })
  rawText!: string;

  @Column({ type: 'text' })
  processedText!: string;

  @Column({ type: 'varchar', nullable: true })
  cleanupProfile?: string | null;

  @Column({ type: 'varchar', nullable: true })
  cleanupModel?: string | null;

  @Column({ type: 'int', nullable: true })
  cleanupLatencyMs?: number | null;

  @Column({ type: 'varchar', nullable: true })
  cleanupFallbackReason?: string | null;

  @Column({ type: 'varchar', nullable: true })
  appBundleId?: string | null;

  @Column({ type: 'varchar', nullable: true })
  appName?: string | null;

  @Column({ type: 'varchar', nullable: true })
  modelId?: string | null;

  @Column({ type: 'varchar', nullable: true })
  providerName?: string | null;

  @Column({ type: 'int', default: 0 })
  durationMs!: number;

  @Column({ type: 'varchar', default: 'pasted' })
  status!: string;

  @CreateDateColumn()
  createdAt!: Date;
}
