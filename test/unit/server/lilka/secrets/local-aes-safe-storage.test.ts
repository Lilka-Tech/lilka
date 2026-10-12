import { afterEach, describe, expect, it } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  LocalAesSafeStorageAdapter,
  decryptWithLocalAesKey,
  encryptWithLocalAesKey,
  isLocalAesCiphertext,
} from '@/server/lilka/secrets/outbound/adapters/local-aes-safe-storage.helper';
import { LocalSecretCacheService } from '@/server/lilka/secrets/domain/services/local-secret-cache.service';

describe('local AES safe storage fallback', () => {
  let keyDir = '';

  afterEach(() => {
    if (keyDir) rmSync(keyDir, { recursive: true, force: true });
    keyDir = '';
  });

  it('encrypts and decrypts without Electron safeStorage', () => {
    keyDir = mkdtempSync(join(tmpdir(), 'lilka-secret-key-'));
    const keyPath = join(keyDir, 'key');
    const ciphertext = encryptWithLocalAesKey('my-secret', keyPath);
    expect(isLocalAesCiphertext(ciphertext)).toBe(true);
    expect(ciphertext).not.toContain('my-secret');
    expect(decryptWithLocalAesKey(ciphertext, keyPath)).toBe('my-secret');
  });

  it('lets LocalSecretCacheService persist ciphertext when only the AES fallback is available', async () => {
    keyDir = mkdtempSync(join(tmpdir(), 'lilka-secret-cache-'));
    const keyPath = join(keyDir, 'key');
    const adapter = new LocalAesSafeStorageAdapter(keyPath);
    const rows: Array<Record<string, unknown>> = [];
    const repo = {
      findOneBy: async (where: Record<string, string>) =>
        rows.find((row) => row.projectId === where.projectId && row.secretId === where.secretId) ?? null,
      create: (input: Record<string, unknown>) => ({ ...input }),
      save: async (input: Record<string, unknown>) => {
        rows.push(input);
        return input;
      },
      delete: async () => ({ affected: 0 }),
    } as never;
    const cache = new LocalSecretCacheService(adapter, repo);

    await cache.store('userproject:u:p', 'secret-1', 'token-value');
    expect(rows[0]?.ciphertext).toBeString();
    expect(String(rows[0]?.ciphertext)).not.toBe('token-value');
    expect(await cache.read('userproject:u:p', 'secret-1')).toBe('token-value');
  });
});
