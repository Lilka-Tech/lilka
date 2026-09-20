import { afterEach, describe, expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { AGENCY_GRAPH_MIGRATION_ID, AgencyGraphMigrationSeed } from '@/server/lilka/steps/outbound/seed/agency-graph-migration.seed';

const temporaryDirectories: string[] = [];
afterEach(async () => Promise.all(temporaryDirectories.splice(0).map((path) => rm(path, { recursive: true, force: true }))));

async function legacyDatabase(): Promise<{ dataSource: DataSource; path: string }> {
  const directory = await mkdtemp(join(tmpdir(), 'lilka-agency-graph-'));
  temporaryDirectories.push(directory);
  const path = join(directory, 'lilka.db');
  const dataSource = new DataSource({ type: 'sqlite', database: path });
  await dataSource.initialize();
  await dataSource.query('CREATE TABLE agency_entity (id varchar PRIMARY KEY NOT NULL, name varchar NOT NULL)');
  await dataSource.query(
    'CREATE TABLE step_entity (id varchar PRIMARY KEY NOT NULL, agencyId varchar NOT NULL, name varchar NOT NULL, "order" integer NOT NULL, parentId varchar, agentId varchar, subAgencyId varchar, stepKind varchar, allowedNextStepIds text)',
  );
  return { dataSource, path };
}

describe('AgencyGraphMigrationSeed', () => {
  it('backs up, selects Executor, removes order, and is idempotent', async () => {
    const { dataSource, path } = await legacyDatabase();
    const agencyId = 'c1238674-3ee5-4fa4-b79d-a47da6565dfb';
    await dataSource.query('INSERT INTO agency_entity(id, name) VALUES (?, ?)', [agencyId, 'Incident']);
    for (const step of [
      ['executor', 'Executor', 40, 'agent-1', JSON.stringify(['connector'])],
      ['connector', 'Novo passo', 10, null, JSON.stringify(['evaluator'])],
      ['evaluator', 'Avaliador', 0, 'agent-2', '[]'],
    ] as const) {
      await dataSource.query(
        'INSERT INTO step_entity(id, agencyId, name, "order", parentId, agentId, stepKind, allowedNextStepIds) VALUES (?, ?, ?, ?, NULL, ?, ?, ?)',
        [step[0], agencyId, step[1], step[2], step[3], 'normal', step[4]],
      );
    }
    const seed = new AgencyGraphMigrationSeed(dataSource, { warn: () => undefined } as never);
    await seed.runPostListenBootstrap();
    await seed.runPostListenBootstrap();

    expect((await dataSource.query('SELECT entryStepId FROM agency_entity'))[0].entryStepId).toBe('executor');
    expect((await dataSource.query('PRAGMA table_info("step_entity")')).some((column: { name: string }) => column.name === 'order')).toBe(false);
    expect(await dataSource.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [AGENCY_GRAPH_MIGRATION_ID])).toHaveLength(1);
    expect(await Bun.file(`${path}.pre-step-order-removal.bak`).exists()).toBe(true);
    await dataSource.destroy();
  });

  it('records a deterministic entry for disconnected graphs without inventing routes', async () => {
    const { dataSource } = await legacyDatabase();
    await dataSource.query('INSERT INTO agency_entity(id, name) VALUES (?, ?)', ['self', 'Self Improvement']);
    for (const id of ['root-b', 'root-a']) {
      await dataSource.query(
        'INSERT INTO step_entity(id, agencyId, name, "order", parentId, agentId, stepKind, allowedNextStepIds) VALUES (?, ?, ?, ?, NULL, ?, ?, ?)',
        [id, 'self', id, 1, `agent-${id}`, 'normal', '[]'],
      );
    }
    const warnings: string[] = [];
    await new AgencyGraphMigrationSeed(dataSource, { warn: (message: string) => warnings.push(message) } as never).runPostListenBootstrap();

    expect((await dataSource.query('SELECT entryStepId FROM agency_entity'))[0].entryStepId).toBe('root-a');
    expect(warnings.join('\n')).toContain('Self Improvement');
    expect(
      (await dataSource.query('SELECT allowedNextStepIds FROM step_entity')).every((row: { allowedNextStepIds: string }) => row.allowedNextStepIds === '[]'),
    ).toBe(true);
    await dataSource.destroy();
  });
});
