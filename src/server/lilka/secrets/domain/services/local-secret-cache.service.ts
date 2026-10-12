import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { runSerializedRepositoryWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { LocalSecretCacheEntity } from '../entities/local-secret-cache.entity';
import { SafeStoragePort } from '../ports/safe-storage.port';

/** Raised when no encryption backend is available and caching would require plaintext at rest (SEC-15). */
export class SafeStorageUnavailableError extends Error {
  constructor() {
    super('Refusing to cache secret: no encryption backend is available for local secret storage');
    this.name = 'SafeStorageUnavailableError';
  }
}

/**
 * Local desktop cache for secret values. Values are stored only as ciphertext produced by the OS
 * keychain (SEC-07). When the keychain is unavailable the service refuses to cache rather than
 * falling back to plaintext (SEC-15).
 *
 * Entries are keyed by a `cacheKey` (stored in the `projectId` column for backward compatibility)
 * plus the `secretId`. The cache key namespaces the scope so project, personal, and shared secrets
 * never collide:
 * - project scope: the project id
 * - user scope: `user:<userId>`
 * - shared scope: `shared:<userId>`
 */
@Injectable()
export class LocalSecretCacheService {
  constructor(
    private readonly safeStorage: SafeStoragePort,
    @InjectRepository(LocalSecretCacheEntity) private readonly cache: Repository<LocalSecretCacheEntity>,
  ) {}

  static userKey(userId: string): string {
    return `user:${userId}`;
  }

  static sharedKey(userId: string): string {
    return `shared:${userId}`;
  }

  static userProjectKey(userId: string, projectId: string): string {
    return `userproject:${userId}:${projectId}`;
  }

  async store(cacheKey: string, secretId: string, value: string, version = 1): Promise<void> {
    if (!this.safeStorage.isEncryptionAvailable()) throw new SafeStorageUnavailableError();
    const ciphertext = this.safeStorage.encryptString(value);
    const existing = await this.cache.findOneBy({ projectId: cacheKey, secretId });
    if (existing) {
      existing.ciphertext = ciphertext;
      existing.version = version;
      await runSerializedRepositoryWrite(this.cache, () => this.cache.save(existing));
      return;
    }
    await runSerializedRepositoryWrite(this.cache, () =>
      this.cache.save(this.cache.create({ projectId: cacheKey, secretId, ciphertext, version })),
    );
  }

  async read(cacheKey: string, secretId: string): Promise<string | null> {
    if (!this.safeStorage.isEncryptionAvailable()) throw new SafeStorageUnavailableError();
    const entry = await this.cache.findOneBy({ projectId: cacheKey, secretId });
    if (!entry) return null;
    return this.safeStorage.decryptString(entry.ciphertext);
  }

  async evict(cacheKey: string, secretId?: string): Promise<void> {
    await runSerializedRepositoryWrite(this.cache, () =>
      this.cache.delete(secretId ? { projectId: cacheKey, secretId } : { projectId: cacheKey }),
    );
  }
}
