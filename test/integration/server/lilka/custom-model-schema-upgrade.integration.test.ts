import 'reflect-metadata';
import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Test } from '@nestjs/testing';
import { getRepositoryToken, TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { CUSTOM_MODELS_SCHEMA_MIGRATION_ID, initializeLilkaDataSource, migrateCustomModelSchema } from '@/server/lilka/bootstrap/initialize-lilka-data-source';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';

const entities = [ModelEntity, ProviderEntity];

test('upgrades an existing database before its first model/provider repository query and preserves data across restarts', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lilka-custom-schema-'));
  const database = join(directory, 'legacy.sqlite');
  let db: DataSource | undefined;
  try {
    db = await new DataSource({ type: 'sqlite', database, entities, synchronize: true }).initialize();
    const provider = await db.getRepository(ProviderEntity).save({ name: 'openai', baseUrl: 'https://synthetic.invalid', apiKey: 'synthetic-existing-key' });
    const model = await db.getRepository(ModelEntity).save({ provider, name: 'synthetic-model' });
    await db.query('ALTER TABLE model_entity DROP COLUMN executionSequence');
    await db.query('ALTER TABLE model_entity DROP COLUMN routerConfig');
    await db.query('ALTER TABLE provider_entity DROP COLUMN credentials');
    await db.destroy();
    db = await initializeLilkaDataSource({ type: 'sqlite', database, entities, synchronize: false });
    const loaded = await db.getRepository(ModelEntity).findOneOrFail({ where: { id: model.id }, relations: ['provider'] });
    expect(loaded.executionSequence).toBeNull();
    expect(loaded.routerConfig).toBeNull();
    expect(loaded.provider.credentials).toBeNull();
    expect(loaded.provider.apiKey).toBe('synthetic-existing-key');
    const route = [{ type: 'model' as const, id: model.id }];
    const credentials = [{ id: '00000000-0000-4000-8000-000000000001', name: 'Synthetic Work', apiKey: 'synthetic-extra-key' }];
    await db.getRepository(ModelEntity).update(model.id, { executionSequence: route });
    const router = {
      version: 1 as const,
      candidates: route,
      decisionModel: route[0],
      mode: 'select' as const,
      timeoutMs: 1000,
      decisionTimeoutMs: 1000,
      maxOutputTokens: 1000,
      criteria: 'Correção',
    };
    const customProvider = await db.getRepository(ProviderEntity).save({ name: 'custom-models', baseUrl: '' });
    const custom = await db.getRepository(ModelEntity).save({ name: 'Persisted router', provider: customProvider, routerConfig: router });
    await db.getRepository(ProviderEntity).update(provider.id, { credentials });
    await migrateCustomModelSchema(db);
    await db.destroy();
    db = await initializeLilkaDataSource({ type: 'sqlite', database, entities, synchronize: false });
    const restarted = await db.getRepository(ModelEntity).findOneOrFail({ where: { id: model.id }, relations: ['provider'] });
    expect(restarted.executionSequence).toEqual(route);
    expect((await db.getRepository(ModelEntity).findOneByOrFail({ id: custom.id })).routerConfig).toEqual(router);
    expect(restarted.provider.credentials).toEqual(credentials);
    expect(restarted.provider.apiKey).toBe('synthetic-existing-key');
    const migrations = await db.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [CUSTOM_MODELS_SCHEMA_MIGRATION_ID]);
    expect(migrations).toHaveLength(1);
    expect(await db.query('PRAGMA quick_check')).toEqual([{ quick_check: 'ok' }]);
  } finally {
    if (db?.isInitialized) await db.destroy();
    await rm(directory, { recursive: true, force: true });
  }
});

test('fresh databases and partially upgraded schemas converge without replacing existing column data', async () => {
  const db = await initializeLilkaDataSource({ type: 'sqlite', database: ':memory:', entities, synchronize: true });
  try {
    const provider = await db.getRepository(ProviderEntity).save({
      name: 'openai',
      baseUrl: 'https://synthetic.invalid',
      credentials: [{ id: '00000000-0000-4000-8000-000000000001', name: 'Synthetic', apiKey: 'synthetic-key' }],
    });
    await db.query('ALTER TABLE model_entity DROP COLUMN executionSequence');
    await db.query('ALTER TABLE model_entity DROP COLUMN routerConfig');
    await migrateCustomModelSchema(db);
    expect((await db.query('PRAGMA table_info(model_entity)')).some((column: { name: string }) => column.name === 'executionSequence')).toBe(true);
    expect((await db.query('PRAGMA table_info(model_entity)')).some((column: { name: string }) => column.name === 'routerConfig')).toBe(true);
    expect((await db.getRepository(ProviderEntity).findOneByOrFail({ id: provider.id })).credentials).toEqual(provider.credentials);
  } finally {
    await db.destroy();
  }
});

test('Nest eager repository consumers see repaired schema before module lifecycle hooks', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lilka-schema-nest-'));
  const database = join(directory, 'legacy.sqlite');
  let context: Awaited<ReturnType<ReturnType<typeof Test.createTestingModule>['compile']>> | undefined;
  try {
    const legacy = await new DataSource({ type: 'sqlite', database, entities, synchronize: true }).initialize();
    const provider = await legacy
      .getRepository(ProviderEntity)
      .save({ name: 'openai', baseUrl: 'https://synthetic.invalid', apiKey: 'synthetic-existing-key' });
    await legacy.getRepository(ModelEntity).save({ provider, name: 'synthetic-model' });
    await legacy.query('ALTER TABLE model_entity DROP COLUMN executionSequence');
    await legacy.query('ALTER TABLE provider_entity DROP COLUMN credentials');
    await legacy.destroy();
    context = await Test.createTestingModule({
      imports: [
        TypeOrmModule.forRootAsync({
          dataSourceFactory: initializeLilkaDataSource,
          useFactory: () => ({ type: 'sqlite' as const, database, synchronize: false, autoLoadEntities: true, retryAttempts: 1 }),
        }),
        TypeOrmModule.forFeature(entities),
      ],
      providers: [
        {
          provide: 'eager-model-read',
          inject: [getRepositoryToken(ModelEntity)],
          useFactory: (repository: ReturnType<DataSource['getRepository']>) => repository.find({ relations: ['provider'] }),
        },
      ],
    }).compile();
    const firstRead = context.get<ModelEntity[]>('eager-model-read');
    expect(firstRead).toHaveLength(1);
    expect(firstRead[0].executionSequence).toBeNull();
    expect(firstRead[0].provider.apiKey).toBe('synthetic-existing-key');
  } finally {
    await context?.close();
    await rm(directory, { recursive: true, force: true });
  }
});
