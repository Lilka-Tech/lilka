import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

/**
 * Local desktop cache of a project secret. Stores only ciphertext produced by the OS keychain
 * (Electron safeStorage); the plaintext never touches disk (SEC-07). The cloud vault remains the
 * source of truth (AD-008).
 */
@Entity('lilka_local_secret_cache')
@Index(['projectId', 'secretId'], { unique: true })
export class LocalSecretCacheEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column() projectId!: string;
  @Column() secretId!: string;
  @Column() ciphertext!: string;
  @Column({ default: 1 }) version!: number;
  @CreateDateColumn() cachedAt!: Date;
  @UpdateDateColumn() updatedAt!: Date;
}
