import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { EvalRunMode } from '@/server/shared/enums/evals/eval-run-mode.enum';
import { EvalRunStatus } from '@/server/shared/enums/evals/eval-run-status.enum';
import { EvalTargetType } from '@/server/shared/enums/evals/eval-target-type.enum';
import type { EvalRunSummary, EvalSuiteKind } from '../eval-suite.types';

@Entity('eval_run_entity')
export class EvalRunEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', nullable: true })
  projectId!: string | null;

  @Column({ type: 'varchar' })
  suiteSlug!: string;

  @Column({ type: 'varchar', default: 'project' })
  suiteScope!: 'project' | 'user';

  @Column({ type: 'varchar' })
  targetType!: EvalTargetType;

  @Column({ type: 'varchar', nullable: true })
  targetId!: string | null;

  @Column({ type: 'varchar', nullable: true })
  proposalId!: string | null;

  @Column({ type: 'varchar', default: EvalRunMode.LIGHTWEIGHT })
  mode!: EvalRunMode;

  @Column({ type: 'varchar', default: 'regression' })
  kind!: EvalSuiteKind;

  @Column({ type: 'varchar', default: EvalRunStatus.QUEUED })
  status!: EvalRunStatus;

  @Column({ type: 'integer', default: 1 })
  trialsPerCase!: number;

  @Column({ type: 'boolean', default: false })
  isComparison!: boolean;

  @Column({ type: 'simple-json', nullable: true })
  summaryJson!: EvalRunSummary | null;

  @Column({ type: 'integer', default: 0 })
  tokensIn!: number;

  @Column({ type: 'integer', default: 0 })
  tokensOut!: number;

  @Column({ type: 'real', default: 0 })
  costUsd!: number;

  @Column({ type: 'integer', default: 0 })
  durationMs!: number;

  @Column({ type: 'varchar', nullable: true })
  triggeredBy!: string | null;

  @Column({ type: 'varchar', nullable: true })
  error!: string | null;

  @Column({ type: 'datetime', nullable: true })
  startedAt!: Date | null;

  @Column({ type: 'datetime', nullable: true })
  finishedAt!: Date | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
