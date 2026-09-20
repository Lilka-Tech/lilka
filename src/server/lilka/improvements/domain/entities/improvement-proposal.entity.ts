import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { ImprovementProposalStatus } from '@/server/shared/enums/improvements/improvement-proposal-status.enum';
import { ImprovementTargetType } from '@/server/shared/enums/improvements/improvement-target-type.enum';

@Entity()
export class ImprovementProposalEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar' })
  targetType!: ImprovementTargetType;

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

  @Column({ type: 'varchar', default: ImprovementProposalStatus.PENDING })
  status!: ImprovementProposalStatus;

  @Column({ type: 'simple-json', nullable: true })
  metadata!: Record<string, unknown> | null;

  @Column({ type: 'varchar', nullable: true, unique: true })
  idempotencyKey?: string | null;

  @Column({ type: 'varchar', nullable: true })
  source!: string | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
