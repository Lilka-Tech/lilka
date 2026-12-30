import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { EvalRunStatus } from '@/server/shared/enums/evals/eval-run-status.enum';
import type { EvalGraderResult, EvalHumanOverride, EvalTrialVariant } from '../eval-suite.types';

@Entity('eval_trial_entity')
export class EvalTrialEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar' })
  runId!: string;

  @Column({ type: 'varchar' })
  caseId!: string;

  @Column({ type: 'varchar', default: 'baseline' })
  variant!: EvalTrialVariant;

  @Column({ type: 'integer', default: 0 })
  trialIndex!: number;

  @Column({ type: 'varchar', default: EvalRunStatus.QUEUED })
  status!: EvalRunStatus;

  @Column({ type: 'boolean', default: false })
  passed!: boolean;

  @Column({ type: 'real', default: 0 })
  score!: number;

  @Column({ type: 'simple-json', nullable: true })
  graderResultsJson!: EvalGraderResult[] | null;

  @Column({ type: 'simple-json', nullable: true })
  humanOverrideJson!: EvalHumanOverride | null;

  @Column({ type: 'text', nullable: true })
  outputText!: string | null;

  @Column({ type: 'simple-json', nullable: true })
  transcriptJson!: Array<Record<string, unknown>> | null;

  @Column({ type: 'text', nullable: true })
  sandboxDiff!: string | null;

  @Column({ type: 'varchar', nullable: true })
  traceId!: string | null;

  @Column({ type: 'integer', default: 0 })
  tokensIn!: number;

  @Column({ type: 'integer', default: 0 })
  tokensOut!: number;

  @Column({ type: 'real', default: 0 })
  costUsd!: number;

  @Column({ type: 'integer', default: 0 })
  durationMs!: number;

  @Column({ type: 'text', nullable: true })
  error!: string | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
