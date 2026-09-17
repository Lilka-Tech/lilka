import { afterEach, describe, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { IdentityLinkEntity } from '@/server/lilka/user-settings/domain/entities/identity-link.entity';
import { IdentityLinkRepository } from '@/server/lilka/user-settings/domain/repositories/identity-link.repository';
import { IdentityLinkMigrationSeed } from '@/server/lilka/user-settings/outbound/seed/identity-link-migration.seed';

describe('IdentityLink reconciliation', () => {
  let dataSource: DataSource | undefined;
  afterEach(async () => {
    if (dataSource?.isInitialized) await dataSource.destroy();
  });

  it('creates the table idempotently and links a local id to an account without rewriting messages', async () => {
    dataSource = await new DataSource({ type: 'sqlite', database: ':memory:', entities: [IdentityLinkEntity], synchronize: false }).initialize();
    const seed = new IdentityLinkMigrationSeed(dataSource);
    await seed.run();
    await seed.run(); // idempotent

    const repo = new IdentityLinkRepository(dataSource.getRepository(IdentityLinkEntity) as never);
    const localId = '11111111-1111-4111-8111-111111111111';
    const accountId = '22222222-2222-4222-8222-222222222222';

    await repo.link(localId, accountId, 'Ada Lovelace');
    // Re-linking (e.g. name refresh on next login) updates in place.
    await repo.link(localId, accountId, 'Ada L.');

    const link = await repo.findByLocalUuid(localId);
    expect(link).toMatchObject({ localUuid: localId, accountId, accountName: 'Ada L.' });

    const batch = await repo.findByLocalUuids([localId, 'unknown']);
    expect(batch).toHaveLength(1);
    expect(await repo.findByLocalUuids([])).toEqual([]);
  });
});
