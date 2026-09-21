import { ForbiddenException, Injectable, Optional, ServiceUnavailableException } from '@nestjs/common';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import { CloudSecretClientPort, type ProjectLinkVerification } from '../ports/cloud-secret-client.port';
import { LocalSecretCacheService } from './local-secret-cache.service';

/**
 * Verifies a project's link (membership + Pro plan, from the id in `.agents`) before any secret
 * value is downloaded or cached (SEC-12). A failed verification denies the download and leaves the
 * cache untouched (SEC-13). Runtime reads return the decrypted value without rendering or logging
 * it (SEC-08, SEC-09). Loss of access (demotion/downgrade/revoke) evicts the cached value (SEC-16).
 */
@Injectable()
export class LinkVerificationService {
  constructor(
    private readonly cloud: CloudSecretClientPort,
    private readonly cache: LocalSecretCacheService,
    @Optional() @InjectPinoLogger(LinkVerificationService.name) private readonly logger?: PinoLogger,
  ) {}

  verify(projectId: string): Promise<ProjectLinkVerification> {
    return this.cloud.verifyLink(projectId);
  }

  /**
   * Downloads a secret and populates the local cache, but only after the link verifies. Returns the
   * cached plaintext for immediate runtime use. Never logs the value (SEC-09). If the vault is
   * unavailable during the read, falls back to a valid local cache entry when one exists; otherwise
   * denies without exposing sensitive error data (SEC-14).
   */
  async downloadAndCache(projectId: string, secretId: string): Promise<string> {
    const verification = await this.cloud.verifyLink(projectId);
    if (!verification.allowed || !verification.entitled) {
      // Access lost or never granted: deny and ensure nothing lingers locally (SEC-13, SEC-16).
      await this.cache.evict(projectId, secretId);
      throw new ForbiddenException('Project link verification failed');
    }
    let value: string;
    let version: number;
    try {
      ({ value, version } = await this.cloud.downloadSecret(projectId, secretId));
    } catch {
      // Vault unavailable during the read: use a valid local cache if present, else deny without
      // surfacing the underlying error (SEC-14).
      const cached = await this.cache.read(projectId, secretId);
      if (cached !== null) {
        this.logger?.debug({ projectId, secretId, source: 'cache-fallback' }, 'served project secret from cache while vault unavailable');
        return cached;
      }
      throw new ServiceUnavailableException('Secret value is currently unavailable');
    }
    await this.cache.store(projectId, secretId, value, version);
    // Value-free observability: identifiers and version only, never the plaintext (SEC-09).
    this.logger?.debug({ projectId, secretId, version }, 'cached project secret for runtime');
    return value;
  }

  /** Runtime read of a cached secret value; returns null on miss. Value is never logged (SEC-08/09). */
  async readForRuntime(projectId: string, secretId: string): Promise<string | null> {
    const value = await this.cache.read(projectId, secretId);
    // Value-free observability: identifiers and a hit/miss flag only, never the plaintext (SEC-09).
    this.logger?.debug({ projectId, secretId, hit: value !== null }, 'runtime secret read');
    return value;
  }

  /** Evicts cached secrets when the member is demoted, the plan is downgraded, or a secret is revoked (SEC-16). */
  evict(projectId: string, secretId?: string): Promise<void> {
    return this.cache.evict(projectId, secretId);
  }

  // --- User-scoped (personal) secrets ---

  /**
   * Downloads a personal secret into the local cache after verifying the user still holds Pro. On
   * lost entitlement, evicts and denies. Falls back to a valid cache entry if the vault is briefly
   * unavailable (SEC-14). Never logs the value (SEC-09).
   */
  async downloadAndCacheUserSecret(userId: string, secretId: string): Promise<string> {
    const cacheKey = LocalSecretCacheService.userKey(userId);
    const verification = await this.cloud.verifyUserAccess(userId);
    if (!verification.allowed || !verification.entitled) {
      await this.cache.evict(cacheKey, secretId);
      throw new ForbiddenException('User secret access verification failed');
    }
    let value: string;
    let version: number;
    try {
      ({ value, version } = await this.cloud.downloadUserSecret(userId, secretId));
    } catch {
      const cached = await this.cache.read(cacheKey, secretId);
      if (cached !== null) return cached;
      throw new ServiceUnavailableException('Secret value is currently unavailable');
    }
    await this.cache.store(cacheKey, secretId, value, version);
    this.logger?.debug({ userId, secretId, version, scope: 'user' }, 'cached user secret for runtime');
    return value;
  }

  /** Runtime read of a cached personal secret; value is never logged (SEC-08/09). */
  readUserSecretForRuntime(userId: string, secretId: string): Promise<string | null> {
    return this.cache.read(LocalSecretCacheService.userKey(userId), secretId);
  }

  /** Evicts a user's cached personal secrets (all, or one) — e.g. on downgrade or revoke (SEC-16). */
  evictUserSecret(userId: string, secretId?: string): Promise<void> {
    return this.cache.evict(LocalSecretCacheService.userKey(userId), secretId);
  }

  // --- Shared secrets ---

  /**
   * Downloads a secret shared with the user after verifying an active grant + entitlement. On lost
   * grant or entitlement, evicts and denies (SEC-16). Falls back to a valid cache entry if the vault
   * is briefly unavailable (SEC-14). Never logs the value (SEC-09).
   */
  async downloadAndCacheSharedSecret(userId: string, secretId: string): Promise<string> {
    const cacheKey = LocalSecretCacheService.sharedKey(userId);
    const verification = await this.cloud.verifySharedAccess(userId, secretId);
    if (!verification.allowed || !verification.entitled || verification.shared === false) {
      await this.cache.evict(cacheKey, secretId);
      throw new ForbiddenException('Shared secret access verification failed');
    }
    let value: string;
    let version: number;
    try {
      ({ value, version } = await this.cloud.downloadSharedSecret(userId, secretId));
    } catch {
      const cached = await this.cache.read(cacheKey, secretId);
      if (cached !== null) return cached;
      throw new ServiceUnavailableException('Secret value is currently unavailable');
    }
    await this.cache.store(cacheKey, secretId, value, version);
    this.logger?.debug({ userId, secretId, version, scope: 'shared' }, 'cached shared secret for runtime');
    return value;
  }

  /** Runtime read of a cached shared secret; value is never logged (SEC-08/09). */
  readSharedSecretForRuntime(userId: string, secretId: string): Promise<string | null> {
    return this.cache.read(LocalSecretCacheService.sharedKey(userId), secretId);
  }

  /** Evicts a user's cached shared secrets (all, or one) — e.g. when a share is revoked (SEC-16). */
  evictSharedSecret(userId: string, secretId?: string): Promise<void> {
    return this.cache.evict(LocalSecretCacheService.sharedKey(userId), secretId);
  }

  // --- User-in-project secrets (AD-022) ---

  /**
   * Downloads a user-in-project secret after verifying the user is still a project member and Pro.
   * On lost membership or entitlement, evicts and denies (SEC-30). Falls back to a valid cache entry
   * if the vault is briefly unavailable (SEC-14). Never logs the value (SEC-09, SEC-28).
   */
  async downloadAndCacheUserProjectSecret(userId: string, projectId: string, secretId: string): Promise<string> {
    const cacheKey = LocalSecretCacheService.userProjectKey(userId, projectId);
    const verification = await this.cloud.verifyUserProjectAccess(userId, projectId);
    if (!verification.allowed || !verification.entitled) {
      await this.cache.evict(cacheKey, secretId);
      throw new ForbiddenException('User-in-project secret access verification failed');
    }
    let value: string;
    let version: number;
    try {
      ({ value, version } = await this.cloud.downloadUserProjectSecret(userId, projectId, secretId));
    } catch {
      const cached = await this.cache.read(cacheKey, secretId);
      if (cached !== null) return cached;
      throw new ServiceUnavailableException('Secret value is currently unavailable');
    }
    await this.cache.store(cacheKey, secretId, value, version);
    this.logger?.debug({ userId, projectId, secretId, version, scope: 'user_project' }, 'cached user_project secret for runtime');
    return value;
  }

  /** Runtime read of a cached user-in-project secret; value is never logged (SEC-08/09). */
  readUserProjectSecretForRuntime(userId: string, projectId: string, secretId: string): Promise<string | null> {
    return this.cache.read(LocalSecretCacheService.userProjectKey(userId, projectId), secretId);
  }

  /** Evicts a user's cached user-in-project secrets — e.g. on membership loss or downgrade (SEC-30). */
  evictUserProjectSecret(userId: string, projectId: string, secretId?: string): Promise<void> {
    return this.cache.evict(LocalSecretCacheService.userProjectKey(userId, projectId), secretId);
  }
}
