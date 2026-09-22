import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export type ProjectSecretStatus = 'active' | 'revoked';

/**
 * Scope of a secret:
 * - `project`: bound to a project, shared with all members (Manager-managed).
 * - `user`: personal to a user, global (usable anywhere).
 * - `user_project`: personal to a user within a specific project.
 */
export type SecretScope = 'project' | 'user' | 'user_project';

/**
 * Cloud metadata for a secret. The plaintext value never lives here — only a `vaultRef` pointer
 * into the SecretVaultPort (AD-008, SEC-01). A secret is keyed by `(scope, ownerId, projectId, name)`:
 * - `project` scope: `ownerId` is the project id (also mirrored into `projectId`).
 * - `user` scope: `ownerId` is the user id; `projectId` is empty (global).
 * - `user_project` scope: `ownerId` is the user id; `projectId` is the project (AD-022).
 * Uniqueness is per (scope, ownerId, projectId, name). A non-unique `projectId` index keeps lookups
 * fast. The legacy unique `(projectId, name)` index is intentionally dropped: a `project` row and a
 * `user_project` row can legitimately share the same project + name for different owners.
 */
@Entity('api_project_secret_metadata')
@Index(['projectId'])
@Index(['scope', 'ownerId', 'projectId', 'name'], { unique: true })
export class ProjectSecretMetadataEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ type: 'varchar', default: 'project' }) scope!: SecretScope;
  /** Owner key: project id for `project` scope, user id for `user`/`user_project` scopes. */
  @Column({ default: '' }) ownerId!: string;
  /** Project of the secret: the project id for `project`/`user_project`; empty for global `user`. */
  @Column({ default: '' }) projectId!: string;
  @Column() name!: string;
  @Column() vaultRef!: string;
  @Column({ default: 1 }) version!: number;
  @Column({ type: 'varchar', default: 'active' }) status!: ProjectSecretStatus;
  @CreateDateColumn() createdAt!: Date;
  @UpdateDateColumn() updatedAt!: Date;
}
