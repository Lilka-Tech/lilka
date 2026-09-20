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
}
