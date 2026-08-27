import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
@Entity('billing_quota_reservation')
@Index(['tenantId', 'status', 'expiresAt'])
export class QuotaReservationEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ unique: true }) idempotencyKey!: string;
  @Column() tenantId!: string;
  @Column() resource!: 'cloud_run';
  @Column({ type: 'varchar', default: 'active' }) status!: 'active' | 'released' | 'expired';
  @Column() expiresAt!: Date;
  @Column({ nullable: true }) releasedAt!: Date | null;
  @CreateDateColumn() createdAt!: Date;
}
