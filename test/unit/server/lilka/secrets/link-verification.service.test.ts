import { describe, expect, it, mock } from 'bun:test';
import { ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import type { CloudSecretClientPort } from '@/server/lilka/secrets/domain/ports/cloud-secret-client.port';
import { LinkVerificationService } from '@/server/lilka/secrets/domain/services/link-verification.service';
import type { LocalSecretCacheService } from '@/server/lilka/secrets/domain/services/local-secret-cache.service';

// Spec anchors:
// SEC-12 — download somente após verificação de vínculo bem-sucedida.
// SEC-13 — verificação falha nega download e NÃO popula o cache.
// SEC-08/SEC-09 — leitura em runtime retorna o valor decifrado sem renderizar/logar.
// SEC-16 — evict em rebaixamento/downgrade/revogação.

function cloud(overrides: Partial<CloudSecretClientPort> = {}): CloudSecretClientPort & { verifyLink: any; downloadSecret: any } {
  return {
    verifyLink: mock(async () => ({ allowed: true, role: 'manager', entitled: true })),
    downloadSecret: mock(async () => ({ value: 'plaintext-value', version: 2 })),
    verifyUserAccess: mock(async () => ({ allowed: true, entitled: true })),
    downloadUserSecret: mock(async () => ({ value: 'user-plaintext', version: 1 })),
    verifySharedAccess: mock(async () => ({ allowed: true, entitled: true, shared: true })),
    downloadSharedSecret: mock(async () => ({ value: 'shared-plaintext', version: 1 })),
    verifyUserProjectAccess: mock(async () => ({ allowed: true, entitled: true })),
    downloadUserProjectSecret: mock(async () => ({ value: 'userproject-plaintext', version: 1 })),
    ...overrides,
  } as any;
}

function cacheService(): LocalSecretCacheService & { store: any; read: any; evict: any } {
  return {
    store: mock(async () => undefined),
    read: mock(async () => 'plaintext-value'),
    evict: mock(async () => undefined),
  } as any;
}

// Captures every argument passed to any logger method so a test can assert the secret value is
// never handed to the logger on the runtime read path (SEC-09).
function loggerSpy() {
  const calls: unknown[][] = [];
  const record =
    () =>
    (...args: unknown[]) => {
      calls.push(args);
    };
  return { calls, trace: mock(record()), debug: mock(record()), info: mock(record()), warn: mock(record()), error: mock(record()) } as any;
}

describe('LinkVerificationService', () => {
  it('downloads and caches only after the link verifies successfully (SEC-12)', async () => {
    const client = cloud();
    const cache = cacheService();
    const service = new LinkVerificationService(client, cache);

    const value = await service.downloadAndCache('p1', 's1');

    expect(client.verifyLink).toHaveBeenCalledWith('p1');
    // Verification precedes download.
    expect(client.verifyLink.mock.invocationCallOrder[0]).toBeLessThan(client.downloadSecret.mock.invocationCallOrder[0]);
    expect(client.downloadSecret).toHaveBeenCalledWith('p1', 's1');
    expect(cache.store).toHaveBeenCalledWith('p1', 's1', 'plaintext-value', 2);
    expect(value).toBe('plaintext-value');
  });

  it('denies the download and populates no cache when verification fails (SEC-13)', async () => {
    const client = cloud({ verifyLink: mock(async () => ({ allowed: false, role: null, entitled: false })) as any });
    const cache = cacheService();
    const service = new LinkVerificationService(client, cache);

    await expect(service.downloadAndCache('p1', 's1')).rejects.toBeInstanceOf(ForbiddenException);
    expect(client.downloadSecret).not.toHaveBeenCalled();
    expect(cache.store).not.toHaveBeenCalled();
  });

  it('denies the download when the plan is not entitled even if the member is allowed (SEC-13/SEC-16)', async () => {
    const client = cloud({ verifyLink: mock(async () => ({ allowed: true, role: 'manager', entitled: false })) as any });
    const cache = cacheService();
    const service = new LinkVerificationService(client, cache);

    await expect(service.downloadAndCache('p1', 's1')).rejects.toBeInstanceOf(ForbiddenException);
    // Loss of entitlement evicts any lingering local copy.
    expect(cache.evict).toHaveBeenCalledWith('p1', 's1');
    expect(cache.store).not.toHaveBeenCalled();
  });

  it('returns the decrypted value from the cache for runtime use without logging the value (SEC-08/SEC-09)', async () => {
    const cache = cacheService();
    const logger = loggerSpy();
    const service = new LinkVerificationService(cloud(), cache, logger);

    const value = await service.readForRuntime('p1', 's1');

    expect(cache.read).toHaveBeenCalledWith('p1', 's1');
    expect(value).toBe('plaintext-value');
    // SEC-09: the decrypted value must never be handed to any logger call on the read path.
    const everyLoggedArg = JSON.stringify(logger.calls);
    expect(everyLoggedArg).not.toContain('plaintext-value');
  });

  it('never logs the value while downloading and caching a secret for runtime (SEC-09)', async () => {
    const cache = cacheService();
    const logger = loggerSpy();
    const service = new LinkVerificationService(cloud(), cache, logger);

    const value = await service.downloadAndCache('p1', 's1');

    expect(value).toBe('plaintext-value');
    expect(JSON.stringify(logger.calls)).not.toContain('plaintext-value');
  });

  it('serves a valid local cache when the vault read fails but a cache entry exists (SEC-14)', async () => {
    const client = cloud({
      downloadSecret: mock(async () => {
        throw new Error('vault unavailable');
      }) as any,
    });
    const cache = cacheService(); // read() returns 'plaintext-value' (a valid cached entry)
    const service = new LinkVerificationService(client, cache);

    const value = await service.downloadAndCache('p1', 's1');

    // Link verified, vault failed, valid cache present -> return the cached value, never store again.
    expect(client.downloadSecret).toHaveBeenCalledWith('p1', 's1');
    expect(cache.read).toHaveBeenCalledWith('p1', 's1');
    expect(cache.store).not.toHaveBeenCalled();
    expect(value).toBe('plaintext-value');
  });

  it('denies without exposing the vault error when the vault is unavailable and no cache exists (SEC-14)', async () => {
    const client = cloud({
      downloadSecret: mock(async () => {
        throw new Error('vault://ref internal decryption failure');
      }) as any,
    });
    const cache = cacheService();
    cache.read = mock(async () => null); // cache miss
    const service = new LinkVerificationService(client, cache);

    await expect(service.downloadAndCache('p1', 's1')).rejects.toBeInstanceOf(ServiceUnavailableException);
    await expect(service.downloadAndCache('p1', 's1')).rejects.not.toThrow('internal decryption failure');
    expect(cache.store).not.toHaveBeenCalled();
  });

  it('evicts cached secrets on demotion/downgrade/revoke (SEC-16)', async () => {
    const cache = cacheService();
    const service = new LinkVerificationService(cloud(), cache);

    await service.evict('p1', 's1');
    expect(cache.evict).toHaveBeenCalledWith('p1', 's1');

    await service.evict('p1');
    expect(cache.evict).toHaveBeenCalledWith('p1', undefined);
  });

  it('downloads and caches a user-scoped secret under a user: key after verifying entitlement', async () => {
    const client = cloud();
    const cache = cacheService();
    const service = new LinkVerificationService(client, cache);

    const value = await service.downloadAndCacheUserSecret('u1', 's1');

    expect(client.verifyUserAccess).toHaveBeenCalledWith('u1');
    expect(client.downloadUserSecret).toHaveBeenCalledWith('u1', 's1');
    expect(cache.store).toHaveBeenCalledWith('user:u1', 's1', 'user-plaintext', 1);
    expect(value).toBe('user-plaintext');
  });

  it('denies a user secret and evicts when the user is no longer entitled (SEC-16)', async () => {
    const client = cloud({ verifyUserAccess: mock(async () => ({ allowed: true, entitled: false })) as any });
    const cache = cacheService();
    const service = new LinkVerificationService(client, cache);

    await expect(service.downloadAndCacheUserSecret('u1', 's1')).rejects.toBeInstanceOf(ForbiddenException);
    expect(cache.evict).toHaveBeenCalledWith('user:u1', 's1');
    expect(cache.store).not.toHaveBeenCalled();
  });

  it('downloads and caches a shared secret under a shared: key after verifying an active grant', async () => {
    const client = cloud();
    const cache = cacheService();
    const service = new LinkVerificationService(client, cache);

    const value = await service.downloadAndCacheSharedSecret('u2', 's9');

    expect(client.verifySharedAccess).toHaveBeenCalledWith('u2', 's9');
    expect(cache.store).toHaveBeenCalledWith('shared:u2', 's9', 'shared-plaintext', 1);
    expect(value).toBe('shared-plaintext');
  });

  it('denies a shared secret and evicts when the grant is revoked (SEC-16)', async () => {
    const client = cloud({ verifySharedAccess: mock(async () => ({ allowed: true, entitled: true, shared: false })) as any });
    const cache = cacheService();
    const service = new LinkVerificationService(client, cache);

    await expect(service.downloadAndCacheSharedSecret('u2', 's9')).rejects.toBeInstanceOf(ForbiddenException);
    expect(cache.evict).toHaveBeenCalledWith('shared:u2', 's9');
    expect(cache.store).not.toHaveBeenCalled();
  });

  it('downloads and caches a user_project secret under a userproject: key after verifying membership (SEC-28)', async () => {
    const client = cloud();
    const cache = cacheService();
    const logger = loggerSpy();
    const service = new LinkVerificationService(client, cache, logger);

    const value = await service.downloadAndCacheUserProjectSecret('u3', 'p7', 's5');

    expect(client.verifyUserProjectAccess).toHaveBeenCalledWith('u3', 'p7');
    expect(cache.store).toHaveBeenCalledWith('userproject:u3:p7', 's5', 'userproject-plaintext', 1);
    expect(value).toBe('userproject-plaintext');
    // SEC-28: the value must never be handed to any logger call.
    expect(JSON.stringify(logger.calls)).not.toContain('userproject-plaintext');
  });

  it('denies a user_project secret and evicts when membership/entitlement is lost (SEC-30)', async () => {
    const client = cloud({ verifyUserProjectAccess: mock(async () => ({ allowed: false, entitled: false })) as any });
    const cache = cacheService();
    const service = new LinkVerificationService(client, cache);

    await expect(service.downloadAndCacheUserProjectSecret('u3', 'p7', 's5')).rejects.toBeInstanceOf(ForbiddenException);
    expect(cache.evict).toHaveBeenCalledWith('userproject:u3:p7', 's5');
    expect(cache.store).not.toHaveBeenCalled();
  });
});

it('requires an explicit active share grant; missing or malformed verification never downloads or falls back to cached plaintext', async () => {
  for (const verification of [
    { allowed: true, entitled: true },
    { allowed: true, entitled: true, shared: 'true' },
    { allowed: 'true', entitled: true, shared: true },
    { allowed: true, entitled: 'true', shared: true },
  ]) {
    const client = cloud({ verifySharedAccess: mock(async () => verification) as any });
    const cache = cacheService();
    const service = new LinkVerificationService(client, cache);
    await expect(service.downloadAndCacheSharedSecret('u2', 's9')).rejects.toBeInstanceOf(ForbiddenException);
    expect(client.downloadSharedSecret).not.toHaveBeenCalled();
    expect(cache.read).not.toHaveBeenCalled();
    expect(cache.evict).toHaveBeenCalledWith('shared:u2', 's9');
  }
});
