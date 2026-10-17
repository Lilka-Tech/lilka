import { Database } from 'bun:sqlite';
import { afterEach, describe, expect, it } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { createApiDataSourceOptions } from '@/server/api/database/data-source';
import { createApiDatabaseOptions } from '@/server/api/shared/api-database.config';
import { overlayBridgeConfigPath } from '@/server/lilka/tools/domain/contracts/overlay-bridge-config';
import { workBrowserBridgeConfigPath } from '@/server/lilka/tools/domain/contracts/work-browser-bridge-config';
import { resolveLilkaDataDirectory } from '@/server/shared/helpers/lilka-data-directory';

const environment = { ...process.env };
const temporaryDirectories: string[] = [];

afterEach(() => {
  for (const key of ['LILKA_DATA_DIR', 'DATABASE_PATH', 'DATABASE_URL']) {
    if (environment[key] === undefined) delete process.env[key];
    else process.env[key] = environment[key];
  }
  for (const directory of temporaryDirectories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

describe('Lilka runtime data isolation', () => {
  it('retains the installed default and rejects relative overrides', () => {
    expect(resolveLilkaDataDirectory('')).toBe(path.join(homedir(), '.lilka'));
    expect(resolveLilkaDataDirectory('/tmp/lilka-dev/../lilka-isolated')).toBe('/tmp/lilka-isolated');
    expect(() => resolveLilkaDataDirectory('relative/data')).toThrow('absolute path');
  });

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
