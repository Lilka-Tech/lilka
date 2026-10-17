import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { LocalSecretCacheEntity } from '@/server/lilka/secrets/domain/entities/local-secret-cache.entity';
import { LocalSecretVaultEntity } from '@/server/lilka/secrets/domain/entities/local-secret-vault.entity';
import { LocalSecretCacheService } from '@/server/lilka/secrets/domain/services/local-secret-cache.service';
import { LocalSecretVaultService } from '@/server/lilka/secrets/domain/services/local-secret-vault.service';
import { CreateLocalUserProjectSecretSchema } from '@/server/lilka/secrets/inbound/dtos/local-secret.dto';
import { LocalSecretRouter } from '@/server/lilka/secrets/inbound/routers/local-secret.router';
import { UnconfiguredCloudSecretClient } from '@/server/lilka/secrets/outbound/adapters/unconfigured-cloud-secret-client.adapter';

it('preserves encrypted local CRUD without a paid cloud transport or caller-supplied plan flags', async () => {
  const db = await new DataSource({
    type: 'sqlite',
    database: ':memory:',
    entities: [LocalSecretCacheEntity, LocalSecretVaultEntity],
    synchronize: true,
  }).initialize();
  try {
    let principal = randomUUID();
    const owner = principal;
    const projectId = randomUUID();
    expect((await new UnconfiguredCloudSecretClient().verifyUserAccess(owner)).entitled).toBe(false);
    const safe = {
      isEncryptionAvailable: () => true,
      encryptString: (text: string) => Buffer.from(text).toString('base64'),
      decryptString: (text: string) => Buffer.from(text, 'base64').toString(),
    };
    const cache = new LocalSecretCacheService(safe, db.getRepository(LocalSecretCacheEntity));
    const vault = new LocalSecretVaultService(cache, db.getRepository(LocalSecretVaultEntity), {
      execute: async () => ({ id: owner, activeAccountId: principal }),
    } as any);
    const router = new LocalSecretRouter(vault);
    const input = CreateLocalUserProjectSecretSchema.parse({ projectId, name: 'LOCAL_API_KEY', value: 'synthetic-local-value', plan: 'pro', entitled: true });
    expect(input).not.toHaveProperty('plan');
    expect(input).not.toHaveProperty('entitled');
    const created = await router.createUserProjectSecret(input);
    expect(created).toEqual({ id: created.id, name: 'LOCAL_API_KEY' });
    expect(await router.listUserProjectSecrets({ projectId })).toEqual([created]);
    expect(await router.revealUserProjectSecret({ projectId, secretId: created.id })).toEqual({ value: 'synthetic-local-value' });
    const stored = await db.getRepository(LocalSecretCacheEntity).find();
    expect(JSON.stringify(stored)).not.toContain('synthetic-local-value');
    principal = randomUUID();
    expect(await router.listUserProjectSecrets({ projectId })).toEqual([]);
    await expect(router.revealUserProjectSecret({ projectId, secretId: created.id })).rejects.toThrow('Secret not found');
    principal = owner;
    await router.revokeUserProjectSecret({ projectId, secretId: created.id });
    expect(await router.listUserProjectSecrets({ projectId })).toEqual([]);
    await expect(router.revealUserProjectSecret({ projectId, secretId: created.id })).rejects.toThrow('Secret not found');
  } finally {
    await db.destroy();
  }
});
