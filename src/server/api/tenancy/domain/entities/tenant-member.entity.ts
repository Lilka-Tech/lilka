import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

export type TenantRole = 'owner' | 'admin' | 'member' | 'billing' | 'viewer';

@Entity('api_tenant_member')
@Index(['tenantId', 'userId'], { unique: true })
export class TenantMemberEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column() tenantId!: string;
  @Column() userId!: string;
  @Column({ type: 'varchar', default: 'member' }) role!: TenantRole;
  @CreateDateColumn() joinedAt!: Date;
}
