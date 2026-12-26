import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

@Entity()
@Index(['localDay', 'source'])
@Index(['occurredAtMs'])
@Index(['projectId', 'localDay'])
export class UsageExternalEventEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', unique: true })
  eventKey!: string;

  @Column({ type: 'varchar' })
  source!: string;

  @Column({ type: 'varchar', nullable: true })
  subProvider?: string | null;

  @Column({ type: 'varchar' })
  defaultBillingMode!: string;

  @Column({ type: 'integer' })
  occurredAtMs!: number;

  @Column({ type: 'varchar' })
  localDay!: string;

  @Column({ type: 'varchar' })
  localWeek!: string;

  @Column({ type: 'varchar' })
  localMonth!: string;

  @Column({ type: 'varchar', nullable: true })
  sessionId?: string | null;

  @Column({ type: 'varchar', nullable: true })
  cwd?: string | null;

  @Column({ type: 'varchar', nullable: true })
  projectId?: string | null;

  @Column({ type: 'varchar', nullable: true })
  projectName?: string | null;

  @Column({ type: 'varchar' })
  rawModel!: string;

  @Column({ type: 'varchar', nullable: true })
  resolvedModel?: string | null;

  @Column({ type: 'integer', default: 0 })
  inputTokens!: number;

  @Column({ type: 'integer', default: 0 })
  outputTokens!: number;

  @Column({ type: 'integer', default: 0 })
  cacheReadTokens!: number;

  @Column({ type: 'integer', default: 0 })
  cacheWriteTokens!: number;

  @Column({ type: 'integer', default: 0 })
  cacheWrite1hTokens!: number;

  @Column({ type: 'integer', default: 0 })
  reasoningTokens!: number;

  @Column({ type: 'boolean', default: false })
  reasoningIncludedInOutput!: boolean;

  @Column({ type: 'integer', default: 0 })
  totalTokens!: number;

  @Column({ type: 'real', nullable: true })
  providerCredits?: number | null;

  @Column({ type: 'real', nullable: true })
  providerCostUsd?: number | null;

  @Column({ type: 'real', nullable: true })
  providerChargedUsd?: number | null;

  @Column({ type: 'real', default: 0 })
  apiEquivUsd!: number;

  @Column({ type: 'varchar', default: 'exact' })
  tokenAccuracy!: 'exact' | 'estimated';

  @Column({ type: 'varchar', default: 'unpriced' })
  pricingMethod!: string;

  @Column({ type: 'integer' })
  createdAtMs!: number;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
