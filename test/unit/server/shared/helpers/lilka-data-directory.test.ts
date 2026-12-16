import { Database } from 'bun:sqlite';
import { afterEach, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createApiDataSourceOptions } from '@/server/api/database/data-source';
import { createApiDatabaseOptions } from '@/server/api/shared/api-database.config';
import { overlayBridgeConfigPath } from '@/server/lilka/tools/domain/contracts/overlay-bridge-config';
import { workBrowserBridgeConfigPath } from '@/server/lilka/tools/domain/contracts/work-browser-bridge-config';
import { resolveLilkaDataDirectory, resolveWorkspaceTempDirectory } from '@/server/shared/helpers/lilka-data-directory';

const environment = { ...process.env };
const temporaryDirectories: string[] = [];

afterEach(() => {
  for (const key of ['LILKA_DATA_DIR', 'DATABASE_PATH', 'DATABASE_URL']) {
    if (environment[key] === undefined) delete process.env[key];
    else process.env[key] = environment[key];
  }
  for (const directory of temporaryDirectories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

function makeHome(): string {
  const home = mkdtempSync(path.join(tmpdir(), 'lilka-home-'));
  temporaryDirectories.push(home);
  return home;
}

describe('Lilka home resolution', () => {
  it('uses ~/.config/lilkatech/lilka for a new installation', () => {
    const home = makeHome();
    expect(resolveLilkaDataDirectory('', home)).toBe(path.join(home, '.config', 'lilkatech', 'lilka'));
  });

  it('lets an absolute override win and rejects relative overrides', () => {
    const home = makeHome();
    mkdirSync(path.join(home, '.lilka'));
    expect(resolveLilkaDataDirectory('/tmp/lilka-dev/../lilka-isolated', home)).toBe('/tmp/lilka-isolated');
    expect(() => resolveLilkaDataDirectory('relative/data', home)).toThrow('absolute path');
  });

  it('resolves workspace ephemeral temp directory outside the workspace root', () => {
    const baseTmp = '/tmp/lilka-test-base';
    const workspace = '/Users/example/projects/lilka';
    const resolved = resolveWorkspaceTempDirectory(workspace, baseTmp);
    expect(resolved.startsWith(path.join(baseTmp, 'lilka-workspace-tmp', ''))).toBe(true);
    expect(resolved.startsWith(workspace)).toBe(false);
    expect(resolved).not.toContain('.agents-tmp');
    expect(resolveWorkspaceTempDirectory('/Users/example/projects/lilka/.', baseTmp)).toBe(resolved);
  });
});

describe('Lilka runtime data isolation', () => {
  it('keeps SQLite API records and bridge discovery separate for each data root', () => {
    delete process.env.DATABASE_URL;
    delete process.env.DATABASE_PATH;
    const paths: string[] = [];
    for (const marker of ['daily', 'development']) {
      const directory = mkdtempSync(path.join(tmpdir(), `lilka-${marker}-`));
      temporaryDirectories.push(directory);
      process.env.LILKA_DATA_DIR = directory;
      const options = createApiDatabaseOptions('dev');
      expect(options.type).toBe('sqlite');
      const databasePath = (options as { database: string }).database;
      expect(databasePath).toBe(path.join(directory, 'lilka-api.db'));
      expect((createApiDataSourceOptions('dev') as { database: string }).database).toBe(databasePath);
      expect(overlayBridgeConfigPath()).toBe(path.join(directory, 'cursor-overlay-bridge.json'));
      expect(workBrowserBridgeConfigPath()).toBe(path.join(directory, 'work-browser-bridge.json'));
      paths.push(databasePath);
      const db = new Database(databasePath);
      try {
        db.run('CREATE TABLE isolation_probe (marker TEXT NOT NULL)');
        db.run('INSERT INTO isolation_probe VALUES (?)', [marker]);
      } finally {
        db.close();
      }
    }
    for (const [index, databasePath] of paths.entries()) {
      const marker = ['daily', 'development'][index];
      const db = new Database(databasePath, { readonly: true });
      try {
        expect(db.query('SELECT marker FROM isolation_probe').all()).toEqual([{ marker }]);
      } finally {
        db.close();
      }
    }
  });

  it('preserves explicit SQLite and PostgreSQL connection overrides', () => {
    process.env.LILKA_DATA_DIR = '/tmp/lilka-development';
    delete process.env.DATABASE_URL;
    process.env.DATABASE_PATH = '/tmp/explicit-lilka-api.db';
    expect((createApiDatabaseOptions('dev') as { database: string }).database).toBe('/tmp/explicit-lilka-api.db');
    expect((createApiDataSourceOptions('dev') as { database: string }).database).toBe('/tmp/explicit-lilka-api.db');
    process.env.DATABASE_URL = 'postgresql://localhost/lilka_fixture';
    const postgres = createApiDatabaseOptions('dev');
    expect(postgres.type).toBe('postgres');
    expect((postgres as { url: string }).url).toBe('postgresql://localhost/lilka_fixture');
    expect(overlayBridgeConfigPath('/tmp/explicit-bridge')).toBe('/tmp/explicit-bridge/cursor-overlay-bridge.json');
  });
});
