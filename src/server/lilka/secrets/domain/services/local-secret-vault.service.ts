import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { GetOrCreateDefaultUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/get-or-create-default-user-settings.use-case';
import { runSerializedRepositoryWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { LocalSecretVaultEntity } from '../entities/local-secret-vault.entity';
import { LocalSecretCacheService, SafeStorageUnavailableError } from './local-secret-cache.service';

export type LocalSecretMeta = { id: string; name: string };

/** Local credentials remain usable without a managed-cloud subscription or transport. */
@Injectable()
export class LocalSecretVaultService {
  constructor(
    private readonly cache: LocalSecretCacheService,
    @InjectRepository(LocalSecretVaultEntity) private readonly vault: Repository<LocalSecretVaultEntity>,
    private readonly getUserSettings: GetOrCreateDefaultUserSettingsUseCase,
  ) {}

  async resolvePrincipalId(): Promise<string> {
    const settings = await this.getUserSettings.execute();
    return settings.activeAccountId ?? settings.id;
  }

  userProjectCacheKey(principalId: string, projectId: string): string {
    return LocalSecretCacheService.userProjectKey(principalId, projectId);
  }

  async listUserProjectSecrets(principalId: string, projectId: string): Promise<LocalSecretMeta[]> {
    const rows = await this.vault.find({
      where: { cacheKey: this.userProjectCacheKey(principalId, projectId) },
      order: { name: 'ASC' },
      select: { id: true, name: true },
    });
    return rows;
  }

  async createUserProjectSecret(principalId: string, projectId: string, name: string, value: string): Promise<LocalSecretMeta> {
    return this.create(this.userProjectCacheKey(principalId, projectId), name, value);
  }

  async upsertUserProjectSecret(principalId: string, projectId: string, name: string, value: string): Promise<LocalSecretMeta> {
    const cacheKey = this.userProjectCacheKey(principalId, projectId);
    const existing = await this.vault.findOneBy({ cacheKey, name });
    if (!existing) return this.create(cacheKey, name, value);
    await this.cache.store(cacheKey, existing.id, value);
    return { id: existing.id, name: existing.name };
  }

  async revokeUserProjectSecret(principalId: string, projectId: string, secretId: string): Promise<void> {
    await this.revoke(this.userProjectCacheKey(principalId, projectId), secretId);
  }

  async revealUserProjectSecret(principalId: string, projectId: string, secretId: string): Promise<string> {
    return this.reveal(this.userProjectCacheKey(principalId, projectId), secretId);
  }

  async resolveUserProjectByName(principalId: string, projectId: string, name: string): Promise<string | null> {
    const row = await this.vault.findOneBy({ cacheKey: this.userProjectCacheKey(principalId, projectId), name });
    if (!row) return null;
    return this.readValue(row.cacheKey, row.id);
  }

  private async create(cacheKey: string, name: string, value: string): Promise<LocalSecretMeta> {
    const existing = await this.vault.findOneBy({ cacheKey, name });
    if (existing) throw new ConflictException(`Secret "${name}" already exists in this scope`);
    const row = await runSerializedRepositoryWrite(this.vault, () => this.vault.save(this.vault.create({ cacheKey, name })));
    try {
      await this.cache.store(cacheKey, row.id, value);
    } catch (error) {
      await runSerializedRepositoryWrite(this.vault, () => this.vault.delete({ id: row.id }));
      if (error instanceof SafeStorageUnavailableError) throw error;
      throw error;
    }
    return { id: row.id, name: row.name };
  }

  private async revoke(cacheKey: string, secretId: string): Promise<void> {
    const row = await this.vault.findOneBy({ id: secretId, cacheKey });
    if (!row) throw new NotFoundException('Secret not found');
    await this.cache.evict(cacheKey, secretId);
    await runSerializedRepositoryWrite(this.vault, () => this.vault.delete({ id: secretId }));
  }

  private async reveal(cacheKey: string, secretId: string): Promise<string> {
    const row = await this.vault.findOneBy({ id: secretId, cacheKey });
    if (!row) throw new NotFoundException('Secret not found');
    const value = await this.readValue(cacheKey, secretId);
    if (value === null) throw new NotFoundException('Secret value is unavailable');
    return value;
  }

  private async readValue(cacheKey: string, secretId: string): Promise<string | null> {
    return this.cache.read(cacheKey, secretId);
  }
}
