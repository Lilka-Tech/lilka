import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export type ProjectSecretStatus = 'active' | 'revoked';

/**
 * Cloud metadata for a project-scoped secret. The plaintext value never lives here — only a
 * `vaultRef` pointer into the SecretVaultPort (AD-008, SEC-01). Uniqueness is per project+name.
 */
@Entity('api_project_secret_metadata')
@Index(['projectId', 'name'], { unique: true })
export class ProjectSecretMetadataEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column() projectId!: string;
  @Column() name!: string;
  @Column() vaultRef!: string;
  @Column({ default: 1 }) version!: number;
  @Column({ type: 'varchar', default: 'active' }) status!: ProjectSecretStatus;
  @CreateDateColumn() createdAt!: Date;
  @UpdateDateColumn() updatedAt!: Date;
}
