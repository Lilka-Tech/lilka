import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

/** Metadata for a secret stored locally on this device (values live in the encrypted cache). */
@Entity('lilka_local_secret_vault')
@Index(['cacheKey', 'name'], { unique: true })
export class LocalSecretVaultEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  /** Namespaces the secret (user / user_project scopes). */
  @Column() cacheKey!: string;
  @Column() name!: string;
  @CreateDateColumn() createdAt!: Date;
  @UpdateDateColumn() updatedAt!: Date;
}
