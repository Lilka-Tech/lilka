import { afterEach, describe, expect, it } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { HarnessSchemaMigrationSeed } from '@/server/lilka/harness/outbound/seed/harness-schema-migration.seed';

describe('HarnessSchemaMigrationSeed browser session cleanup', () => {
  let dataSource: DataSource | undefined;
  const roots: string[] = [];

  afterEach(async () => {
    if (dataSource?.isInitialized) await dataSource.destroy();
    dataSource = undefined;
    await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
  });

  it('removes persisted browser sessions, browser connectors and legacy Harness resources idempotently', async () => {
    const projectFolder = await mkdtemp(join(tmpdir(), 'lilka-browser-cleanup-'));
    roots.push(projectFolder);
    const resources = join(projectFolder, '.agents', 'resources', 'browser-sessions');
    await mkdir(resources, { recursive: true });
    await writeFile(join(resources, 'main.yaml'), 'name: Legacy browser\n', 'utf8');
    await writeFile(
      join(projectFolder, '.agents', 'manifest.yaml'),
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
    const manifest = await readFile(join(projectFolder, '.agents', 'manifest.yaml'), 'utf8');
    expect(manifest).not.toContain('browser-session');
    expect(manifest).toContain('mcp: []');
  });

  it('tolerates projects without a Harness directory', async () => {
    const projectFolder = await mkdtemp(join(tmpdir(), 'lilka-no-harness-'));
    roots.push(projectFolder);
    dataSource = new DataSource({ type: 'sqlite', database: ':memory:' });
    await dataSource.initialize();
    await dataSource.query(`CREATE TABLE connector_entity (id varchar PRIMARY KEY, providerSlug varchar NOT NULL, authMethod varchar NOT NULL)`);
    await dataSource.query(`CREATE TABLE project_entity (id varchar PRIMARY KEY, localFolderPath varchar)`);
    await dataSource.query(`CREATE TABLE provider_entity (id varchar PRIMARY KEY, configurationRequired boolean NOT NULL DEFAULT 0)`);
    await dataSource.query(`INSERT INTO project_entity (id, localFolderPath) VALUES ('project', ?)`, [projectFolder]);

    await expect(new HarnessSchemaMigrationSeed(dataSource).onModuleInit()).resolves.toBeUndefined();
  });
  it('does not revisit or mutate a Harness added to an already checked project', async () => {
    const projectFolder = await mkdtemp(join(tmpdir(), 'lilka-late-cleanup-'));
    roots.push(projectFolder);
    await mkdir(join(projectFolder, '.agents'), { recursive: true });
    const manifest = 'schemaVersion: [invalid YAML';
    await writeFile(join(projectFolder, '.agents', 'manifest.yaml'), manifest);
    dataSource = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
    await dataSource.query(`CREATE TABLE connector_entity (id varchar PRIMARY KEY, providerSlug varchar, authMethod varchar)`);
    await dataSource.query(
      `CREATE TABLE project_entity (id varchar PRIMARY KEY, localFolderPath varchar, harnessAdoptionStatus varchar, harnessSharingEnabled boolean)`,
    );
    await dataSource.query(`INSERT INTO project_entity VALUES ('late', ?, 'absent', 0)`, [projectFolder]);
    await expect(new HarnessSchemaMigrationSeed(dataSource).onModuleInit()).resolves.toBeUndefined();
    expect(await readFile(join(projectFolder, '.agents', 'manifest.yaml'), 'utf8')).toBe(manifest);
  });

  it('never inspects the default Home Harness during bootstrap', async () => {
    dataSource = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
    await dataSource.query(`CREATE TABLE connector_entity (id varchar PRIMARY KEY, providerSlug varchar, authMethod varchar)`);
    await dataSource.query(
      `CREATE TABLE project_entity (id varchar PRIMARY KEY, localFolderPath varchar, harnessAdoptionStatus varchar, harnessSharingEnabled boolean)`,
    );
    await dataSource.query(`INSERT INTO project_entity VALUES ('home', ?, 'not_checked', 0)`, [homedir()]);
    const migration = new HarnessSchemaMigrationSeed(dataSource);
    const inspected: string[] = [];
    // Intercept only the filesystem boundary; never touch the user's Home files.
    (migration as any).removeLegacyBrowserResources = async (root: string) => {
      inspected.push(root);
    };
    (migration as any).hasManifest = async (root: string) => {
      inspected.push(root);
      return false;
    };
    await migration.onModuleInit();
    expect(inspected).toEqual([]);
  });

  it('migrates only a valid own legacy Harness and persists all other discovery outcomes once', async () => {
    dataSource = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
    await dataSource.query(`CREATE TABLE connector_entity (id varchar PRIMARY KEY, providerSlug varchar, authMethod varchar)`);
    await dataSource.query(`CREATE TABLE project_entity (id varchar PRIMARY KEY, localFolderPath varchar)`);
    const expected = { own: 'adopted', foreign: 'pending_review', future: 'invalid', absent: 'absent', malformed: 'invalid' };
    for (const kind of Object.keys(expected)) {
      const root = await mkdtemp(join(tmpdir(), 'lilka-legacy-' + kind + '-'));
      roots.push(root);
      await dataSource.query(`INSERT INTO project_entity VALUES (?, ?)`, [kind, root]);
      if (kind === 'absent') continue;
      await mkdir(join(root, '.agents'));
      await writeFile(join(root, '.agents', 'workspace.yaml'), 'schemaVersion: 1\nrepositories: []\n');
      await writeFile(
        join(root, '.agents', 'manifest.yaml'),
        kind === 'malformed'
          ? 'schemaVersion: [broken'
          : JSON.stringify({
              schemaVersion: kind === 'future' ? 99 : 2,
              project: { id: kind, originId: kind === 'foreign' ? 'another-project' : kind, name: kind },
              resources: {},
              trust: { executableChanges: 'review-required', externalLinks: 'review-required' },
            }),
      );
    }
    const migration = new HarnessSchemaMigrationSeed(dataSource);
    await migration.onModuleInit();
    const rows = await dataSource.query(`SELECT id, harnessAdoptionStatus AS status, harnessSharingEnabled AS enabled FROM project_entity`);
    for (const row of rows) {
      expect(row.status).toBe(expected[row.id as keyof typeof expected]);
      expect(row.enabled).toBe(row.id === 'own' ? 1 : 0);
    }
    const absentRoot = (await dataSource.query(`SELECT localFolderPath FROM project_entity WHERE id='absent'`))[0].localFolderPath;
    await mkdir(join(absentRoot, '.agents'));
    await writeFile(join(absentRoot, '.agents', 'manifest.yaml'), 'schemaVersion: [late-invalid');
    await migration.onModuleInit();
    expect(await dataSource.query(`SELECT id, harnessAdoptionStatus AS status, harnessSharingEnabled AS enabled FROM project_entity`)).toEqual(rows);
  });

  it('recovers only dead-writer temporaries for an explicitly interrupted initialization', async () => {
    const root = await mkdtemp(join(tmpdir(), 'lilka-interrupted-init-'));
    roots.push(root);
    const harness = join(root, '.agents');
    await mkdir(join(harness, 'resources', 'commands'), { recursive: true });
    const suffix = '12345678-1234-4234-8234-123456789012.tmp';
    const dead = join(harness, 'resources', 'commands', 'probe.yaml.2147483647-' + suffix);
    const active = join(harness, 'resources', 'commands', 'active.yaml.' + process.pid + '-' + suffix);
    const userTemp = join(harness, 'resources', 'commands', 'user.tmp');
    for (const path of [dead, active, userTemp]) await writeFile(path, 'owned fixture');
    dataSource = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
    await dataSource.query(`CREATE TABLE connector_entity (id varchar PRIMARY KEY, providerSlug varchar, authMethod varchar)`);
    await dataSource.query(
      `CREATE TABLE project_entity (id varchar PRIMARY KEY, localFolderPath varchar, harnessAdoptionStatus varchar, harnessSharingEnabled boolean)`,
    );
    await dataSource.query(`INSERT INTO project_entity VALUES ('interrupted', ?, 'initializing', 0)`, [root]);
    await new HarnessSchemaMigrationSeed(dataSource).onModuleInit();
    await expect(readFile(dead)).rejects.toThrow('ENOENT');
    expect(await readFile(active, 'utf8')).toBe('owned fixture');
    expect(await readFile(userTemp, 'utf8')).toBe('owned fixture');
    expect(await dataSource.query(`SELECT harnessAdoptionStatus AS status, harnessSharingEnabled AS enabled FROM project_entity`)).toEqual([
      { status: 'absent', enabled: 0 },
    ]);
  });
});
