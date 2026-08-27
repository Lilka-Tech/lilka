import { Column, type ColumnOptions, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

const API_USES_POSTGRES = /^postgres(?:ql)?:\/\//.test(process.env.DATABASE_URL ?? '');
const JSON_ARRAY_COLUMN: ColumnOptions = API_USES_POSTGRES ? { type: 'jsonb' } : { type: 'simple-json' };
const NULLABLE_TIMESTAMP_COLUMN: ColumnOptions = { type: API_USES_POSTGRES ? 'timestamptz' : 'datetime', nullable: true };
@Entity('tenant_api_key')
@Index(['tenantId', 'prefix'])
export class TenantApiKeyEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') tenantId!: string;
  @Column() name!: string;
  @Column() prefix!: string;
  @Column() secretHash!: string;
  @Column(JSON_ARRAY_COLUMN) scopes!: string[];
  @Column(NULLABLE_TIMESTAMP_COLUMN) expiresAt!: Date | null;
  @Column(NULLABLE_TIMESTAMP_COLUMN) revokedAt!: Date | null;
  @Column(NULLABLE_TIMESTAMP_COLUMN) lastUsedAt!: Date | null;
  @CreateDateColumn() createdAt!: Date;
}
