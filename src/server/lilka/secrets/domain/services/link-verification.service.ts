import { ForbiddenException, Injectable, Optional, ServiceUnavailableException } from '@nestjs/common';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import { CloudSecretClientPort, type ProjectLinkVerification } from '../ports/cloud-secret-client.port';
import { LocalSecretCacheService } from './local-secret-cache.service';
import { RemotePlatformError } from './remote-platform-session.service';

/**
 * Verifies the project's server-authorized read access before any secret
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
    return this.downloadVerified(
      projectId,
      secretId,
      () => this.cloud.verifyLink(projectId),
      () => this.cloud.downloadSecret(projectId, secretId),
      false,
      projectId,
    );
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
   * Downloads a personal secret after server read authorization (paid downgrade preserves read). On
   * lost entitlement, evicts and denies. Falls back to a valid cache entry if the vault is briefly
   * unavailable (SEC-14). Never logs the value (SEC-09).
   */
  async downloadAndCacheUserSecret(userId: string, secretId: string): Promise<string> {
    return this.downloadVerified(
      LocalSecretCacheService.userKey(userId),
      secretId,
      () => this.cloud.verifyUserAccess(userId),
      () => this.cloud.downloadUserSecret(userId, secretId),
      false,
    );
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
    return this.downloadVerified(
      LocalSecretCacheService.sharedKey(userId),
      secretId,
      () => this.cloud.verifySharedAccess(userId, secretId),
      () => this.cloud.downloadSharedSecret(userId, secretId),
      true,
    );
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
   * Downloads a user-in-project secret after verifying server-authorized project read access.
   * On lost membership or entitlement, evicts and denies (SEC-30). Falls back to a valid cache entry
   * if the vault is briefly unavailable (SEC-14). Never logs the value (SEC-09, SEC-28).
   */
  async downloadAndCacheUserProjectSecret(userId: string, projectId: string, secretId: string): Promise<string> {
    return this.downloadVerified(
      LocalSecretCacheService.userProjectKey(userId, projectId),
      secretId,
      () => this.cloud.verifyUserProjectAccess(userId, projectId),
      () => this.cloud.downloadUserProjectSecret(userId, projectId, secretId),
      false,
      projectId,
    );
  }

  /** Runtime read of a cached user-in-project secret; value is never logged (SEC-08/09). */
  readUserProjectSecretForRuntime(userId: string, projectId: string, secretId: string): Promise<string | null> {
    return this.cache.read(LocalSecretCacheService.userProjectKey(userId, projectId), secretId);
  }

  /** Evicts a user's cached user-in-project secrets — e.g. on membership loss or downgrade (SEC-30). */
  evictUserProjectSecret(userId: string, projectId: string, secretId?: string): Promise<void> {
    return this.cache.evict(LocalSecretCacheService.userProjectKey(userId, projectId), secretId);
  }
  private async downloadVerified(
    legacyKey: string,
    secretId: string,
    verify: () => Promise<{ allowed: boolean; entitled: boolean; readAllowed?: boolean; shared?: boolean }>,
    download: () => Promise<{ value: string; version: number }>,
    shared: boolean,
    projectId?: string,
  ): Promise<string> {
    const access = await this.cloud.captureRuntimeAccess?.(projectId);
    const cacheKey = `${access?.namespace ?? ''}${legacyKey}`;
    const assertCurrent = async () => {
      await access?.assertCurrent();
    };
    try {
      const verification = await verify();
      await assertCurrent();
      if (verification.allowed !== true || (verification.readAllowed !== true && verification.entitled !== true) || (shared && verification.shared !== true)) {
        throw new ForbiddenException('Secret access verification failed');
      }
      let result: { value: string; version: number };
      try {
        result = await download();
      } catch (error) {
        await assertCurrent();
        const status = typeof error === 'object' && error !== null && 'getStatus' in error ? (error as { getStatus(): number }).getStatus() : undefined;
        // Denials, revocation, malformed data and account changes never reuse cached plaintext.
        const transient = error instanceof RemotePlatformError ? error.transient : status !== undefined ? status >= 500 : !access;
        if (!transient) throw error;
        const cached = await this.cache.read(cacheKey, secretId);
        await assertCurrent();
        if (cached !== null) return cached;
        throw new ServiceUnavailableException('Secret value is currently unavailable');
      }
      await assertCurrent();
      await this.cache.store(cacheKey, secretId, result.value, result.version);
      await assertCurrent();
      this.logger?.debug({ secretId, version: result.version }, 'cached verified managed secret');
      return result.value;
    } catch (error) {
      await this.cache.evict(cacheKey, secretId);
      throw error;
    }
  }
}
