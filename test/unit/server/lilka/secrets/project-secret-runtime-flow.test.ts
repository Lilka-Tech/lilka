import { describe, expect, it } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { LocalAesSafeStorageAdapter } from '@/server/lilka/secrets/outbound/adapters/local-aes-safe-storage.helper';
import { LocalSecretCacheService } from '@/server/lilka/secrets/domain/services/local-secret-cache.service';
import { LocalSecretVaultService } from '@/server/lilka/secrets/domain/services/local-secret-vault.service';
import { SecretRuntimeResolverService } from '@/server/lilka/secrets/domain/services/secret-runtime-resolver.service';
import { UnconfiguredSecretDirectory } from '@/server/lilka/secrets/outbound/adapters/unconfigured-secret-directory.adapter';

describe('project secret runtime flow', () => {
  it('resolves harness vault secrets referenced as ${name} for skill/tool runtime env', async () => {
    const keyDir = mkdtempSync(join(tmpdir(), 'lilka-vault-flow-'));
    try {
      const storage = new LocalAesSafeStorageAdapter(join(keyDir, 'key'));
      const cacheRows: Array<Record<string, unknown>> = [];
      const vaultRows: Array<Record<string, unknown>> = [];
      const cacheRepo = {
        findOneBy: async (where: Record<string, string>) =>
          cacheRows.find((row) => row.projectId === where.projectId && row.secretId === where.secretId) ?? null,
        create: (input: Record<string, unknown>) => ({ id: 'secret-id-1', ...input }),
        save: async (input: Record<string, unknown>) => {
          cacheRows.push(input);
          return input;
        },
        delete: async () => ({ affected: 1 }),
      } as never;
      const vaultRepo = {
        findOneBy: async (where: Record<string, string>) =>
          vaultRows.find((row) => row.cacheKey === where.cacheKey && (where.id ? row.id === where.id : row.name === where.name)) ?? null,
        create: (input: Record<string, unknown>) => ({ id: 'secret-id-1', ...input }),
        save: async (input: Record<string, unknown>) => {
          vaultRows.push(input);
          return input;
        },
        delete: async () => ({ affected: 1 }),
      } as never;
      const cache = new LocalSecretCacheService(storage, cacheRepo);
      const vault = new LocalSecretVaultService(
        cache,
        vaultRepo,
        { execute: async () => ({ id: 'user-1', activeAccountId: 'user-1' }) } as never,
      );
      const resolver = new SecretRuntimeResolverService(new UnconfiguredSecretDirectory(), {} as never, vault);

      await vault.createUserProjectSecret('user-1', 'project-1', 'api token', 'super-secret');
      const { env } = await resolver.resolveEnv({ TOKEN: '${api token}' }, { userId: 'user-1', projectId: 'project-1' });
      expect(env.TOKEN).toBe('super-secret');
    } finally {
      rmSync(keyDir, { recursive: true, force: true });
    }
  });
});
