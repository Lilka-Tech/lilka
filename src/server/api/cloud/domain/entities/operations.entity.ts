import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

@Entity('cloud_audit_event')
@Index(['tenantId', 'correlationId'])
export class CloudAuditEventEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ nullable: true }) tenantId!: string | null;
  @Column() correlationId!: string;
  @Column() action!: string;
  @Column() actorId!: string;
  @Column({ type: 'simple-json', default: '{}' }) details!: Record<string, unknown>;
  @CreateDateColumn() createdAt!: Date;
}

@Entity('cloud_kill_switch')
@Index(['scopeType', 'scopeId'], { unique: true })
export class CloudKillSwitchEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column() scopeType!: string;
  @Column() scopeId!: string;
  @Column() reason!: string;
  @Column() actorId!: string;
  @Column({ nullable: true }) ticket!: string | null;
  @Column({ nullable: true }) expiresAt!: Date | null;
  @Column({ nullable: true }) liftedAt!: Date | null;
  @CreateDateColumn() createdAt!: Date;
}

@Entity('cloud_dead_letter')
@Index(['stage', 'sourceId'], { unique: true })
export class CloudDeadLetterEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column() tenantId!: string;
  @Column() stage!: string;
  @Column() sourceId!: string;
  @Column() reasonCode!: string;
  @Column({ type: 'simple-json' }) envelope!: Record<string, unknown>;
  @Column({ default: 'pending' }) status!: string;
  @Column({ default: 0 }) replayCount!: number;
  @Column({ nullable: true }) dispositionReason!: string | null;
  @CreateDateColumn() createdAt!: Date;
}

@Entity('cloud_callback_delivery')
@Index(['runId', 'targetUrl'], { unique: true })
export class CloudCallbackDeliveryEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column() tenantId!: string;
  @Column() runId!: string;
  @Column({ nullable: true }) endpointId!: string | null;
  @Column() targetUrl!: string;
  @Column({ default: 'pending' }) status!: string;
  @Column({ default: 0 }) attempts!: number;
  @Column() availableAt!: Date;
  @Column({ nullable: true }) lastStatusCode!: number | null;
  @Column({ nullable: true }) lastErrorCode!: string | null;
  @Column({ nullable: true }) leaseOwner!: string | null;
  @Column({ nullable: true }) leaseExpiresAt!: Date | null;
  @Column({ nullable: true }) deliveredAt!: Date | null;
  @CreateDateColumn() createdAt!: Date;
  @UpdateDateColumn() updatedAt!: Date;
}
