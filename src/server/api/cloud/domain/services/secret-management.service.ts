import { randomUUID } from 'node:crypto';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CloudAuditEventEntity } from '../entities/operations.entity';
import { SecretBindingEntity, SecretMetadataEntity } from '../entities/secret-metadata.entity';
import { SecretVaultPort } from './secret-vault.service';

export type SafeSecretMetadata = Pick<SecretMetadataEntity, 'id' | 'tenantId' | 'name' | 'version' | 'status' | 'createdAt' | 'updatedAt'>;

@Injectable()
export class SecretManagementService {
  constructor(
    private readonly vault: SecretVaultPort,
    @InjectRepository(SecretMetadataEntity) private readonly metadata: Repository<SecretMetadataEntity>,
    @InjectRepository(SecretBindingEntity) private readonly bindings: Repository<SecretBindingEntity>,
    @InjectRepository(CloudAuditEventEntity) private readonly audit: Repository<CloudAuditEventEntity>,
  ) {}

  list(tenantId: string): Promise<SafeSecretMetadata[]> {
    return this.metadata.find({
      select: ['id', 'tenantId', 'name', 'version', 'status', 'createdAt', 'updatedAt'],
      where: { tenantId },
      order: { name: 'ASC' },
    });
  }

  async create(tenantId: string, actorId: string, name: string, plaintext: string): Promise<SafeSecretMetadata> {
    const normalized = this.name(name);
    if (!plaintext) throw new BadRequestException('Secret value is required');
    if (await this.metadata.existsBy({ tenantId, name: normalized })) throw new BadRequestException('Secret name already exists');
    const secret = this.metadata.create({ id: randomUUID(), tenantId, name: normalized, version: 1, status: 'active', vaultRef: '' });
    secret.vaultRef = await this.vault.put(tenantId, secret.id, secret.version, plaintext);
    try {
      await this.metadata.save(secret);
      await this.record(tenantId, actorId, 'secret.created', { secretId: secret.id, name: normalized, version: 1 });
      return this.safe(secret);
    } catch (error) {
      await this.vault.delete(secret.vaultRef);
      throw error;
    }
  }

  async rotate(tenantId: string, actorId: string, secretId: string, plaintext: string): Promise<SafeSecretMetadata> {
    const secret = await this.require(tenantId, secretId);
    if (secret.status !== 'active') throw new BadRequestException('Secret is not active');
    const previousRef = secret.vaultRef;
    const nextVersion = secret.version + 1;
    const nextRef = await this.vault.put(tenantId, secret.id, nextVersion, plaintext);
    secret.version = nextVersion;
    secret.vaultRef = nextRef;
    try {
      await this.metadata.save(secret);
      await this.record(tenantId, actorId, 'secret.rotated', { secretId, version: nextVersion });
      await this.vault.delete(previousRef);
      return this.safe(secret);
    } catch (error) {
      await this.vault.delete(nextRef);
      throw error;
    }
  }

  async revoke(tenantId: string, actorId: string, secretId: string): Promise<void> {
    const secret = await this.require(tenantId, secretId);
    secret.status = 'revoked';
    await this.metadata.save(secret);
    await this.vault.delete(secret.vaultRef);
    await this.record(tenantId, actorId, 'secret.revoked', { secretId });
  }

  async resolveBindings(tenantId: string, deploymentRevisionId: string, declaredNames: string[]): Promise<Record<string, string>> {
    const rows = await this.bindings.find({ where: { tenantId, deploymentRevisionId } });
    const result: Record<string, string> = {};
    for (const name of declaredNames) {
      const binding = rows.find((item) => item.logicalName === name);
      if (!binding) throw new BadRequestException(`Missing required secret binding: ${name}`);
      const secret = await this.require(tenantId, binding.secretMetadataId);
      if (secret.status !== 'active') throw new BadRequestException(`Secret binding is unavailable: ${name}`);
      result[name] = await this.vault.get(secret.vaultRef);
    }
    return result;
  }

  private async require(tenantId: string, id: string) {
    const value = await this.metadata.findOneBy({ id, tenantId });
    if (!value) throw new NotFoundException('Secret not found');
    return value;
  }
  private name(value: string) {
    const name = value.trim().toUpperCase();
    if (!/^[A-Z][A-Z0-9_]{1,127}$/.test(name)) throw new BadRequestException('Invalid secret name');
    return name;
  }
  private safe(value: SecretMetadataEntity): SafeSecretMetadata {
    const { id, tenantId, name, version, status, createdAt, updatedAt } = value;
    return { id, tenantId, name, version, status, createdAt, updatedAt };
  }
  private async record(tenantId: string, actorId: string, action: string, details: Record<string, unknown>) {
    await this.audit.save(this.audit.create({ tenantId, correlationId: randomUUID(), actorId, action, details }));
  }
}
