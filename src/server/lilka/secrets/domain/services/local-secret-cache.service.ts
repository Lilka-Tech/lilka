import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { LocalSecretCacheEntity } from '../entities/local-secret-cache.entity';
import { SafeStoragePort } from '../ports/safe-storage.port';

/** Raised when the OS keychain is unavailable and caching would require plaintext at rest (SEC-15). */
export class SafeStorageUnavailableError extends Error {
  constructor() {
    super('Refusing to cache secret: OS keychain (safeStorage) is unavailable');
    this.name = 'SafeStorageUnavailableError';
  }
}

/**
 * Local desktop cache for project secret values. Values are stored only as ciphertext produced by
 * the OS keychain (SEC-07). When the keychain is unavailable the service refuses to cache rather
 * than falling back to plaintext (SEC-15).
 */
@Injectable()
export class LocalSecretCacheService {
  constructor(
    private readonly safeStorage: SafeStoragePort,
    @InjectRepository(LocalSecretCacheEntity) private readonly cache: Repository<LocalSecretCacheEntity>,
  ) {}

  async store(projectId: string, secretId: string, value: string, version = 1): Promise<void> {
    if (!this.safeStorage.isEncryptionAvailable()) throw new SafeStorageUnavailableError();
    const ciphertext = this.safeStorage.encryptString(value);
    const existing = await this.cache.findOneBy({ projectId, secretId });
    if (existing) {
      existing.ciphertext = ciphertext;
      existing.version = version;
      await this.cache.save(existing);
      return;
    }
    await this.cache.save(this.cache.create({ projectId, secretId, ciphertext, version }));
  }

  async read(projectId: string, secretId: string): Promise<string | null> {
    if (!this.safeStorage.isEncryptionAvailable()) throw new SafeStorageUnavailableError();
    const entry = await this.cache.findOneBy({ projectId, secretId });
    if (!entry) return null;
    return this.safeStorage.decryptString(entry.ciphertext);
  }

  async evict(projectId: string, secretId?: string): Promise<void> {
    await this.cache.delete(secretId ? { projectId, secretId } : { projectId });
  }
}
