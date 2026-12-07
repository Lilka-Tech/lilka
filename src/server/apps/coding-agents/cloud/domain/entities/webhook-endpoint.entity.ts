import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

@Entity('cloud_webhook_endpoint')
@Index(['tenantId', 'publicId'], { unique: true })
export class WebhookEndpointEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column() tenantId!: string;
  @Column() publicId!: string;
  @Column() deploymentRevisionId!: string;
  @Column({ type: 'uuid', nullable: true }) projectId!: string | null;
  @Column({ type: 'uuid', nullable: true }) agencyId!: string | null;
  @Column({ default: 'generic' }) provider!: string;
  @Column({ default: 'inactive' }) status!: string;
  @Column() secretHash!: string;
  @Column({ nullable: true }) previousSecretHash!: string | null;
  @Column({ nullable: true }) previousSecretExpiresAt!: Date | null;
  @Column({ type: 'simple-json', default: '{}' }) mapping!: Record<string, string>;
  @Column({ type: 'simple-json', nullable: true }) schema!: Record<string, unknown> | null;
  @Column({ type: 'simple-json', nullable: true }) callback!: { url: string; secretRef: string; allowedDomains: string[] } | null;
  @Column({ default: 30 }) retentionDays!: number;
  @Column({ nullable: true }) deletedAt!: Date | null;
  @CreateDateColumn() createdAt!: Date;
  @UpdateDateColumn() updatedAt!: Date;
}
