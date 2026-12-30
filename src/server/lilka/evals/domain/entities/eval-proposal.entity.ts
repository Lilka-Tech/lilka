import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { EvalProposalStatus } from '@/server/shared/enums/evals/eval-proposal-status.enum';
import { EvalTargetType } from '@/server/shared/enums/evals/eval-target-type.enum';

@Entity()
export class EvalProposalEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar' })
  targetType!: EvalTargetType;

  @Column({ type: 'varchar', nullable: true })
  targetId!: string | null;

  @Column({ type: 'varchar', nullable: true })
  projectId!: string | null;

  @Column({ type: 'varchar', nullable: true })
  targetName!: string | null;

  @Column()
  title!: string;

  @Column({ type: 'text', nullable: true })
  rationale!: string | null;

  @Column({ type: 'simple-json', nullable: true })
  proposedChange!: Record<string, unknown> | null;

  @Column({ type: 'text', nullable: true })
  validationPlan!: string | null;

  @Column({ type: 'text', nullable: true })
  riskAssessment!: string | null;

  @Column({ type: 'varchar', default: EvalProposalStatus.PENDING })
  status!: EvalProposalStatus;

  @Column({ type: 'simple-json', nullable: true })
  metadata!: Record<string, unknown> | null;

  @Column({ type: 'varchar', nullable: true, unique: true })
  idempotencyKey?: string | null;

  @Column({ type: 'varchar', nullable: true })
  source!: string | null;

  @Column({ type: 'varchar', nullable: true })
  suiteSlug!: string | null;

  @Column({ type: 'varchar', nullable: true })
  latestEvalRunId!: string | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
