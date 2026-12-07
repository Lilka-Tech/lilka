import { randomUUID } from 'node:crypto';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type EntityManager, Repository } from 'typeorm';
import { SecretVaultPort } from '@/server/api/shared/secrets/secret-vault.service';
import { SecretVaultJournalService } from '@/server/api/shared/secrets/secret-vault-journal.service';
import { CloudAuditEventEntity } from '../entities/operations.entity';
import { SecretBindingEntity, SecretMetadataEntity } from '../entities/secret-metadata.entity';

export type SafeSecretMetadata = Pick<SecretMetadataEntity, 'id' | 'tenantId' | 'name' | 'version' | 'status' | 'createdAt' | 'updatedAt'>;

@Injectable()
export class SecretManagementService {
  constructor(
    private readonly vault: SecretVaultPort,
    @InjectRepository(SecretMetadataEntity) private readonly metadata: Repository<SecretMetadataEntity>,
    @InjectRepository(SecretBindingEntity) private readonly bindings: Repository<SecretBindingEntity>,
    @InjectRepository(CloudAuditEventEntity) private readonly audit: Repository<CloudAuditEventEntity>,
    private readonly journal: SecretVaultJournalService,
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
    this.assertValue(plaintext);
    const secret = this.metadata.create({ id: randomUUID(), tenantId, name: normalized, version: 1, status: 'active', vaultRef: '' });
    const candidate = await this.journal.reserve(tenantId, secret.id);
    try {
      return await this.metadata.manager.transaction(async (manager) => {
        const metadata = manager.getRepository(SecretMetadataEntity);
        if (await metadata.existsBy({ tenantId, name: normalized })) throw new BadRequestException('Secret name already exists');
        secret.vaultRef = await this.journal.write(manager, candidate, plaintext);
        await metadata.save(secret);
        await this.record(tenantId, actorId, 'secret.created', { secretId: secret.id, name: normalized, version: 1 }, manager);
        return this.safe(secret);
      });
    } finally {
      // A failed COMMIT is resolved by authoritative reads, never blind deletion.
      // If the DB is unavailable, the durable intent is retried by maintenance.
      await this.journal.reconcileOne(candidate.id).catch(() => undefined);
    }
  }

  async rotate(tenantId: string, actorId: string, secretId: string, plaintext: string): Promise<SafeSecretMetadata> {
    this.assertValue(plaintext);
    await this.require(tenantId, secretId);
    const candidate = await this.journal.reserve(tenantId, secretId);
    let retirementId: string | undefined;
    try {
      return await this.metadata.manager.transaction(async (manager) => {
        const metadata = manager.getRepository(SecretMetadataEntity);
        const secret = await metadata.findOne({ where: { id: secretId, tenantId }, lock: { mode: 'pessimistic_write' } });
        if (!secret) throw new NotFoundException('Secret not found');
        if (secret.status !== 'active') throw new BadRequestException('Secret is not active');
        const previousRef = secret.vaultRef;
        secret.vaultRef = await this.journal.write(manager, candidate, plaintext);
        secret.version++;
        await metadata.save(secret);
        retirementId = await this.journal.retire(manager, tenantId, secretId, previousRef);
        await this.record(tenantId, actorId, 'secret.rotated', { secretId, version: secret.version }, manager);
        return this.safe(secret);
      });
    } finally {
      await this.journal.reconcileOne(candidate.id).catch(() => undefined);
      // Old-reference retirement is durable; maintenance retries deletion.
      if (retirementId) await this.journal.reconcileOne(retirementId).catch(() => undefined);
    }
  }

  async revoke(tenantId: string, actorId: string, secretId: string): Promise<void> {
    const retirementId = await this.metadata.manager.transaction(async (manager) => {
      const metadata = manager.getRepository(SecretMetadataEntity);
      const secret = await metadata.findOne({ where: { id: secretId, tenantId }, lock: { mode: 'pessimistic_write' } });
      if (!secret) throw new NotFoundException('Secret not found');
      secret.status = 'revoked';
      await metadata.save(secret);
      const retirementId = await this.journal.retire(manager, tenantId, secretId, secret.vaultRef);
      await this.record(tenantId, actorId, 'secret.revoked', { secretId }, manager);
      return retirementId;
    });
    await this.journal.reconcileOne(retirementId).catch(() => undefined);
  }

  private assertValue(value: string) {
    if (typeof value !== 'string' || !value.length || value.length > 100_000) throw new BadRequestException('Invalid secret value');
  }

  async resolveBindings(tenantId: string, deploymentRevisionId: string, declaredNames: string[]): Promise<Record<string, string>> {
    return this.metadata.manager.transaction(async (manager) => {
      const rows = await manager.getRepository(SecretBindingEntity).find({ where: { tenantId, deploymentRevisionId } });
      const result: Record<string, string> = {};
      for (const name of [...new Set(declaredNames)].sort()) {
        const binding = rows.find((item) => item.logicalName === name);
        if (!binding) throw new BadRequestException(`Missing required secret binding: ${name}`);
        // Hold a shared read lock until decryption finishes; rotate/revoke cannot
        // retire the reference between metadata authorization and vault.get.
        const secret = await manager
          .getRepository(SecretMetadataEntity)
          .findOne({ where: { id: binding.secretMetadataId, tenantId }, lock: { mode: 'pessimistic_read' } });
        if (!secret) throw new NotFoundException('Secret not found');
        if (secret.status !== 'active') throw new BadRequestException(`Secret binding is unavailable: ${name}`);
        result[name] = await this.vault.get(secret.vaultRef);
      }
      return result;
    });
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
  private async record(tenantId: string, actorId: string, action: string, details: Record<string, unknown>, manager: EntityManager) {
    const audit = manager.getRepository(CloudAuditEventEntity);
    await audit.save(audit.create({ tenantId, correlationId: randomUUID(), actorId, action, details }));
  }
}
