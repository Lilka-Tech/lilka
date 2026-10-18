import { Column, CreateDateColumn, Entity, Index, PrimaryColumn, UpdateDateColumn } from 'typeorm';

/** Explicitly journaled cloud/managed immutable references only. Never stores plaintext or enumerates a shared vault. */
@Entity('cloud_secret_vault_journal')
@Index(['vaultRef'], { unique: true })
@Index(['checkedAt', 'createdAt'])
export class SecretVaultJournalEntity {
  @PrimaryColumn('uuid') id!: string;
  @Column() tenantId!: string;
  @Column() secretId!: string;
  @Column({ nullable: true }) storageId!: string | null;
  @Column() vaultRef!: string;
  @Column() state!: 'reserved' | 'promoted' | 'retired';
  @Column({ default: 0 }) cleanupAttempts!: number;
  @Column({ nullable: true }) checkedAt!: Date | null;
  @Column({ nullable: true }) errorCode!: string | null;
  @CreateDateColumn() createdAt!: Date;
  @UpdateDateColumn() updatedAt!: Date;
}
