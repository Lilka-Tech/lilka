import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';
import { AutoApplyEvalPolicy } from '@/server/shared/enums/evals/auto-apply-eval-policy.enum';

@Entity()
export class NotificationPreferencesEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ default: true })
  taskCompleted!: boolean;

  @Column({ default: true })
  taskFailed!: boolean;

  @Column({ default: true })
  triggerFailed!: boolean;

  @Column({ default: true })
  agentMessage!: boolean;

  @Column({ default: true })
  conversationReply!: boolean;

  @Column({ default: true })
  needsAttention!: boolean;

  @Column({ default: true })
  evalProposal!: boolean;

  @Column({ type: 'varchar', default: AutoApplyEvalPolicy.OFF })
  autoApplyEvalPolicy!: AutoApplyEvalPolicy;

  @Column({ default: true })
  agencyCompleted!: boolean;

  @Column({ default: true })
  agencyFailed!: boolean;

  @Column({ default: true })
  taskReportReady!: boolean;
}
