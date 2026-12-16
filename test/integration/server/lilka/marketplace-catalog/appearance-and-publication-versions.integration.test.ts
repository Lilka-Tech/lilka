import 'reflect-metadata';
import { describe, expect, it } from 'bun:test';
import { createHash, randomUUID } from 'node:crypto';
import JSZip from 'jszip';
import { DataSource } from 'typeorm';
import { AppearanceIconEntity } from '@/server/lilka/icons/domain/entities/appearance-icon.entity';
import { AppearanceIconRepository } from '@/server/lilka/icons/domain/repositories/appearance-icon.repository';
import { SaveAppearanceIconUseCase } from '@/server/lilka/icons/domain/use-cases/save-appearance-icon.use-case';
import { MarketplaceInstallationEntity } from '@/server/lilka/marketplace-catalog/domain/marketplace-installation.entity';
import { AppearanceThemeEntity } from '@/server/lilka/themes/domain/entities/appearance-theme.entity';
import { AppearanceThemeRepository } from '@/server/lilka/themes/domain/repositories/appearance-theme.repository';
import { SaveAppearanceThemeUseCase } from '@/server/lilka/themes/domain/use-cases/save-appearance-theme.use-case';
import { AgencyCatalogEntryEntity } from '@/server/marketplace/agency-catalog/domain/entities/agency-catalog-entry.entity';
import { PublishAgencyUseCase } from '@/server/marketplace/agency-catalog/domain/use-cases/publish-agency.use-case';
import { TypeOrmAgencyCatalogRepository } from '@/server/marketplace/agency-catalog/outbound/adapters/typeorm-agency-catalog.repository';
import { MarketplaceAppearanceIconEntity } from '@/server/marketplace/appearance/domain/entities/marketplace-appearance-icon.entity';
import { MarketplaceAppearanceThemeEntity } from '@/server/marketplace/appearance/domain/entities/marketplace-appearance-theme.entity';
import { PublishAppearanceIconUseCase } from '@/server/marketplace/appearance/domain/use-cases/publish-appearance-icon.use-case';
import { PublishAppearanceThemeUseCase } from '@/server/marketplace/appearance/domain/use-cases/publish-appearance-theme.use-case';
import { TypeOrmMarketplaceAppearanceRepository } from '@/server/marketplace/appearance/outbound/adapters/typeorm-marketplace-appearance.repository';
import { CatalogEntitlementEntity } from '@/server/marketplace/catalog-publishing/domain/entities/catalog-entitlement.entity';
import { PublishedCatalogArtifactEntity } from '@/server/marketplace/catalog-publishing/domain/entities/published-catalog-artifact.entity';
import { TypeOrmCatalogPublishingRepository } from '@/server/marketplace/catalog-publishing/outbound/adapters/typeorm-catalog-publishing.repository';
import {
  MarketplaceDownloadTicketEntity,
  MarketplaceListingVersionEntity,
  MarketplacePackageSubmissionEntity,
} from '@/server/marketplace/marketplace/domain/entities/marketplace.entities';
import { MarketplaceService } from '@/server/marketplace/marketplace/domain/services/marketplace.service';
import { MarketplacePackageDeliveryService } from '@/server/marketplace/marketplace/domain/services/marketplace-package-delivery.service';
import { MarketplaceToolValidatorService } from '@/server/marketplace/marketplace/domain/services/marketplace-tool-validator.service';
import { SkillCatalogEntryEntity } from '@/server/marketplace/skill-catalog/domain/entities/skill-catalog-entry.entity';
import { PublishSkillUseCase } from '@/server/marketplace/skill-catalog/domain/use-cases/publish-skill.use-case';
import { TypeOrmSkillCatalogRepository } from '@/server/marketplace/skill-catalog/outbound/adapters/typeorm-skill-catalog.repository';

const logger = { info() {}, debug() {} } as never;

describe('Managed appearance atomicity and native identities', () => {
  for (const kind of ['theme', 'icon'] as const) {
    it(`${kind}: installing identical published local content reconciles identity without overwriting other drafts`, async () => {
      const entity = kind === 'theme' ? AppearanceThemeEntity : AppearanceIconEntity;
      const db = await new DataSource({
        type: 'sqlite',
        database: ':memory:',
        entities: [entity, MarketplaceInstallationEntity],
        synchronize: true,
      }).initialize();
      try {
        const rows = db.getRepository(entity as typeof AppearanceThemeEntity);
        const repository: any = kind === 'theme' ? new AppearanceThemeRepository(rows, db, logger) : new AppearanceIconRepository(rows as never, db, logger);
        const save: any = kind === 'theme' ? new SaveAppearanceThemeUseCase(repository, logger) : new SaveAppearanceIconUseCase(repository, logger);
        const content = kind === 'theme' ? { tokens: { '--lk-bg': '#123456' } } : { definition: { file: 'file.svg' }, assets: { 'file.svg': '<svg />' } };
        const original = await save.execute({ ...content, name: 'Authored here', description: 'Local author notes', activate: false });
        const installed = await save.execute({
          ...content,
          name: original.name,
          description: 'Public listing description',
          marketplaceId: 'catalog:owned',
          activate: true,
        });
        expect(installed.description).toBe('Local author notes');
        expect(installed.id).toBe(original.id);
        expect(installed.marketplaceId).toBe('catalog:owned');
        expect(installed.isActive).toBe(true);
        expect(await rows.count()).toBe(1);
        const repeated = await save.execute({ ...content, name: original.name, marketplaceId: 'catalog:owned', activate: true });
        expect(repeated.id).toBe(original.id);
        await expect(save.execute({ ...content, name: original.name, marketplaceId: 'catalog:other', activate: true })).rejects.toThrow('Já existe');
        const draft = await save.execute({ ...content, name: 'Changed locally', description: 'Keep my edits' });
        await expect(
          save.execute({
            ...content,
            ...(kind === 'theme' ? { tokens: { '--lk-bg': '#abcdef' } } : { assets: { 'file.svg': '<svg>changed</svg>' } }),
            name: draft.name,
            description: 'Published version',
            marketplaceId: 'catalog:changed',
            activate: true,
          }),
        ).rejects.toThrow('Já existe');
        expect((await rows.findOneByOrFail({ id: draft.id })).description).toBe('Keep my edits');
        expect((await rows.findOneByOrFail({ id: original.id })).isActive).toBe(true);
      } finally {
        await db.destroy();
      }
    });

    it(`${kind}: failure preserves active selection, native guard, collision and rollback of delete/fallback`, async () => {
      const entity = kind === 'theme' ? AppearanceThemeEntity : AppearanceIconEntity;
      const db = await new DataSource({
        type: 'sqlite',
        database: ':memory:',
        entities: [entity, MarketplaceInstallationEntity],
        synchronize: true,
      }).initialize();
      try {
        const rows = db.getRepository(entity as typeof AppearanceThemeEntity);
        const repository: any = kind === 'theme' ? new AppearanceThemeRepository(rows, db, logger) : new AppearanceIconRepository(rows as never, db, logger);
        const save: any = kind === 'theme' ? new SaveAppearanceThemeUseCase(repository, logger) : new SaveAppearanceIconUseCase(repository, logger);
        const defaults = kind === 'theme' ? { tokens: {} } : { definition: {}, assets: {} };
        const native = await rows.save(rows.create({ ...defaults, name: entity.DEFAULT_NAME, isActive: true } as never));
        const seedActive = async () => (await rows.find({ where: { isActive: true } })).map((x) => x.id);
        await expect(save.execute({ ...defaults, id: crypto.randomUUID(), name: 'Missing', activate: true })).rejects.toThrow('não encontrada');
        expect(await seedActive()).toEqual([native.id]);
        await expect(save.execute({ ...defaults, id: native.id, name: 'Renamed native' })).rejects.toThrow('nativa');
        await expect(save.execute({ ...defaults, name: entity.DEFAULT_NAME })).rejects.toThrow('nativa');
        const first = await save.execute({ ...defaults, name: 'Custom one', activate: true });
        const second = await save.execute({ ...defaults, name: 'Custom two', activate: false });
        await save.execute({ ...defaults, id: first.id, name: 'Renamed custom', activate: false });
        expect(await seedActive()).toEqual([first.id]);
        await expect(save.execute({ ...defaults, id: first.id, name: second.name, activate: true })).rejects.toThrow('Já existe');
        expect((await rows.findOneByOrFail({ id: first.id })).name).toBe('Renamed custom');
        expect(await seedActive()).toEqual([first.id]);
        const table = rows.metadata.tableName;
        await db.query(
          `CREATE TRIGGER owned_save_failure BEFORE UPDATE ON "${table}" WHEN NEW.id = '${second.id}' BEGIN SELECT RAISE(ABORT, 'owned save failure'); END`,
        );
        await expect(save.execute({ ...defaults, id: second.id, name: second.name, activate: true })).rejects.toThrow('owned save failure');
        expect(await seedActive()).toEqual([first.id]);
        await db.query('DROP TRIGGER owned_save_failure');
        const ledger = db.getRepository(MarketplaceInstallationEntity);
        await rows.update(first.id, { marketplaceId: 'catalog:delete' });
        await ledger.save(
          ledger.create({
            catalog: 'public',
            artifactType: kind === 'theme' ? 'theme' : 'iconTheme',
            catalogId: 'catalog:delete',
            version: '1.0.0',
            digest: 'test',
            projectScope: 'personal',
          }),
        );
        const guardedRemove = (id: string, expected: string) =>
          kind === 'theme' ? repository.deleteManagedAppearanceTheme(id, expected) : repository.deleteManagedAppearanceIcon(id, expected);
        await expect(guardedRemove(first.id, 'catalog:other')).rejects.toThrow('identity changed');
        expect(await ledger.count()).toBe(1);
        expect(await rows.findOneBy({ id: first.id })).not.toBeNull();
        const remove = (id: string) => (kind === 'theme' ? repository.deleteManagedAppearanceTheme(id) : repository.deleteManagedAppearanceIcon(id));
        await expect(remove(native.id)).rejects.toThrow('nativa');
        await db.query(
          `CREATE TRIGGER owned_fallback_failure BEFORE UPDATE ON "${table}" WHEN NEW.id = '${native.id}' AND NEW.isActive = 1 BEGIN SELECT RAISE(ABORT, 'owned fallback failure'); END`,
        );
        await expect(remove(first.id)).rejects.toThrow('owned fallback failure');
        expect(await rows.findOneBy({ id: first.id })).not.toBeNull();
        expect(await ledger.count()).toBe(1);
        expect(await seedActive()).toEqual([first.id]);
        await db.query('DROP TRIGGER owned_fallback_failure');
        await remove(first.id);
        expect(await rows.findOneBy({ id: first.id })).toBeNull();
        expect(await seedActive()).toEqual([native.id]);
        expect(await ledger.count()).toBe(0);
        expect(await rows.findOneBy({ id: second.id })).not.toBeNull();
      } finally {
        await db.destroy();
      }
    });
  }
});

describe('Marketplace artifact publication immutability and version enforcement', () => {
  for (const kind of ['theme', 'icon'] as const) {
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
        const store = new TypeOrmCatalogPublishingRepository(
          db.getRepository(PublishedCatalogArtifactEntity),
          db.getRepository(CatalogEntitlementEntity),
          logger,
        );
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
  }

  it('publishes new agent, agency and skill versions without changing their immutable predecessors', async () => {
    const db = await new DataSource({
      type: 'sqlite',
      database: ':memory:',
      synchronize: true,
      entities: [AgencyCatalogEntryEntity, SkillCatalogEntryEntity, PublishedCatalogArtifactEntity, CatalogEntitlementEntity],
    }).initialize();
    try {
      const store = new TypeOrmCatalogPublishingRepository(
        db.getRepository(PublishedCatalogArtifactEntity),
        db.getRepository(CatalogEntitlementEntity),
        logger,
      );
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

  for (const type of ['tool', 'toolPack'] as const) {
    it(`${type} submission rejects divergent manifest identity and preserves versioned artifacts`, async () => {
      const db = await new DataSource({
        type: 'sqlite',
        database: ':memory:',
        synchronize: true,
        entities: [MarketplaceDownloadTicketEntity, MarketplaceListingVersionEntity, MarketplacePackageSubmissionEntity],
      }).initialize();
      const objects = new Map<string, Uint8Array>();
      const promoted: string[] = [];
      const storage = {
        createUploadUrl: async (key: string) => key,
        readObject: async (key: string) => objects.get(key)!,
        sha256: async (key: string) => ({ digest: createHash('sha256').update(objects.get(key)!).digest('hex'), size: objects.get(key)!.length, etag: 'qa' }),
        promote: async (from: string, to: string) => {
          objects.set(to, objects.get(from)!);
          promoted.push(to);
        },
      };
      const marketplace = new MarketplaceService(db, {} as never);
      const service = new MarketplacePackageDeliveryService(db, storage as never, marketplace, {} as never, new MarketplaceToolValidatorService());
      const ref = `${type.toLowerCase()}:qa/version`;
      const sellerTenantId = randomUUID();
      const submit = async (version: string, manifestVersion = version, manifestRef = ref, content = '{}') => {
        const tool = {
          schemaVersion: 1,
          type: 'tool',
          ref: type === 'tool' ? manifestRef : 'tool:qa/child',
          name: 'QA echo',
          runtimeName: 'qa_echo',
          description: 'Version test',
          version: type === 'tool' ? manifestVersion : '0.3.0',
          inputSchema: { type: 'object' },
          executor: { type: 'script', runtime: 'typescript', entrypoint: 'index.ts', files: { 'index.ts': `console.log(${JSON.stringify(content)})` } },
        };
        const artifact =
          type === 'tool'
            ? tool
            : { schemaVersion: 1, type, ref: manifestRef, name: 'QA pack', description: 'Version test', version: manifestVersion, tools: [tool] };
        const zip = new JSZip();
        zip.file(type === 'tool' ? 'tool.json' : 'tool-pack.json', JSON.stringify({ artifact }), { date: new Date(0) });
        const bytes = await zip.generateAsync({ type: 'uint8array' });
        const digest = createHash('sha256').update(bytes).digest('hex');
        const result = await service.createSubmission({
          sellerTenantId,
          actorId: 'qa',
          idempotencyKey: `${ref}:${version}:${digest}`,
          artifactRef: ref,
          version,
          digest,
          artifactType: type,
          pluginMetadata: { artifactType: type, redistributionAttested: true },
          priceMinor: 100,
          currency: 'USD',
          licenseCode: 'MIT',
        });
        objects.set(result.submission.temporaryObjectKey, bytes);
        return service.confirmUpload(result.submission.id, sellerTenantId);
      };
      try {
        const mismatch = await submit('1.0.0', '9.0.0');
        expect(mismatch.status).toBe('rejected');
        expect(mismatch.error).toContain('version');
        const wrongRef = await submit('1.0.0', '1.0.0', 'tool:other/identity');
        expect(wrongRef.status).toBe('rejected');
        expect(wrongRef.error).toContain('ref');
        expect(promoted).toHaveLength(0);
        const first = await submit('1.0.0');
        expect(first.status).toBe('awaiting_moderation');
        const original = objects.get(first.immutableObjectKey!)!.slice();
        expect((await submit('1.0.0')).id).toBe(first.id);
        const next = await submit('1.0.1', '1.0.1', ref, '{"changed":true}');
        expect(next.status).toBe('awaiting_moderation');
        expect(next.immutableObjectKey).not.toBe(first.immutableObjectKey);
        expect(objects.get(first.immutableObjectKey!)).toEqual(original);
        const listingInput = {
          artifactRef: ref,
          version: first.version,
          sellerTenantId,
          digest: first.declaredDigest,
          priceMinor: 100,
          currency: 'USD',
          licenseCode: 'MIT',
          artifactType: type,
        };
        await marketplace.createListing(listingInput);
        await expect(marketplace.createListing({ ...listingInput, digest: next.declaredDigest })).rejects.toThrow('immutable');
        await marketplace.createListing({ ...listingInput, version: next.version, digest: next.declaredDigest });
        expect(await db.getRepository(MarketplaceListingVersionEntity).count()).toBe(2);
      } finally {
        await db.destroy();
      }
    });
  }
});
