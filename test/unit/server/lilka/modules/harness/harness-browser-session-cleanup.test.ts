import { afterEach, describe, expect, it } from 'bun:test';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { HarnessSchemaMigrationSeed } from '@/server/lilka/harness/outbound/seed/harness-schema-migration.seed';

describe('HarnessSchemaMigrationSeed browser session cleanup', () => {
  let dataSource: DataSource | undefined;

  afterEach(async () => {
    if (dataSource?.isInitialized) await dataSource.destroy();
    dataSource = undefined;
  });

  it('removes persisted browser sessions, browser connectors and legacy Harness resources idempotently', async () => {
    const projectFolder = await mkdtemp(join(tmpdir(), 'lilka-browser-cleanup-'));
    const resources = join(projectFolder, '.lilka', 'resources', 'browser-sessions');
    await mkdir(resources, { recursive: true });
    await writeFile(join(resources, 'main.yaml'), 'name: Legacy browser\n', 'utf8');
    await writeFile(
      join(projectFolder, '.lilka', 'manifest.yaml'),
      [
        'schemaVersion: 2',
        'project:',
        '  id: cleanup',
        '  name: Cleanup',
        'resources:',
        '  browser-session:',
        '    - id: main',
        '      path: resources/browser-sessions/main.yaml',
        '  mcp: []',
        'trust:',
        '  executableChanges: review-required',
        '  externalLinks: review-required',
        '',
      ].join('\n'),
      'utf8',
    );

    dataSource = new DataSource({ type: 'sqlite', database: ':memory:' });
    await dataSource.initialize();
    await dataSource.query(`CREATE TABLE connector_entity (id varchar PRIMARY KEY, providerSlug varchar NOT NULL, authMethod varchar NOT NULL)`);
    await dataSource.query(`CREATE TABLE project_entity (id varchar PRIMARY KEY, localFolderPath varchar)`);
    await dataSource.query(`CREATE TABLE browse_session_entity (id varchar PRIMARY KEY)`);
    await dataSource.query(`CREATE TABLE provider_entity (id varchar PRIMARY KEY, configurationRequired boolean NOT NULL DEFAULT 0)`);
    await dataSource.query(`INSERT INTO project_entity (id, localFolderPath) VALUES ('project', ?)`, [projectFolder]);
    await dataSource.query(`INSERT INTO connector_entity (id, providerSlug, authMethod) VALUES ('browser', 'whatsapp', 'browser_session')`);
    await dataSource.query(`INSERT INTO connector_entity (id, providerSlug, authMethod) VALUES ('mcp', 'jira', 'oauth')`);
    await dataSource.query(`INSERT INTO browse_session_entity (id) VALUES ('legacy')`);

    const migration = new HarnessSchemaMigrationSeed(dataSource);
    await migration.onModuleInit();
    await migration.onModuleInit();

    expect(await dataSource.query(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'browse_session_entity'`)).toHaveLength(0);
    expect(await dataSource.query(`SELECT id FROM connector_entity ORDER BY id`)).toEqual([{ id: 'mcp' }]);
    expect(await Bun.file(resources).exists()).toBe(false);
    const manifest = await readFile(join(projectFolder, '.lilka', 'manifest.yaml'), 'utf8');
    expect(manifest).not.toContain('browser-session');
    expect(manifest).toContain('mcp: []');
  });

  it('tolerates projects without a Harness directory', async () => {
    const projectFolder = await mkdtemp(join(tmpdir(), 'lilka-no-harness-'));
    dataSource = new DataSource({ type: 'sqlite', database: ':memory:' });
    await dataSource.initialize();
    await dataSource.query(`CREATE TABLE connector_entity (id varchar PRIMARY KEY, providerSlug varchar NOT NULL, authMethod varchar NOT NULL)`);
    await dataSource.query(`CREATE TABLE project_entity (id varchar PRIMARY KEY, localFolderPath varchar)`);
    await dataSource.query(`CREATE TABLE provider_entity (id varchar PRIMARY KEY, configurationRequired boolean NOT NULL DEFAULT 0)`);
    await dataSource.query(`INSERT INTO project_entity (id, localFolderPath) VALUES ('project', ?)`, [projectFolder]);

    await expect(new HarnessSchemaMigrationSeed(dataSource).onModuleInit()).resolves.toBeUndefined();
  });
});
