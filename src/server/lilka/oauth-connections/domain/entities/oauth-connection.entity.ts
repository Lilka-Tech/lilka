import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export type OAuthConnectionStatus = 'connected' | 'expired' | 'requires_reauth' | 'subscription_unavailable' | 'runtime_error';
export type OAuthCredentialSource = 'encrypted_tokens' | 'official_local_runtime';

@Entity()
export class OAuthConnectionEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar' })
  providerName!: string;

  @Column({ type: 'varchar', nullable: true })
  accessToken?: string;

  @Column({ type: 'varchar', nullable: true })
  refreshToken?: string;

  @Column({ type: 'varchar', default: 'encrypted_tokens' })
  credentialSource!: OAuthCredentialSource;

  @Column({ type: 'varchar', nullable: true })
  idToken?: string;

  @Column({ type: 'varchar', nullable: true })
  accountId?: string;

  @Column({ type: 'datetime', nullable: true })
  tokenExpiresAt?: Date;

  @Column({ type: 'varchar', nullable: true })
  userEmail?: string;

  @Column({ type: 'varchar', nullable: true })
  userName?: string;

  @Column({ type: 'varchar', nullable: true })
  label?: string | null;

  @Column({ type: 'boolean', default: false })
  isDefault!: boolean;

  @Column({ type: 'varchar', nullable: true })
  accountPlan?: string | null;

  @Column({ type: 'varchar', default: 'connected' })
  status!: OAuthConnectionStatus;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
