import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity('billing_usage_meter_export')
export class UsageMeterExportEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Index({ unique: true }) @Column() usageEventId!: string;
  @Column() providerEventId!: string;
  @Column({ default: 'exported' }) status!: 'exported' | 'failed';
  @Column({ type: 'text', nullable: true }) error!: string | null;
  @CreateDateColumn() createdAt!: Date;
}
