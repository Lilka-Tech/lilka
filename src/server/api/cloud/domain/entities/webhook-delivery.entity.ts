import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

@Entity('cloud_webhook_delivery')
@Index(['endpointId', 'idempotencyKey'], { unique: true })
export class WebhookDeliveryEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column() tenantId!: string;
  @Column() endpointId!: string;
  @Column() correlationId!: string;
  @Column() idempotencyKey!: string;
  @Column({ default: 'accepted' }) status!: string;
  @Column({ type: 'simple-json' }) payload!: Record<string, unknown>;
  @Column({ type: 'simple-json', nullable: true }) canonicalInput!: Record<string, unknown> | null;
  @Column({ nullable: true }) runId!: string | null;
  @Column({ nullable: true }) failureCode!: string | null;
  @Column({ default: 1 }) mapperVersion!: number;
  @CreateDateColumn() createdAt!: Date;
  @UpdateDateColumn() updatedAt!: Date;
}
