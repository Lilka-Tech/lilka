import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import type { CurationAuthority, CurationState, HistorySourceReference } from '../history.types';
import type { ReassessmentDecision, ReassessmentApplication } from '../reassessment-decision';
import type { ReassessmentResumeConsent } from '../reassessment-resume-consent';

@Entity()
@Index('IDX_curation_batch_key', ['batchKey'], { unique: true })
export class CurationBatchEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('varchar') batchKey!: string;
  @Column('varchar') purpose!: 'memory' | 'chronicle';
  @Column('simple-json') authority!: CurationAuthority;
  @Column('simple-json') sources!: HistorySourceReference[];
  @Column('varchar', { default: 'pending' }) state!: CurationState;
  @Column('varchar', { nullable: true }) leaseToken!: string | null;
  @Column('datetime', { nullable: true }) leaseUntil!: Date | null;
  @Column('integer', { default: 0 }) attempts!: number;
  @Column('text', { nullable: true }) errorCode!: string | null;
  /** Private agency decision, not proof that the provider mutation succeeded. */
  @Column('simple-json', { nullable: true }) reassessmentDecision?: ReassessmentDecision | null;
  @Column('simple-json', { nullable: true }) reassessmentApplication?: ReassessmentApplication | null;
  @Column('simple-json', { nullable: true }) reassessmentResumeConsent?: ReassessmentResumeConsent | null;
  @CreateDateColumn() createdAt!: Date;
}
