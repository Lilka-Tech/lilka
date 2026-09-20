import { describe, expect, it, mock } from 'bun:test';
import type { SafeStoragePort } from '@/server/lilka/secrets/domain/ports/safe-storage.port';
import { LocalSecretCacheService, SafeStorageUnavailableError } from '@/server/lilka/secrets/domain/services/local-secret-cache.service';

// Spec anchors:
// SEC-07 — WHILE um secret está em cache local the system SHALL cifrá-lo em repouso via keychain.
// SEC-15 — IF o keychain está indisponível THEN the system SHALL recusar cachear em plaintext.

// Reversible fake keychain: base64 stands in for OS encryption so the roundtrip is observable and
// we can assert that what lands "at rest" is NOT the plaintext.
function availableSafeStorage(): SafeStoragePort & { encryptString: any; decryptString: any } {
  return {
    isEncryptionAvailable: mock(() => true),
    encryptString: mock((plaintext: string) => Buffer.from(plaintext, 'utf8').toString('base64')),
    decryptString: mock((ciphertext: string) => Buffer.from(ciphertext, 'base64').toString('utf8')),
  } as any;
}

function unavailableSafeStorage(): SafeStoragePort & { encryptString: any } {
  return {
    isEncryptionAvailable: mock(() => false),
    encryptString: mock(() => {
      throw new Error('should never encrypt when unavailable');
    }),
    decryptString: mock(() => {
      throw new Error('should never decrypt when unavailable');
    }),
  } as any;
}

function inMemoryCacheRepo() {
  const rows: Array<Record<string, any>> = [];
  return {
    rows,
    findOneBy: mock(async (where: Record<string, any>) => rows.find((r) => r.projectId === where.projectId && r.secretId === where.secretId) ?? null),
    create: mock((input: Record<string, any>) => ({ ...input })),
    save: mock(async (input: Record<string, any>) => {
      const idx = rows.findIndex((r) => r.projectId === input.projectId && r.secretId === input.secretId);
      if (idx >= 0) rows[idx] = input;
      else rows.push(input);
      return input;
    }),
    delete: mock(async () => ({ affected: 0 })),
  } as any;
}

describe('LocalSecretCacheService', () => {
  it('stores ciphertext (never plaintext) and reads it back via a roundtrip (SEC-07)', async () => {
    const safeStorage = availableSafeStorage();
    const repo = inMemoryCacheRepo();
    const service = new LocalSecretCacheService(safeStorage, repo);

    await service.store('p1', 's1', 'my-plaintext-secret', 4);

    // What lands at rest must be ciphertext, not the plaintext.
    expect(repo.rows).toHaveLength(1);
    expect(repo.rows[0].ciphertext).not.toBe('my-plaintext-secret');
    expect(repo.rows[0].version).toBe(4);
    expect(safeStorage.encryptString).toHaveBeenCalledWith('my-plaintext-secret');

    const value = await service.read('p1', 's1');
    expect(value).toBe('my-plaintext-secret');
  });

  it('refuses to store and never encrypts when the OS keychain is unavailable (SEC-15)', async () => {
    const safeStorage = unavailableSafeStorage();
    const repo = inMemoryCacheRepo();
    const service = new LocalSecretCacheService(safeStorage, repo);

    await expect(service.store('p1', 's1', 'my-plaintext-secret')).rejects.toBeInstanceOf(SafeStorageUnavailableError);
    // No plaintext (or anything) written when the keychain is down.
    expect(repo.rows).toHaveLength(0);
    expect(safeStorage.encryptString).not.toHaveBeenCalled();
  });

  it('refuses to read when the OS keychain is unavailable (SEC-15)', async () => {
    const safeStorage = unavailableSafeStorage();
    const repo = inMemoryCacheRepo();
    const service = new LocalSecretCacheService(safeStorage, repo);

    await expect(service.read('p1', 's1')).rejects.toBeInstanceOf(SafeStorageUnavailableError);
  });

  it('returns null for a cache miss when the keychain is available', async () => {
    const service = new LocalSecretCacheService(availableSafeStorage(), inMemoryCacheRepo());

    expect(await service.read('p1', 'missing')).toBeNull();
  });
});
