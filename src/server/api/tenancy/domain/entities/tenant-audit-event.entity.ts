import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity('api_tenant_audit_event')
export class TenantAuditEventEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Index() @Column() tenantId!: string;
  @Column() actorUserId!: string;
  @Column() action!: string;
  @Column({ type: 'simple-json', nullable: true }) details!: Record<string, unknown> | null;
  @CreateDateColumn() createdAt!: Date;
}
