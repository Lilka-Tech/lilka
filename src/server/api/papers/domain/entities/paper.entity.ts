import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export type PaperLocale = 'en' | 'pt-BR';

export type PaperStatus = 'draft' | 'published';

export type PaperBenchmarkStatus = 'pending' | 'partial' | 'complete';

export interface PaperBenchmarkEntry {
  model: string;
  harness: string;
  suite: string;
  score: string;
  costUsd?: string;
  latency?: string;
  tokens?: string;
  notes?: string;
}

export interface PaperBenchmarksBlock {
  status: PaperBenchmarkStatus;
  headline: string;
  methodologyNote: string;
  plannedSuites: string[];
  metricsTracked: string[];
  entries: PaperBenchmarkEntry[];
  updatedAt?: string;
}

@Entity('api_paper')
@Index(['slug'], { unique: true })
@Index(['status', 'publishedAt'])
@Index(['locale', 'status', 'publishedAt'])
@Index(['translationKey', 'locale'], { unique: true })
export class PaperEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 140 })
  slug!: string;

  @Column({ type: 'varchar', length: 16, default: 'pt-BR' })
  locale!: PaperLocale;

  @Column({ type: 'varchar', length: 140, nullable: true })
  translationKey!: string | null;

  @Column({ type: 'varchar', length: 200 })
  title!: string;

  @Column({ type: 'text' })
  subtitle!: string;

  @Column({ type: 'text' })
  summary!: string;

  @Column({ type: 'varchar', length: 64 })
  category!: string;

  @Column({ type: 'varchar', length: 80, nullable: true })
  badge!: string | null;

  @Column({ type: 'simple-json' })
  tags!: string[];

  @Column({ type: 'simple-json' })
  authors!: string[];

  @Column({ type: 'varchar', length: 24, default: 'published' })
  status!: PaperStatus;

  @Column({ type: 'text' })
  bodyMarkdown!: string;

  @Column({ type: 'simple-json', nullable: true })
  benchmarks!: PaperBenchmarksBlock | null;

  @Column({ type: 'integer', default: 1 })
  readingTimeMinutes!: number;

  @Column({ default: false })
  featured!: boolean;

  @Column({ nullable: true })
  publishedAt!: Date | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
