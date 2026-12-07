import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { MarketplaceAppearanceIconEntity } from '@/server/marketplace/appearance/domain/entities/marketplace-appearance-icon.entity';
import { MarketplaceAppearanceThemeEntity } from '@/server/marketplace/appearance/domain/entities/marketplace-appearance-theme.entity';
import { PublishAppearanceIconUseCase } from '@/server/marketplace/appearance/domain/use-cases/publish-appearance-icon.use-case';
import { PublishAppearanceThemeUseCase } from '@/server/marketplace/appearance/domain/use-cases/publish-appearance-theme.use-case';
import { TypeOrmMarketplaceAppearanceRepository } from '@/server/marketplace/appearance/outbound/adapters/typeorm-marketplace-appearance.repository';
import { CatalogEntitlementEntity } from '@/server/marketplace/catalog-publishing/domain/entities/catalog-entitlement.entity';
import { PublishedCatalogArtifactEntity } from '@/server/marketplace/catalog-publishing/domain/entities/published-catalog-artifact.entity';
import { TypeOrmCatalogPublishingRepository } from '@/server/marketplace/catalog-publishing/outbound/adapters/typeorm-catalog-publishing.repository';

for (const kind of ['theme', 'icon'] as const)
  it(`${kind} publication preserves canonical versions and authenticated ownership`, async () => {
    const db = await new DataSource({
      type: 'sqlite',
      database: ':memory:',
      synchronize: true,
      entities: [MarketplaceAppearanceThemeEntity, MarketplaceAppearanceIconEntity, PublishedCatalogArtifactEntity, CatalogEntitlementEntity],
    }).initialize();
    try {
      const repository = new TypeOrmMarketplaceAppearanceRepository(
        db.getRepository(MarketplaceAppearanceThemeEntity),
        db.getRepository(MarketplaceAppearanceIconEntity),
      );
      const store = new TypeOrmCatalogPublishingRepository(db.getRepository(PublishedCatalogArtifactEntity), db.getRepository(CatalogEntitlementEntity), {
        debug() {},
      } as never);
      const publisher = kind === 'theme' ? new PublishAppearanceThemeUseCase(repository, store) : new PublishAppearanceIconUseCase(repository, store);
      const payload = {
        name: 'QA artifact',
        description: 'Complete content',
        version: '1.2.3',
        tokens: { '--lk-bg': '#112233' },
        definition: { file: 'file' },
        assets: { 'file.svg': '<svg/>' },
        publisherId: 'spoofed',
      };
      const first = await publisher.execute(payload, 'owner');
      const artifact = await store.findArtifactByRefAndVersion(first.marketplaceId, '1.2.3');
      expect(artifact?.publisherId).toBe('owner');
      expect(artifact?.version).toBe('1.2.3');
      expect((first as { version?: string }).version).toBe('1.2.3');
      const identical = await publisher.execute({ ...payload, marketplaceId: first.marketplaceId }, 'owner');
      expect(identical.id).toBe(first.id);
      expect(await db.getRepository(PublishedCatalogArtifactEntity).count()).toBe(1);
      await expect(
        publisher.execute(
          { ...payload, marketplaceId: first.marketplaceId, tokens: { '--lk-bg': '#abcdef' }, assets: { 'file.svg': '<svg>changed</svg>' } },
          'owner',
        ),
      ).rejects.toThrow('immutable');
      const next = await publisher.execute(
        { ...payload, marketplaceId: first.marketplaceId, version: '1.2.4', tokens: { '--lk-bg': '#abcdef' }, assets: { 'file.svg': '<svg>changed</svg>' } },
        'owner',
      );
      expect(next.id).toBe(first.id);
      expect(await db.getRepository(PublishedCatalogArtifactEntity).count()).toBe(2);
      expect((await store.findArtifactByRefAndVersion(first.marketplaceId, '1.2.3'))?.id).toBe(artifact?.id);
      await expect(publisher.execute({ ...payload, marketplaceId: first.marketplaceId, version: '1.2.5' }, 'other-user')).rejects.toThrow('publisher');
      expect(await db.getRepository(PublishedCatalogArtifactEntity).count()).toBe(2);
    } finally {
      await db.destroy();
    }
  });

it('publishes new agent, agency and skill versions without changing their immutable predecessors', async () => {
  const { AgencyCatalogEntryEntity } = await import('@/server/marketplace/agency-catalog/domain/entities/agency-catalog-entry.entity');
  const { SkillCatalogEntryEntity } = await import('@/server/marketplace/skill-catalog/domain/entities/skill-catalog-entry.entity');
  const { TypeOrmAgencyCatalogRepository } = await import('@/server/marketplace/agency-catalog/outbound/adapters/typeorm-agency-catalog.repository');
  const { TypeOrmSkillCatalogRepository } = await import('@/server/marketplace/skill-catalog/outbound/adapters/typeorm-skill-catalog.repository');
  const { PublishAgencyUseCase } = await import('@/server/marketplace/agency-catalog/domain/use-cases/publish-agency.use-case');
  const { PublishSkillUseCase } = await import('@/server/marketplace/skill-catalog/domain/use-cases/publish-skill.use-case');
  const db = await new DataSource({
    type: 'sqlite',
    database: ':memory:',
    synchronize: true,
    entities: [AgencyCatalogEntryEntity, SkillCatalogEntryEntity, PublishedCatalogArtifactEntity, CatalogEntitlementEntity],
  }).initialize();
  const logger = { info() {}, debug() {} } as never;
  try {
    const store = new TypeOrmCatalogPublishingRepository(db.getRepository(PublishedCatalogArtifactEntity), db.getRepository(CatalogEntitlementEntity), logger);
    const agencies = new PublishAgencyUseCase(logger, new TypeOrmAgencyCatalogRepository(db.getRepository(AgencyCatalogEntryEntity)), store);
    const skills = new PublishSkillUseCase(logger, new TypeOrmSkillCatalogRepository(db.getRepository(SkillCatalogEntryEntity)), store);
    for (const type of ['agent', 'agency', 'skill'] as const) {
      const publish = (version: string, content: string, manifestVersion = version) =>
        type === 'skill'
          ? skills.execute('owner', {
              name: 'QA skill',
              description: content,
              version,
              files: [{ path: 'SKILL.md', content }],
              scripts: [],
              price: 0,
              currency: 'USD',
              tags: [],
            })
          : agencies.execute('owner', {
              type,
              name: `QA ${type}`,
              description: content,
              version,
              packageJson: { type, version: manifestVersion, prompt: content },
              price: 0,
              currency: 'USD',
              tags: [],
            });
      const first = await publish('1.0.0', 'original');
      const next = await publish('1.0.1', 'new version');
      expect(next.id).toBe(first.id);
      expect(next.version).toBe('1.0.1');
      expect((await store.findArtifactByRefAndVersion(first.ref, '1.0.0'))?.payload).toEqual(
        type === 'skill' ? { files: [{ path: 'SKILL.md', content: 'original' }], scripts: [] } : { type, version: '1.0.0', prompt: 'original' },
      );
      await publish('1.0.1', 'new version');
      await expect(publish('1.0.1', 'mutation')).rejects.toThrow('immutable');
      await expect(publish('1.0.0', 'mutation of prior version')).rejects.toThrow('immutable');
      if (type !== 'skill') await expect(publish('1.0.2', 'mismatch', '9.0.0')).rejects.toThrow('differs');
      else
        await expect(
          skills.execute('owner', {
            name: 'QA skill',
            description: 'mismatch',
            version: '1.0.2',
            files: [
              { path: 'SKILL.md', content: 'mismatch' },
              { path: 'manifest.json', content: JSON.stringify({ version: '9.0.0' }) },
            ],
            scripts: [],
            price: 0,
            currency: 'USD',
            tags: [],
          }),
        ).rejects.toThrow('differs');
    }
    expect(await db.getRepository(PublishedCatalogArtifactEntity).count()).toBe(6);
  } finally {
    await db.destroy();
  }
});
