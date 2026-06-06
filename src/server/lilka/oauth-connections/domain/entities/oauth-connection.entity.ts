import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export type OAuthConnectionStatus = 'connected' | 'expired' | 'requires_reauth';

@Entity()
export class OAuthConnectionEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar' })
  providerName!: string;

  @Column({ type: 'varchar' })
  accessToken!: string;

  @Column({ type: 'varchar' })
  refreshToken!: string;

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

  @Column({ type: 'varchar', default: 'connected' })
  status!: OAuthConnectionStatus;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
