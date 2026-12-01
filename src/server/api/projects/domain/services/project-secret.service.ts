import { randomUUID } from 'node:crypto';
import { BadRequestException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository } from 'typeorm';
import { SecretVaultJournalEntity } from '@/server/api/cloud/domain/entities/secret-vault-journal.entity';
import { SecretVaultJournalService } from '@/server/api/cloud/domain/services/secret-vault-journal.service';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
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
  private readonly logger = new Logger(ProjectSecretService.name);
  constructor(
    private readonly vault: SecretVaultPort,
    @InjectRepository(ProjectSecretMetadataEntity) private readonly metadata: Repository<ProjectSecretMetadataEntity>,
    @InjectRepository(ProjectSecretAuditEventEntity) private readonly audit: Repository<ProjectSecretAuditEventEntity>,
    @Optional() private readonly journal?: SecretVaultJournalService,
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

  async createScoped(owner: SecretOwner, actorUserId: string, name: string, plaintext: string, tenantId?: string): Promise<SafeProjectSecretMetadata> {
    const journal = this.journalForWrite();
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
    if (journal && !tenantId) throw new BadRequestException('Trusted tenant context is required');
    const candidate = journal ? await journal.reserve(tenantId!, secret.id, 'managed') : null;
    if (!candidate) secret.vaultRef = await this.vault.put(owner.ownerId, secret.id, secret.version, plaintext);
    try {
      return await this.transaction(async (manager) => {
        try {
          if (candidate) secret.vaultRef = await journal!.write(manager, candidate, plaintext);
          await manager.getRepository(ProjectSecretMetadataEntity).save(secret);
          await this.record(owner, actorUserId, 'secret.create', secret.id, { name: normalized, version: 1 }, manager);
          return this.safe(secret);
        } catch (error) {
          // Only a definite callback rollback authorizes direct compensation.
          // An ambiguous COMMIT must never delete a possibly active value.
          if (!candidate) await this.cleanup(secret.vaultRef);
          throw error;
        }
      });
    } catch (error) {
      if (candidate) await journal!.reconcileOne(candidate.id).catch(() => undefined);
      throw error;
    }
  }

  async revealScoped(owner: SecretOwner, actorUserId: string, secretId: string): Promise<{ value: string }> {
    const { value } = await this.readScoped(owner, actorUserId, secretId, 'secret.reveal');
    return { value };
  }

  async downloadScoped(owner: SecretOwner, actorUserId: string, secretId: string): Promise<{ value: string; version: number }> {
    return this.readScoped(owner, actorUserId, secretId, 'secret.download');
  }

  async revokeScoped(owner: SecretOwner, actorUserId: string, secretId: string, tenantId?: string): Promise<void> {
    const journal = this.journalForWrite();
    if (journal && !tenantId) throw new BadRequestException('Trusted tenant context is required');
    const retired = await this.transaction(async (manager) => {
      const repository = manager.getRepository(ProjectSecretMetadataEntity);
      const secret = await repository.findOne({
        where: { id: secretId, scope: owner.scope, ownerId: owner.ownerId, projectId: this.rowProjectId(owner) },
        ...(manager.connection.options.type === 'postgres' ? { lock: { mode: 'pessimistic_write' as const } } : {}),
      });
      if (!secret) throw new NotFoundException('Secret not found');
      if (secret.status !== 'revoked') {
        secret.status = 'revoked';
        await repository.save(secret);
        await this.record(owner, actorUserId, 'secret.revoke', secretId, {}, manager);
      }
      const existingIntent = journal ? await manager.getRepository(SecretVaultJournalEntity).findOneBy({ secretId, vaultRef: secret.vaultRef }) : null;
      // Personal secrets are global to their owner; selecting another tenant
      // does not change the original candidate's retirement authority.
      const retirementTenant = existingIntent?.storageId?.startsWith('managed-candidate_') ? existingIntent.tenantId : tenantId!;
      const intent = journal ? await journal.retire(manager, retirementTenant, secretId, secret.vaultRef) : null;
      return { intent, reference: secret.vaultRef };
    });
    if (retired.intent) await journal!.reconcileOne(retired.intent).catch(() => undefined);
    else await this.cleanup(retired.reference);
  }

  /** Loads an active secret by id regardless of scope — used to resolve shared-secret reveals. */
  loadById(secretId: string): Promise<ProjectSecretMetadataEntity | null> {
    return this.metadata.findOneBy({ id: secretId });
  }

  /** Reveals a secret by id for a caller authorized elsewhere (e.g. via a share grant); audited. */
  async revealById(secretId: string, actorUserId: string): Promise<{ value: string }> {
    return this.transaction(async (manager) => {
      const secret = await manager.getRepository(ProjectSecretMetadataEntity).findOne({ where: { id: secretId }, ...this.readLock(manager) });
      if (!secret) throw new NotFoundException('Secret not found');
      if (secret.status !== 'active') throw new BadRequestException('Secret is not active');
      const value = await this.readVaultValue(secret.vaultRef);
      await this.record(
        { scope: secret.scope, ownerId: secret.ownerId },
        actorUserId,
        'secret.reveal',
        secretId,
        { version: secret.version, shared: true },
        manager,
      );
      return { value };
    });
  }

  // --- Project-scoped compatibility wrappers ---

  list(projectId: string): Promise<SafeProjectSecretMetadata[]> {
    return this.listScoped({ scope: 'project', ownerId: projectId });
  }

  create(projectId: string, actorUserId: string, name: string, plaintext: string, tenantId?: string): Promise<SafeProjectSecretMetadata> {
    return this.createScoped({ scope: 'project', ownerId: projectId }, actorUserId, name, plaintext, tenantId);
  }

  /** Returns plaintext for an authorized caller and records a reveal audit event (SEC-04). */
  reveal(projectId: string, actorUserId: string, secretId: string): Promise<{ value: string }> {
    return this.revealScoped({ scope: 'project', ownerId: projectId }, actorUserId, secretId);
  }

  /** Desktop pull after link verification (SEC-12); records a download audit event. */
  download(projectId: string, actorUserId: string, secretId: string): Promise<{ value: string; version: number }> {
    return this.downloadScoped({ scope: 'project', ownerId: projectId }, actorUserId, secretId);
  }

  revoke(projectId: string, actorUserId: string, secretId: string, tenantId?: string): Promise<void> {
    return this.revokeScoped({ scope: 'project', ownerId: projectId }, actorUserId, secretId, tenantId);
  }

  // --- Internals ---
  private journalForWrite(): SecretVaultJournalService | undefined {
    if (this.metadata.manager.connection.options.type !== 'postgres') return undefined;
    if (!this.journal) throw new BadRequestException('Persistent vault journal is unavailable');
    return this.journal;
  }
  private transaction<T>(work: (manager: EntityManager) => Promise<T>): Promise<T> {
    const manager = this.metadata.manager;
    return manager.connection.options.type === 'postgres' ? manager.transaction(work) : runSerializedTransaction(manager.connection, work);
  }

  private async cleanup(reference: string): Promise<void> {
    try {
      await this.vault.delete(reference);
    } catch {
      this.logger.warn('Managed secret cleanup deferred; metadata remains authoritative');
    }
  }

  private readLock(manager: EntityManager) {
    return manager.connection.options.type === 'postgres' ? { lock: { mode: 'pessimistic_read' as const } } : {};
  }

  private readScoped(owner: SecretOwner, actorUserId: string, secretId: string, action: 'secret.reveal' | 'secret.download') {
    return this.transaction(async (manager) => {
      const secret = await manager
        .getRepository(ProjectSecretMetadataEntity)
        .findOne({ where: { id: secretId, scope: owner.scope, ownerId: owner.ownerId, projectId: this.rowProjectId(owner) }, ...this.readLock(manager) });
      if (!secret) throw new NotFoundException('Secret not found');
      if (secret.status !== 'active') throw new BadRequestException('Secret is not active');
      const value = await this.readVaultValue(secret.vaultRef);
      await this.record(owner, actorUserId, action, secretId, { version: secret.version }, manager);
      return { value, version: secret.version };
    });
  }

  /** Reads the vault value, translating vault unavailability into a safe error (SEC-14, no leak). */
  private async readVaultValue(vaultRef: string): Promise<string> {
    try {
      return await this.vault.get(vaultRef);
    } catch {
      throw new NotFoundException('Secret value is currently unavailable');
    }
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
    manager?: EntityManager,
  ): Promise<void> {
    // SEC-04: every audit event carries actor, secret, action and a timestamp. Stamp it at record
    // time so the guarantee is enforced by the service, not only by the DB @CreateDateColumn.
    const audit = manager ? manager.getRepository(ProjectSecretAuditEventEntity) : this.audit;
    await audit.save(
      audit.create({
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
