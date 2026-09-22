import { randomUUID } from 'node:crypto';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { SecretVaultPort } from '@/server/shared/ports/secret-vault.port';
import { ProjectSecretAuditEventEntity } from '../entities/project-secret-audit-event.entity';
import { ProjectSecretMetadataEntity, type SecretScope } from '../entities/project-secret-metadata.entity';

export type SafeProjectSecretMetadata = Pick<
  ProjectSecretMetadataEntity,
  'id' | 'scope' | 'ownerId' | 'projectId' | 'name' | 'version' | 'status' | 'createdAt' | 'updatedAt'
>;

/** Identifies the owning context of a secret: a project, a global user store, or a user-in-project. */
export interface SecretOwner {
  scope: SecretScope;
  ownerId: string;
  /** Required for `user_project` scope: the project the personal secret is scoped to (AD-022). */
  projectId?: string;
}

/**
 * Orchestrates secret metadata against the cloud SecretVaultPort (source of truth, AD-008).
 * Secrets are keyed by (scope, ownerId): `project` scope keys on the project id, `user` scope on
 * the user id. Enforces that plaintext leaves this service only through explicit reveal/download,
 * and every such access writes an audit event (SEC-04). Revoke removes the vault ref and marks
 * metadata revoked (SEC-02). Read paths never leak vault errors as secret data (SEC-14).
 *
 * The project-scoped methods (`create/list/reveal/revoke/download(projectId, ...)`) are preserved
 * as thin wrappers over the scoped implementation for backward compatibility.
 */
@Injectable()
export class ProjectSecretService {
  constructor(
    private readonly vault: SecretVaultPort,
    @InjectRepository(ProjectSecretMetadataEntity) private readonly metadata: Repository<ProjectSecretMetadataEntity>,
    @InjectRepository(ProjectSecretAuditEventEntity) private readonly audit: Repository<ProjectSecretAuditEventEntity>,
  ) {}

  // --- Scoped API (project or user) ---

  listScoped(owner: SecretOwner): Promise<SafeProjectSecretMetadata[]> {
    return this.metadata.find({
      select: ['id', 'scope', 'ownerId', 'projectId', 'name', 'version', 'status', 'createdAt', 'updatedAt'],
      where: {
        scope: owner.scope,
        ownerId: owner.ownerId,
        projectId: this.rowProjectId(owner),
      },
      order: { name: 'ASC' },
    });
  }

  async createScoped(owner: SecretOwner, actorUserId: string, name: string, plaintext: string): Promise<SafeProjectSecretMetadata> {
    const normalized = this.normalizeName(name);
    if (!plaintext) throw new BadRequestException('Secret value is required');
    if (owner.scope === 'user_project' && !owner.projectId) throw new BadRequestException('A project is required for a project-scoped personal secret');
    const rowProjectId = this.rowProjectId(owner);
    if (
      await this.metadata.existsBy({
        scope: owner.scope,
        ownerId: owner.ownerId,
        projectId: rowProjectId,
        name: normalized,
      })
    )
      throw new BadRequestException('Secret name already exists');
    const secret = this.metadata.create({
      id: randomUUID(),
      scope: owner.scope,
      ownerId: owner.ownerId,
      projectId: rowProjectId,
      name: normalized,
      version: 1,
      status: 'active',
      vaultRef: '',
    });
    secret.vaultRef = await this.vault.put(owner.ownerId, secret.id, secret.version, plaintext);
    try {
      await this.metadata.save(secret);
      await this.record(owner, actorUserId, 'secret.create', secret.id, {
        name: normalized,
        version: 1,
      });
      return this.safe(secret);
    } catch (error) {
      await this.vault.delete(secret.vaultRef);
      throw error;
    }
  }

  async revealScoped(owner: SecretOwner, actorUserId: string, secretId: string): Promise<{ value: string }> {
    const secret = await this.requireScoped(owner, secretId);
    if (secret.status !== 'active') throw new BadRequestException('Secret is not active');
    const value = await this.readVaultValue(secret.vaultRef);
    await this.record(owner, actorUserId, 'secret.reveal', secretId, {
      version: secret.version,
    });
    return { value };
  }

  async downloadScoped(owner: SecretOwner, actorUserId: string, secretId: string): Promise<{ value: string; version: number }> {
    const secret = await this.requireScoped(owner, secretId);
    if (secret.status !== 'active') throw new BadRequestException('Secret is not active');
    const value = await this.readVaultValue(secret.vaultRef);
    await this.record(owner, actorUserId, 'secret.download', secretId, {
      version: secret.version,
    });
    return { value, version: secret.version };
  }

  async revokeScoped(owner: SecretOwner, actorUserId: string, secretId: string): Promise<void> {
    const secret = await this.requireScoped(owner, secretId);
    secret.status = 'revoked';
    await this.metadata.save(secret);
    await this.vault.delete(secret.vaultRef);
    await this.record(owner, actorUserId, 'secret.revoke', secretId, {});
  }

  /** Loads an active secret by id regardless of scope — used to resolve shared-secret reveals. */
  async loadById(secretId: string): Promise<ProjectSecretMetadataEntity | null> {
    return this.metadata.findOneBy({ id: secretId });
  }

  /** Reveals a secret by id for a caller authorized elsewhere (e.g. via a share grant); audited. */
  async revealById(secretId: string, actorUserId: string): Promise<{ value: string }> {
    const secret = await this.metadata.findOneBy({ id: secretId });
    if (!secret) throw new NotFoundException('Secret not found');
    if (secret.status !== 'active') throw new BadRequestException('Secret is not active');
    const value = await this.readVaultValue(secret.vaultRef);
    await this.record({ scope: secret.scope, ownerId: secret.ownerId }, actorUserId, 'secret.reveal', secretId, { version: secret.version, shared: true });
    return { value };
  }

  // --- Project-scoped compatibility wrappers ---

  list(projectId: string): Promise<SafeProjectSecretMetadata[]> {
    return this.listScoped({ scope: 'project', ownerId: projectId });
  }

  create(projectId: string, actorUserId: string, name: string, plaintext: string): Promise<SafeProjectSecretMetadata> {
    return this.createScoped({ scope: 'project', ownerId: projectId }, actorUserId, name, plaintext);
  }

  /** Returns plaintext for an authorized caller and records a reveal audit event (SEC-04). */
  reveal(projectId: string, actorUserId: string, secretId: string): Promise<{ value: string }> {
    return this.revealScoped({ scope: 'project', ownerId: projectId }, actorUserId, secretId);
  }

  /** Desktop pull after link verification (SEC-12); records a download audit event. */
  download(projectId: string, actorUserId: string, secretId: string): Promise<{ value: string; version: number }> {
    return this.downloadScoped({ scope: 'project', ownerId: projectId }, actorUserId, secretId);
  }

  revoke(projectId: string, actorUserId: string, secretId: string): Promise<void> {
    return this.revokeScoped({ scope: 'project', ownerId: projectId }, actorUserId, secretId);
  }

  // --- Internals ---

  /** Reads the vault value, translating vault unavailability into a safe error (SEC-14, no leak). */
  private async readVaultValue(vaultRef: string): Promise<string> {
    try {
      return await this.vault.get(vaultRef);
    } catch {
      throw new NotFoundException('Secret value is currently unavailable');
    }
  }

  private async requireScoped(owner: SecretOwner, secretId: string): Promise<ProjectSecretMetadataEntity> {
    const value = await this.metadata.findOneBy({
      id: secretId,
      scope: owner.scope,
      ownerId: owner.ownerId,
      projectId: this.rowProjectId(owner),
    });
    if (!value) throw new NotFoundException('Secret not found');
    return value;
  }

  /**
   * The `projectId` column value for a given owner:
   * - `project`: the project id (mirrors ownerId).
   * - `user`: empty (global personal secret).
   * - `user_project`: the scoping project.
   */
  private rowProjectId(owner: SecretOwner): string {
    if (owner.scope === 'project') return owner.ownerId;
    if (owner.scope === 'user_project') return owner.projectId ?? '';
    return '';
  }

  private normalizeName(value: string): string {
    const name = value.trim().toUpperCase();
    if (!/^[A-Z][A-Z0-9_]{1,127}$/.test(name)) throw new BadRequestException('Invalid secret name');
    return name;
  }

  private safe(value: ProjectSecretMetadataEntity): SafeProjectSecretMetadata {
    const { id, scope, ownerId, projectId, name, version, status, createdAt, updatedAt } = value;
    return {
      id,
      scope,
      ownerId,
      projectId,
      name,
      version,
      status,
      createdAt,
      updatedAt,
    };
  }

  private async record(
    owner: SecretOwner,
    actorUserId: string,
    action: ProjectSecretAuditEventEntity['action'],
    secretId: string,
    details: Record<string, unknown>,
  ): Promise<void> {
    // SEC-04: every audit event carries actor, secret, action and a timestamp. Stamp it at record
    // time so the guarantee is enforced by the service, not only by the DB @CreateDateColumn.
    await this.audit.save(
      this.audit.create({
        // Retain projectId on the audit row for project scope; user-scope rows carry the ownerId.
        projectId: owner.scope === 'project' ? owner.ownerId : owner.ownerId,
        actorUserId,
        action,
        secretId,
        details: { ...details, scope: owner.scope },
        createdAt: new Date(),
      }),
    );
  }
}
