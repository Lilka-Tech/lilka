import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export type TenantType = 'personal' | 'organization';
export type TenantStatus = 'active' | 'suspended' | 'closed';

@Entity('api_tenant')
export class TenantEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Index({ unique: true }) @Column({ length: 80 }) slug!: string;
  @Column({ length: 120 }) name!: string;
  @Column({ type: 'varchar' }) type!: TenantType;
  @Column({ type: 'varchar', default: 'active' }) status!: TenantStatus;
  @Column({ nullable: true }) personalOwnerId!: string | null;
  @CreateDateColumn() createdAt!: Date;
  @UpdateDateColumn() updatedAt!: Date;
}
