import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

export type ProjectSecretAuditAction = 'secret.create' | 'secret.reveal' | 'secret.revoke' | 'secret.download';

/**
 * Audit trail for project-scoped secret operations. Mirrors TenantAuditEventEntity. Records who
 * did what and when — never the secret value itself (SEC-04, SEC-05).
 */
@Entity('api_project_secret_audit_event')
export class ProjectSecretAuditEventEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Index() @Column() projectId!: string;
  @Column() actorUserId!: string;
  @Column({ type: 'varchar' }) action!: ProjectSecretAuditAction;
  @Column() secretId!: string;
  @Column({ type: 'simple-json', nullable: true }) details!: Record<string, unknown> | null;
  @CreateDateColumn() createdAt!: Date;
}
