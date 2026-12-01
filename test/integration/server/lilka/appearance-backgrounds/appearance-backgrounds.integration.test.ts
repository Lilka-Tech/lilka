import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DataSource } from 'typeorm';
import { AppearanceBackgroundsModule } from '@/server/lilka/appearance-backgrounds/appearance-backgrounds.module';
import { AppearanceBackgroundEntity } from '@/server/lilka/appearance-backgrounds/domain/entities/appearance-background.entity';
import { AppearanceBackgroundRepository } from '@/server/lilka/appearance-backgrounds/domain/repositories/appearance-background.repository';
import {
  ActivateAppearanceBackgroundUseCase,
  QueryActiveAppearanceBackgroundUseCase,
  QueryAppearanceBackgroundsUseCase,
} from '@/server/lilka/appearance-backgrounds/domain/use-cases/appearance-background.use-cases';
import {
  AppearanceBackgroundSeed,
  BUILTIN_BACKGROUND_PRESET_COUNT,
  BUILTIN_BACKGROUND_PRESETS,
  DEFAULT_ACTIVE_BACKGROUND_NAME,
} from '@/server/lilka/appearance-backgrounds/outbound/seed/appearance-background.seed';
import { createTestApp } from '../setup';

let app: any;

beforeAll(async () => {
  ({ app } = await createTestApp([AppearanceBackgroundsModule]));
});

afterAll(async () => {
  await app.close();
});

describe('appearance backgrounds integration', () => {
  it('seeds builtins idempotently and keeps the default background active', async () => {
    const queryAll = app.get(QueryAppearanceBackgroundsUseCase);
    const queryActive = app.get(QueryActiveAppearanceBackgroundUseCase);
    const seed = app.get(AppearanceBackgroundSeed);
    expect((await queryAll.execute()).length).toBe(BUILTIN_BACKGROUND_PRESET_COUNT);
    expect((await queryActive.execute()).name).toBe(DEFAULT_ACTIVE_BACKGROUND_NAME);

    await seed.onModuleInit();
    expect((await queryAll.execute()).length).toBe(BUILTIN_BACKGROUND_PRESET_COUNT);
  });

  it('activates transactionally and keeps a single active background', async () => {
    const activate = app.get(ActivateAppearanceBackgroundUseCase);
    const repository = app.get(AppearanceBackgroundRepository);
    const grid = (await repository.list()).find((item) => item.name === 'Grade técnica');
    expect(grid).toBeDefined();

    await activate.execute(grid!.id);
    expect((await repository.findActive()).id).toBe(grid!.id);
    expect((await repository.list()).filter((item) => item.isActive)).toHaveLength(1);
  });

  it('preserves user and marketplace backgrounds across bootstrap', async () => {
    const repository = app.get(AppearanceBackgroundRepository);
    const seed = app.get(AppearanceBackgroundSeed);
    const queryAll = app.get(QueryAppearanceBackgroundsUseCase);
    const definition = BUILTIN_BACKGROUND_PRESETS[1]!.definition;
    const custom = await repository.create({
      name: 'Fundo do usuário',
      description: null,
      definition,
      preview: null,
      marketplaceId: null,
      isBuiltin: false,
      isActive: false,
    });
    const installed = await repository.create({
      name: 'Fundo do marketplace',
      description: null,
      definition,
      preview: null,
      marketplaceId: 'marketplace-background-1',
      isBuiltin: false,
      isActive: false,
    });

    await seed.onModuleInit();
    await seed.onModuleInit();

    expect(await repository.findById(custom.id)).toBeDefined();
    expect(await repository.findById(installed.id)).toBeDefined();
    const names = (await queryAll.execute()).map((item) => item.name);
    expect(names).toContain('Fundo do usuário');
    expect(names).toContain('Fundo do marketplace');
  });

  it('bootstraps idempotently on a representative existing SQLite database', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'lilka-background-db-'));
    const database = path.join(directory, 'existing.db');
    const dataSource = new DataSource({ type: 'sqlite', database, entities: [AppearanceBackgroundEntity], synchronize: false });
    try {
      await dataSource.initialize();
      await dataSource.query('CREATE TABLE representative_existing_install (id integer PRIMARY KEY)');
      const repository = new AppearanceBackgroundRepository(dataSource.getRepository(AppearanceBackgroundEntity), dataSource);
      const seed = new AppearanceBackgroundSeed(dataSource, repository);

      await seed.onModuleInit();
      await seed.onModuleInit();

      expect((await repository.list()).length).toBe(BUILTIN_BACKGROUND_PRESET_COUNT);
      expect((await repository.findActive()).name).toBe(DEFAULT_ACTIVE_BACKGROUND_NAME);
    } finally {
      if (dataSource.isInitialized) await dataSource.destroy();
      await rm(directory, { recursive: true, force: true });
    }
  });
});
