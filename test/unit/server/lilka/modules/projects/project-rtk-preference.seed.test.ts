import { afterEach, describe, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { ProjectRtkPreferenceSeed } from '@/server/lilka/projects/outbound/seed/project-rtk-preference.seed';
import { createPinoLoggerMock } from '../../../../../utils/logger.mock';

describe('ProjectRtkPreferenceSeed', () => {
  let dataSource: DataSource | undefined;

  afterEach(async () => {
    if (dataSource?.isInitialized) await dataSource.destroy();
  });

  it('adds useRtk with a disabled default and remains idempotent', async () => {
    dataSource = new DataSource({ type: 'sqlite', database: ':memory:' });
    await dataSource.initialize();
    await dataSource.query('CREATE TABLE project_entity (id varchar PRIMARY KEY NOT NULL, name varchar NOT NULL)');
    await dataSource.query("INSERT INTO project_entity(id, name) VALUES ('project-1', 'Existing')");
    const seed = new ProjectRtkPreferenceSeed(dataSource, createPinoLoggerMock() as any);

    await seed.runPostListenBootstrap();
    await seed.runPostListenBootstrap();

    const columns = (await dataSource.query('PRAGMA table_info("project_entity")')) as Array<{ name: string }>;
    const rows = (await dataSource.query("SELECT useRtk FROM project_entity WHERE id = 'project-1'")) as Array<{ useRtk: number }>;
    expect(columns.some((column) => column.name === 'useRtk')).toBe(true);
    expect(rows[0]?.useRtk).toBe(0);
  });
});
