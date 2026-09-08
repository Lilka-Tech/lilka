import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { migratePersonalExecutionTraces } from '@/server/lilka/execution-traces/outbound/seed/personal-execution-trace-migration';

it('upgrades project-only traces without losing child evidence and is repeatable', async () => {
  const db = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
  try {
    await db.query('CREATE TABLE execution_trace_entity (id varchar PRIMARY KEY, projectId varchar NOT NULL, taskId varchar, payload text)');
    await db.query('CREATE TABLE trace_child (id varchar PRIMARY KEY, traceId varchar REFERENCES execution_trace_entity(id) ON DELETE CASCADE, payload text)');
    await db.query("INSERT INTO execution_trace_entity VALUES ('trace', 'project', 'task', 'original')");
    await db.query("INSERT INTO trace_child VALUES ('child', 'trace', 'private evidence')");
    await db.query(
      "CREATE TRIGGER preserve_trace_rule BEFORE INSERT ON execution_trace_entity WHEN NEW.id = 'forbidden' BEGIN SELECT RAISE(ABORT, 'preserved rule'); END",
    );
    await migratePersonalExecutionTraces(db);
    await migratePersonalExecutionTraces(db);
    expect(await db.query('SELECT * FROM trace_child')).toEqual([{ id: 'child', traceId: 'trace', payload: 'private evidence' }]);
    expect(await db.query("SELECT projectId, payload, principalId FROM execution_trace_entity WHERE id = 'trace'")).toEqual([
      { projectId: 'project', payload: 'original', principalId: null },
    ]);
    await db.query("INSERT INTO execution_trace_entity(id, projectId, principalId) VALUES ('personal', NULL, 'user')");
    expect((await db.query("SELECT principalId FROM execution_trace_entity WHERE id = 'personal'"))[0].principalId).toBe('user');
    expect(await db.query('PRAGMA foreign_keys')).toEqual([{ foreign_keys: 1 }]);
    expect(await db.query('PRAGMA foreign_key_check')).toEqual([]);
    await expect(db.query("INSERT INTO trace_child VALUES ('foreign', 'missing', 'x')")).rejects.toThrow();
    await expect(db.query("INSERT INTO execution_trace_entity(id) VALUES ('forbidden')")).rejects.toThrow('preserved rule');
  } finally {
    await db.destroy();
  }
});

it('rolls the schema and evidence back when the personal migration marker cannot commit', async () => {
  const db = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
  try {
    await db.query('CREATE TABLE execution_trace_entity (id varchar PRIMARY KEY, projectId varchar NOT NULL, taskId varchar)');
    await db.query("INSERT INTO execution_trace_entity VALUES ('trace', 'project', 'task')");
    await db.query('CREATE TABLE lilka_schema_migration (id varchar PRIMARY KEY, appliedAt datetime, metadata text)');
    await db.query("CREATE TRIGGER reject_marker BEFORE INSERT ON lilka_schema_migration BEGIN SELECT RAISE(ABORT, 'marker failed'); END");
    await expect(migratePersonalExecutionTraces(db)).rejects.toThrow('marker failed');
    const columns = await db.query('PRAGMA table_info(execution_trace_entity)');
    expect(columns.find((column: any) => column.name === 'projectId').notnull).toBe(1);
    expect(columns.some((column: any) => column.name === 'principalId')).toBe(false);
    expect(await db.query('SELECT * FROM execution_trace_entity')).toEqual([{ id: 'trace', projectId: 'project', taskId: 'task' }]);
    expect(await db.query('PRAGMA foreign_keys')).toEqual([{ foreign_keys: 1 }]);
    expect(await db.query('SELECT * FROM lilka_schema_migration')).toEqual([]);
  } finally {
    await db.destroy();
  }
});
