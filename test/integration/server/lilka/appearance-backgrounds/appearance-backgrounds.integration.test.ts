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
  DeleteAppearanceBackgroundUseCase,
  QueryActiveAppearanceBackgroundUseCase,
  QueryAppearanceBackgroundsUseCase,
  SaveAppearanceBackgroundUseCase,
} from '@/server/lilka/appearance-backgrounds/domain/use-cases/appearance-background.use-cases';
import { AppearanceBackgroundSeed } from '@/server/lilka/appearance-backgrounds/outbound/seed/appearance-background.seed';
import { createTestApp } from '../setup';

let app: any;

beforeAll(async () => {
  ({ app } = await createTestApp([AppearanceBackgroundsModule]));
});

afterAll(async () => {
  await app.close();
});

describe('appearance backgrounds integration', () => {
  it('seeds builtins idempotently and keeps no-effect active', async () => {
    const queryAll = app.get(QueryAppearanceBackgroundsUseCase);
    const queryActive = app.get(QueryActiveAppearanceBackgroundUseCase);
    const seed = app.get(AppearanceBackgroundSeed);
    expect((await queryAll.execute()).length).toBe(18);
    expect((await queryActive.execute()).definition.effect).toBe('none');

    await seed.onModuleInit();
    expect((await queryAll.execute()).length).toBe(18);
  });

  it('saves independently, activates transactionally, and protects the active item', async () => {
    const save = app.get(SaveAppearanceBackgroundUseCase);
    const activate = app.get(ActivateAppearanceBackgroundUseCase);
    const remove = app.get(DeleteAppearanceBackgroundUseCase);
    const repository = app.get(AppearanceBackgroundRepository);
    const custom = await save.execute({
      name: 'Integration custom',
      definition: {
        manifestVersion: '1.0',
        effect: 'particles',
        kind: 'ambient',
        renderer: 'canvas2d',
        colors: ['#8f46c7'],
        opacity: 0.2,
        scale: 24,
        intensity: 0.5,
        speed: 0.4,
        reactive: false,
      },
    });

    await activate.execute(custom.id);
    expect((await repository.findActive()).id).toBe(custom.id);
    expect(remove.execute(custom.id)).rejects.toThrow('Active appearance background cannot be deleted');
    expect((await repository.list()).filter((item) => item.isActive)).toHaveLength(1);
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

      expect((await repository.list()).length).toBe(18);
      expect((await repository.findActive()).definition.effect).toBe('none');
    } finally {
      if (dataSource.isInitialized) await dataSource.destroy();
      await rm(directory, { recursive: true, force: true });
    }
  });
});
