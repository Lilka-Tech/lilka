import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/**
 * A grant that lets another member of the same tenant consume a secret the grantor owns. Sharing is
 * within a tenant/org (reuses tenancy membership). The share never carries the value — reveal always
 * resolves the plaintext from the vault through the audited reveal path. Uniqueness is per
 * (secretId, granteeUserId) so re-sharing is idempotent.
 */
@Entity('api_secret_share')
@Index(['secretId', 'granteeUserId'], { unique: true })
export class SecretShareEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Index() @Column() secretId!: string;
  /** Tenant the share lives in; sharing is scoped to members of this tenant. */
  @Index() @Column() tenantId!: string;
  @Column() grantorUserId!: string;
  @Index() @Column() granteeUserId!: string;
  @CreateDateColumn() createdAt!: Date;
}
