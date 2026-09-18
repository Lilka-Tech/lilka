import { randomUUID } from 'node:crypto';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { SecretVaultPort } from '@/server/api/cloud/domain/services/secret-vault.service';
import { ProjectSecretAuditEventEntity } from '../entities/project-secret-audit-event.entity';
import { ProjectSecretMetadataEntity } from '../entities/project-secret-metadata.entity';

export type SafeProjectSecretMetadata = Pick<ProjectSecretMetadataEntity, 'id' | 'projectId' | 'name' | 'version' | 'status' | 'createdAt' | 'updatedAt'>;

/**
 * Orchestrates project secret metadata against the cloud SecretVaultPort (source of truth, AD-008).
 * Enforces that plaintext leaves this service only through explicit reveal/download, and every such
 * access writes an audit event (SEC-04). Revoke removes the vault ref and marks metadata revoked
 * (SEC-02). Read paths never leak vault errors as secret data (SEC-14).
 */
@Injectable()
export class ProjectSecretService {
  constructor(
    private readonly vault: SecretVaultPort,
    @InjectRepository(ProjectSecretMetadataEntity) private readonly metadata: Repository<ProjectSecretMetadataEntity>,
    @InjectRepository(ProjectSecretAuditEventEntity) private readonly audit: Repository<ProjectSecretAuditEventEntity>,
  ) {}

  list(projectId: string): Promise<SafeProjectSecretMetadata[]> {
    return this.metadata.find({
      select: ['id', 'projectId', 'name', 'version', 'status', 'createdAt', 'updatedAt'],
      where: { projectId },
      order: { name: 'ASC' },
    });
  }

  async create(projectId: string, actorUserId: string, name: string, plaintext: string): Promise<SafeProjectSecretMetadata> {
    const normalized = this.normalizeName(name);
    if (!plaintext) throw new BadRequestException('Secret value is required');
    if (await this.metadata.existsBy({ projectId, name: normalized })) throw new BadRequestException('Secret name already exists');
    const secret = this.metadata.create({ id: randomUUID(), projectId, name: normalized, version: 1, status: 'active', vaultRef: '' });
    secret.vaultRef = await this.vault.put(projectId, secret.id, secret.version, plaintext);
    try {
      await this.metadata.save(secret);
      await this.record(projectId, actorUserId, 'secret.create', secret.id, { name: normalized, version: 1 });
      return this.safe(secret);
    } catch (error) {
      await this.vault.delete(secret.vaultRef);
      throw error;
    }
  }

  /** Returns plaintext for an authorized caller and records a reveal audit event (SEC-04). */
  async reveal(projectId: string, actorUserId: string, secretId: string): Promise<{ value: string }> {
    const secret = await this.require(projectId, secretId);
    if (secret.status !== 'active') throw new BadRequestException('Secret is not active');
    const value = await this.readVaultValue(secret.vaultRef);
    await this.record(projectId, actorUserId, 'secret.reveal', secretId, { version: secret.version });
    return { value };
  }

  /** Desktop pull after link verification (SEC-12); records a download audit event. */
  async download(projectId: string, actorUserId: string, secretId: string): Promise<{ value: string; version: number }> {
    const secret = await this.require(projectId, secretId);
    if (secret.status !== 'active') throw new BadRequestException('Secret is not active');
    const value = await this.readVaultValue(secret.vaultRef);
    await this.record(projectId, actorUserId, 'secret.download', secretId, { version: secret.version });
    return { value, version: secret.version };
  }

  async revoke(projectId: string, actorUserId: string, secretId: string): Promise<void> {
    const secret = await this.require(projectId, secretId);
    secret.status = 'revoked';
    await this.metadata.save(secret);
    await this.vault.delete(secret.vaultRef);
    await this.record(projectId, actorUserId, 'secret.revoke', secretId, {});
  }

  /** Reads the vault value, translating vault unavailability into a safe error (SEC-14, no leak). */
  private async readVaultValue(vaultRef: string): Promise<string> {
    try {
      return await this.vault.get(vaultRef);
    } catch {
      throw new NotFoundException('Secret value is currently unavailable');
    }
  }

  private async require(projectId: string, secretId: string): Promise<ProjectSecretMetadataEntity> {
    const value = await this.metadata.findOneBy({ id: secretId, projectId });
    if (!value) throw new NotFoundException('Secret not found');
    return value;
  }

  private normalizeName(value: string): string {
    const name = value.trim().toUpperCase();
    if (!/^[A-Z][A-Z0-9_]{1,127}$/.test(name)) throw new BadRequestException('Invalid secret name');
    return name;
  }

  private safe(value: ProjectSecretMetadataEntity): SafeProjectSecretMetadata {
    const { id, projectId, name, version, status, createdAt, updatedAt } = value;
    return { id, projectId, name, version, status, createdAt, updatedAt };
  }

  private async record(
    projectId: string,
    actorUserId: string,
    action: ProjectSecretAuditEventEntity['action'],
    secretId: string,
    details: Record<string, unknown>,
  ): Promise<void> {
    // SEC-04: every audit event carries actor, secret, action and a timestamp. Stamp it at record
    // time so the guarantee is enforced by the service, not only by the DB @CreateDateColumn.
    await this.audit.save(this.audit.create({ projectId, actorUserId, action, secretId, details, createdAt: new Date() }));
  }
}
