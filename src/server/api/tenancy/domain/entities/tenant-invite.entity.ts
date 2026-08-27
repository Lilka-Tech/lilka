import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import type { TenantRole } from './tenant-member.entity';

@Entity('api_tenant_invite')
export class TenantInviteEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Index() @Column() tenantId!: string;
  @Column() email!: string;
  @Column({ unique: true }) tokenHash!: string;
  @Column({ type: 'varchar' }) role!: TenantRole;
  @Column() createdById!: string;
  @Column() expiresAt!: Date;
  @Column({ nullable: true }) acceptedAt!: Date | null;
  @Column({ nullable: true }) revokedAt!: Date | null;
  @CreateDateColumn() createdAt!: Date;
}
