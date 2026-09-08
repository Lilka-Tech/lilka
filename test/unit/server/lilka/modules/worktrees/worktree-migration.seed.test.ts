import { afterEach, describe, expect, it } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { LEGACY_WORKSPACE_CLEANUP_ID, legacyTigRoot, WorktreeMigrationSeed } from '@/server/lilka/worktrees/outbound/seed/worktree-migration.seed';

const roots: string[] = [];
const logger = { info() {}, warn() {}, error() {}, debug() {} } as never;

async function database() {
  const dataSource = new DataSource({ type: 'sqlite', database: ':memory:', entities: [], synchronize: false });
  await dataSource.initialize();
  for (const table of ['project_entity', 'conversation_entity', 'task_entity', 'task_comment_entity']) {
    await dataSource.query(`CREATE TABLE ${table} (id varchar PRIMARY KEY, tigRootId varchar, autoIntegrateConversations boolean)`);
  }
  return dataSource;
}

async function git(cwd: string, ...args: string[]) {
  const child = Bun.spawn(['git', ...args], { cwd, stdout: 'pipe', stderr: 'pipe' });
  const [stdout, stderr, exitCode] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  if (exitCode !== 0) throw new Error(stderr || stdout);
  return stdout.trim();
}

afterEach(async () => {
  delete process.env.LILKA_LEGACY_TIG_ROOT;
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe('WorktreeMigrationSeed', () => {
  it('resolves legacy discovery inside the selected data profile unless explicitly overridden', () => {
    const previousData = process.env.LILKA_DATA_DIR;
    const previousLegacy = process.env.LILKA_LEGACY_TIG_ROOT;
    try {
      process.env.LILKA_DATA_DIR = join(tmpdir(), 'lilka-isolated-profile');
      delete process.env.LILKA_LEGACY_TIG_ROOT;
      expect(legacyTigRoot()).toBe(join(tmpdir(), 'lilka-isolated-profile', 'tig'));
      process.env.LILKA_LEGACY_TIG_ROOT = join(tmpdir(), 'explicit-legacy');
      expect(legacyTigRoot()).toBe(join(tmpdir(), 'explicit-legacy'));
      delete process.env.LILKA_LEGACY_TIG_ROOT;
      process.env.LILKA_DATA_DIR = 'relative-profile';
      expect(() => legacyTigRoot()).toThrow('absolute');
    } finally {
      if (previousData === undefined) delete process.env.LILKA_DATA_DIR;
      else process.env.LILKA_DATA_DIR = previousData;
      if (previousLegacy === undefined) delete process.env.LILKA_LEGACY_TIG_ROOT;
      else process.env.LILKA_LEGACY_TIG_ROOT = previousLegacy;
    }
  });

  it('contracts a clean legacy schema transactionally and is idempotent', async () => {
    const dataSource = await database();
    await dataSource.query('CREATE TABLE tig_root_entity (id varchar PRIMARY KEY)');
    await dataSource.query('CREATE TABLE change_scope_entity (id varchar PRIMARY KEY)');
    process.env.LILKA_LEGACY_TIG_ROOT = join(tmpdir(), `missing-tig-${crypto.randomUUID()}`);
    const seed = new WorktreeMigrationSeed(dataSource, logger);
    await seed.onModuleInit();
    await seed.onModuleInit();
    const tables = (await dataSource.query("SELECT name FROM sqlite_master WHERE type='table'")) as Array<{ name: string }>;
    expect(tables.map(({ name }) => name)).not.toContain('tig_root_entity');
    expect(tables.map(({ name }) => name)).not.toContain('change_scope_entity');
    const columns = (await dataSource.query('PRAGMA table_info(project_entity)')) as Array<{ name: string }>;
    expect(columns.map(({ name }) => name)).not.toContain('tigRootId');
    expect(columns.map(({ name }) => name)).not.toContain('autoIntegrateConversations');
    expect(await dataSource.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [LEGACY_WORKSPACE_CLEANUP_ID])).toHaveLength(1);
    await dataSource.destroy();
  });

  it('reports a dirty worktree and preserves the legacy schema and directory', async () => {
    const dataSource = await database();
    await dataSource.query('CREATE TABLE tig_session_entity (id varchar PRIMARY KEY, workspacePath varchar, status varchar)');
    const repository = await mkdtemp(join(tmpdir(), 'lilka-migration-repo-'));
    const tigRoot = await mkdtemp(join(tmpdir(), 'lilka-migration-tig-'));
    roots.push(repository, tigRoot);
    await git(repository, 'init', '-b', 'main');
    await git(repository, 'config', 'user.email', 'test@lilka.local');
    await git(repository, 'config', 'user.name', 'Lilka Test');
    await writeFile(join(repository, 'base.txt'), 'base\n');
    await git(repository, 'add', '.');
    await git(repository, 'commit', '-m', 'initial');
    const worktree = join(tigRoot, 'dirty');
    await git(repository, 'worktree', 'add', '-b', 'refs-test', worktree, 'main');
    await writeFile(join(worktree, 'dirty.txt'), 'dirty\n');
    await dataSource.query('INSERT INTO tig_session_entity(id, workspacePath, status) VALUES (?, ?, ?)', ['1', worktree, 'stale-active']);
    process.env.LILKA_LEGACY_TIG_ROOT = tigRoot;
    const seed = new WorktreeMigrationSeed(dataSource, logger);
    await seed.onModuleInit();
    const status = seed.getCleanupStatus();
    expect(status.blockers).toEqual(expect.arrayContaining([expect.objectContaining({ path: worktree, state: 'dirty' })]));
    expect(await dataSource.query("SELECT name FROM sqlite_master WHERE type='table' AND name='tig_session_entity'")).toHaveLength(1);
    expect(await Bun.file(join(worktree, 'dirty.txt')).exists()).toBe(true);
    await dataSource.destroy();
  });
});
