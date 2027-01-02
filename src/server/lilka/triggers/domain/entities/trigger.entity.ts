import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';

@Entity()
export class TriggerEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  /** Server-managed history automation. Never accepted from ordinary trigger APIs. */
  @Column({ type: 'varchar', nullable: true, unique: true })
  historySettingId?: string | null;

  @Column({ type: 'varchar', default: TriggerType.FILE_WATCH })
  type!: TriggerType;

  @Column({ nullable: true })
  name!: string | null;

  @Column({ nullable: true })
  projectId!: string | null;

  @Column({ nullable: true })
  folderPath!: string | null;

  @Column({ nullable: true })
  agencyId!: string | null;

  @Column({ nullable: true })
  agentId!: string | null;

  @Column({ default: true })
  isActive!: boolean;

  @Column({ default: true })
  watchForAdditions!: boolean;

  @Column({ default: false })
  watchForModifications!: boolean;

  @Column({ nullable: true })
  filePattern!: string | null;

  @Column({ nullable: true })
  cronExpression!: string | null;

  @Column({ nullable: true })
  timezone!: string | null;

  @Column({ nullable: true })
  conversationId!: string | null;

  @Column({ type: 'text', nullable: true })
  resumePrompt!: string | null;

  /** Absolute one-shot instant; null retains legacy recurring cron behavior. */
  @Column({ type: 'varchar', nullable: true })
  scheduledAt!: string | null;

  /** Claim records an attempt, not successful execution. */
  @Column({ type: 'varchar', nullable: true })
  oneShotClaimedAt!: string | null;

  @Column({ default: false })
  runOnce!: boolean;

  @Column({ nullable: true })
  idleDuration!: string | null;

  @Column({ nullable: true })
  sourceAgencyId!: string | null;

  @Column({ type: 'varchar', nullable: true })
  packSlug!: string | null;

  @Column({ type: 'varchar', nullable: true })
  packScope!: 'project' | 'user' | null;

  @Column({ type: 'varchar', nullable: true })
  packTriggerSlug!: string | null;

  @Column({ type: 'varchar', nullable: true })
  targetKind!: 'agency' | 'agent' | 'conversation' | 'eval' | null;

  @Column({ type: 'varchar', nullable: true })
  evalAction!: 'run_suite' | 'run_regression_suites' | 'consolidate_signals' | null;

  @Column({ type: 'varchar', nullable: true })
  evalSuiteSlug!: string | null;

  @Column({ type: 'text', nullable: true })
  evalOptionsJson!: string | null;
}
