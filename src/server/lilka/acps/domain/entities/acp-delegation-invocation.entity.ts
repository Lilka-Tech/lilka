import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
/** Local execution receipts, never portable configuration or provider credentials. */
@Entity('acp_delegation_invocation')
@Index('IDX_acp_delegation_run_budget', ['projectId', 'principalId', 'runId', 'callerId'])
export class AcpDelegationInvocationEntity {
  @PrimaryColumn('varchar') id!: string;
  @Column('varchar') projectId!: string;
  @ManyToOne(() => ProjectEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'projectId' })
  project!: ProjectEntity;
  @Column('varchar') principalId!: string;
  @Column('varchar') runId!: string;
  @Column('varchar') callerId!: string;
  @Column('simple-json') targets!: string[];
  @Column('varchar') inputHash!: string;
  @Column('varchar') state!: 'running' | 'completed' | 'failed' | 'cancelled' | 'reconciled';
  @Column('simple-json', { nullable: true }) resolutionAudit!: Record<string, unknown> | null;
  @Column('simple-json', { default: '[]' }) attemptHistory!: Array<Record<string, unknown>>;
  @Column('text', { nullable: true }) result!: string | null;
  @Column('datetime', { default: () => 'CURRENT_TIMESTAMP' }) createdAt!: Date;
}
