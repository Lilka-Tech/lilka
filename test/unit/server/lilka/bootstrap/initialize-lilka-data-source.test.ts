import { afterEach, describe, expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { initializeLilkaDataSource } from '@/server/lilka/bootstrap/initialize-lilka-data-source';
import { HookActionEntity } from '@/server/lilka/hooks/domain/entities/hook-action.entity';
import { HookDefinitionEntity } from '@/server/lilka/hooks/domain/entities/hook-definition.entity';

describe('initializeLilkaDataSource additive SQLite schema reconciliation', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    for (const dir of tempDirs.splice(0)) {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('adds missing entity columns like hook_action_entity.parallel on existing databases without rebuilding tables', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'lilka-schema-sync-'));
    tempDirs.push(dir);
    const dbPath = join(dir, 'lilka.db');

    const seedDs = new DataSource({
      type: 'sqlite',
      database: dbPath,
      synchronize: false,
      entities: [],
    });
    await seedDs.initialize();
    await seedDs.query(`
      CREATE TABLE hook_definition_entity (
        id varchar PRIMARY KEY NOT NULL,
        ownerType varchar NOT NULL,
        ownerId varchar NOT NULL,
        event varchar NOT NULL,
        resolution varchar NOT NULL DEFAULT ('compose'),
        enabled boolean NOT NULL DEFAULT (1),
        "order" integer NOT NULL DEFAULT (0),
        condition text,
        decisionPrelude text,
        revision integer NOT NULL DEFAULT (1),
        migrationSource text,
        createdAt datetime NOT NULL DEFAULT (datetime('now')),
        updatedAt datetime NOT NULL DEFAULT (datetime('now'))
      )
    `);
    await seedDs.query(`
      CREATE TABLE hook_action_entity (
        id varchar PRIMARY KEY NOT NULL,
        hookDefinitionId varchar NOT NULL,
        kind varchar NOT NULL,
        enabled boolean NOT NULL DEFAULT (1),
        "order" integer NOT NULL DEFAULT (0),
        condition text,
        config text NOT NULL,
        failurePolicy text NOT NULL,
        revision integer NOT NULL DEFAULT (1),
        createdAt datetime NOT NULL DEFAULT (datetime('now')),
        updatedAt datetime NOT NULL DEFAULT (datetime('now'))
      )
    `);
    await seedDs.query(`INSERT INTO hook_definition_entity (id, ownerType, ownerId, event) VALUES ('def-1', 'project', 'proj-1', 'tool_calling_before')`);
    await seedDs.query(
      `INSERT INTO hook_action_entity (id, hookDefinitionId, kind, config, failurePolicy) VALUES ('act-1', 'def-1', 'transform', '{}', '{"kind":"continue"}')`,
    );
    await seedDs.destroy();

    const upgraded = await initializeLilkaDataSource({
      type: 'sqlite',
      database: dbPath,
      synchronize: false,
      entities: [HookDefinitionEntity, HookActionEntity],
    });
    try {
      const definitions = await upgraded.getRepository(HookDefinitionEntity).find({ relations: { actions: true } });
      expect(definitions).toHaveLength(1);
      expect(definitions[0]?.actions).toHaveLength(1);
      expect(Boolean(definitions[0]?.actions[0]?.parallel)).toBe(false);
    } finally {
      await upgraded.destroy();
    }
  });
});
