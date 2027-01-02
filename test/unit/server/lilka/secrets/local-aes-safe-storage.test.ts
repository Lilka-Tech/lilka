import { afterEach, describe, expect, it } from 'bun:test';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LocalSecretCacheService } from '@/server/lilka/secrets/domain/services/local-secret-cache.service';
import {
  decryptWithLocalAesKey,
  encryptWithLocalAesKey,
  isLocalAesCiphertext,
  LocalAesSafeStorageAdapter,
} from '@/server/lilka/secrets/outbound/adapters/local-aes-safe-storage.helper';

describe('local AES safe storage fallback', () => {
  const tempDirs: string[] = [];
  let previousDataDir: string | undefined;
  let hasSavedDataDir = false;

  const makeTempDir = (prefix: string) => {
    const dir = mkdtempSync(join(tmpdir(), prefix));
    tempDirs.push(dir);
    return dir;
  };

  afterEach(() => {
    if (hasSavedDataDir) {
      if (previousDataDir === undefined) delete process.env.LILKA_DATA_DIR;
      else process.env.LILKA_DATA_DIR = previousDataDir;
      hasSavedDataDir = false;
    }
    for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it('encrypts and decrypts without Electron safeStorage', () => {
    const keyDir = makeTempDir('lilka-secret-key-');
    const keyPath = join(keyDir, 'key');
    const ciphertext = encryptWithLocalAesKey('my-secret', keyPath);
    expect(isLocalAesCiphertext(ciphertext)).toBe(true);
    expect(ciphertext).not.toContain('my-secret');
    expect(decryptWithLocalAesKey(ciphertext, keyPath)).toBe('my-secret');
  });

  it('lets LocalSecretCacheService persist ciphertext when only the AES fallback is available', async () => {
    const keyDir = makeTempDir('lilka-secret-cache-');
    const keyPath = join(keyDir, 'key');
    const adapter = new LocalAesSafeStorageAdapter(keyPath);
    const rows: Array<Record<string, unknown>> = [];
    const repo = {
      findOneBy: async (where: Record<string, string>) => rows.find((row) => row.projectId === where.projectId && row.secretId === where.secretId) ?? null,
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

  it('resolves LILKA_DATA_DIR lazily at call time rather than module import time', () => {
    previousDataDir = process.env.LILKA_DATA_DIR;
    hasSavedDataDir = true;

    const adapter = new LocalAesSafeStorageAdapter();
    const dirA = makeTempDir('lilka-data-dir-a-');
    const dirB = makeTempDir('lilka-data-dir-b-');

    process.env.LILKA_DATA_DIR = dirA;
    expect(adapter.isEncryptionAvailable()).toBe(true);
    const cipherA = adapter.encryptString('secret-a');
    expect(existsSync(join(dirA, '.local-secret-cache-key'))).toBe(true);
    expect(existsSync(join(dirB, '.local-secret-cache-key'))).toBe(false);
    expect(adapter.decryptString(cipherA)).toBe('secret-a');

    process.env.LILKA_DATA_DIR = dirB;
    const cipherB = encryptWithLocalAesKey('secret-b');
    expect(existsSync(join(dirB, '.local-secret-cache-key'))).toBe(true);
    expect(decryptWithLocalAesKey(cipherB)).toBe('secret-b');
    expect(() => decryptWithLocalAesKey(cipherA)).toThrow();
  });
});
