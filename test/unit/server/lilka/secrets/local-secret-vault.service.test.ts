import { describe, expect, it, mock } from 'bun:test';
import type { SafeStoragePort } from '@/server/lilka/secrets/domain/ports/safe-storage.port';
import { LocalSecretCacheService } from '@/server/lilka/secrets/domain/services/local-secret-cache.service';
import { LocalSecretVaultService } from '@/server/lilka/secrets/domain/services/local-secret-vault.service';

function availableSafeStorage(): SafeStoragePort {
  return {
    isEncryptionAvailable: () => true,
    encryptString: (plaintext: string) => Buffer.from(plaintext, 'utf8').toString('base64'),
    decryptString: (ciphertext: string) => Buffer.from(ciphertext, 'base64').toString('utf8'),
  };
}

function inMemoryVaultRepo() {
  const rows: Array<{ id: string; cacheKey: string; name: string }> = [];
  let idCounter = 0;
  return {
    find: mock(async ({ where }: { where: { cacheKey: string } }) =>
      rows.filter((r) => r.cacheKey === where.cacheKey).map((r) => ({ id: r.id, name: r.name })),
    ),
    findOneBy: mock(async (where: { cacheKey?: string; name?: string; id?: string }) =>
      rows.find((r) => (where.cacheKey ? r.cacheKey === where.cacheKey : true) && (where.name ? r.name === where.name : true) && (where.id ? r.id === where.id : true)) ??
      null,
    ),
    create: mock((input: { cacheKey: string; name: string }) => {
      const id = `id-${++idCounter}`;
      return { id, ...input };
    }),
    save: mock(async (input: { id: string; cacheKey: string; name: string }) => {
      rows.push(input);
      return input;
    }),
    delete: mock(async (where: { id: string }) => {
      const idx = rows.findIndex((r) => r.id === where.id);
      if (idx >= 0) rows.splice(idx, 1);
    }),
  } as any;
}

describe('LocalSecretVaultService', () => {
  it('stores project secrets encrypted and resolves them by name', async () => {
    const cacheRows: Array<{ projectId: string; secretId: string; ciphertext: string; version: number }> = [];
    const cacheRepo = {
      findOneBy: mock(async (where: { projectId: string; secretId: string }) =>
        cacheRows.find((r) => r.projectId === where.projectId && r.secretId === where.secretId) ?? null,
      ),
      create: mock((input: { projectId: string; secretId: string; ciphertext: string; version: number }) => input),
      save: mock(async (input: { projectId: string; secretId: string; ciphertext: string; version: number }) => {
        const idx = cacheRows.findIndex((r) => r.projectId === input.projectId && r.secretId === input.secretId);
        if (idx >= 0) cacheRows[idx] = input;
        else cacheRows.push(input);
        return input;
      }),
      delete: mock(async () => ({ affected: 0 })),
    } as any;
    const cache = new LocalSecretCacheService(availableSafeStorage(), cacheRepo);
    const vaultRepo = inMemoryVaultRepo();
    const vault = new LocalSecretVaultService(cache, vaultRepo, {
      execute: async () => ({ id: 'settings-1', activeAccountId: null }),
    } as any);

    const created = await vault.createUserProjectSecret('settings-1', 'project-1', 'OPENAI_KEY', 'sk-test');
    expect(created.name).toBe('OPENAI_KEY');

    const resolved = await vault.resolveUserProjectByName('settings-1', 'project-1', 'OPENAI_KEY');
    expect(resolved).toBe('sk-test');
  });
});
