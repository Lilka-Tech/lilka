import { describe, expect, it, mock } from 'bun:test';
import { ForbiddenException } from '@nestjs/common';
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

  it('returns the decrypted value from the cache for runtime use (SEC-08/SEC-09)', async () => {
    const cache = cacheService();
    const service = new LinkVerificationService(cloud(), cache);

    const value = await service.readForRuntime('p1', 's1');

    expect(cache.read).toHaveBeenCalledWith('p1', 's1');
    expect(value).toBe('plaintext-value');
  });

  it('evicts cached secrets on demotion/downgrade/revoke (SEC-16)', async () => {
    const cache = cacheService();
    const service = new LinkVerificationService(cloud(), cache);

    await service.evict('p1', 's1');
    expect(cache.evict).toHaveBeenCalledWith('p1', 's1');

    await service.evict('p1');
    expect(cache.evict).toHaveBeenCalledWith('p1', undefined);
  });
});
