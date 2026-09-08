import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { TaskTriggerExecutionMigrationSeed } from '@/server/lilka/tasks/outbound/seed/task-trigger-execution-migration.seed';

it('migrates an old task database before bootstrap readers and preserves rows across restart', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lilka-trigger-migration-'));
  try {
    for (let restart = 0; restart < 2; restart++) {
      const db = await new DataSource({ type: 'sqlite', database: join(dir, 'db.sqlite'), entities: [] }).initialize();
      if (!restart) {
        await db.query('CREATE TABLE task_entity (id text PRIMARY KEY, output text)');
        await db.query("INSERT INTO task_entity VALUES ('task-a', 'preserve-me')");
      }
      const reader = {
        async onApplicationBootstrap() {
          expect(await db.query('SELECT id, output, triggerExecution FROM task_entity')).toEqual([
            { id: 'task-a', output: 'preserve-me', triggerExecution: null },
          ]);
        },
      };
      const module = await Test.createTestingModule({
        providers: [{ provide: DataSource, useValue: db }, { provide: 'task-bootstrap-reader', useValue: reader }, TaskTriggerExecutionMigrationSeed],
      }).compile();
      try {
        await module.init();
        expect((await db.query('SELECT * FROM lilka_schema_migration')).length).toBe(1);
      } finally {
        await module.close();
        if (db.isInitialized) await db.destroy();
      }
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
