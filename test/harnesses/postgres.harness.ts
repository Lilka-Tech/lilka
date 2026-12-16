import 'reflect-metadata';
import { describe, test } from 'bun:test';
import { DataSource, type DataSourceOptions } from 'typeorm';

const PG_IDENTIFIER_PART = /^[A-Za-z_][A-Za-z0-9_$]*$/;

export interface CreatePostgresDataSourceOptions {
  /** Override `process.env.DATABASE_URL`. */
  url?: string;
  /** Enable SSL (defaults to `false` for local/CI PostgreSQL). */
  ssl?: boolean;
  /** Run TypeORM schema sync on init (defaults to `false`; cloud tests prefer migrations). */
  synchronize?: boolean;
  /** Initialize immediately before returning (defaults to `true`). */
  initialize?: boolean;
}

export function resolvePostgresUrl(env: NodeJS.ProcessEnv = process.env): string | null {
  const value = env.DATABASE_URL?.trim();
  return value ? value : null;
}

/** Returns `true` when `DATABASE_URL` is configured for real PostgreSQL tests. */
export function hasPostgresDatabase(env: NodeJS.ProcessEnv = process.env): boolean {
  return resolvePostgresUrl(env) !== null;
}

/**
 * Returns `test` when PostgreSQL is configured, returns `test.skip` when optional,
 * or throws when `LILKA_REQUIRE_POSTGRES === 'true'` and `DATABASE_URL` is absent.
 */
export function requireOrSkipPostgresTest(env: NodeJS.ProcessEnv = process.env): typeof test | typeof test.skip {
  if (hasPostgresDatabase(env)) {
    return test;
  }
  if (env.LILKA_REQUIRE_POSTGRES === 'true') {
    throw new Error('LILKA_REQUIRE_POSTGRES=true requires DATABASE_URL to point to a real PostgreSQL instance');
  }
  return test.skip;
}

/**
 * Companion suite-level guard returning `describe` or `describe.skip`, throwing when
 * `LILKA_REQUIRE_POSTGRES === 'true'` and `DATABASE_URL` is absent.
 */
export function requireOrSkipPostgresDescribe(env: NodeJS.ProcessEnv = process.env): typeof describe | typeof describe.skip {
  if (hasPostgresDatabase(env)) {
    return describe;
  }
  if (env.LILKA_REQUIRE_POSTGRES === 'true') {
    throw new Error('LILKA_REQUIRE_POSTGRES=true requires DATABASE_URL to point to a real PostgreSQL instance');
  }
  return describe.skip;
}

/**
 * Creates (and by default initializes) a real PostgreSQL TypeORM `DataSource`.
 */
export async function createPostgresDataSource(
  entities: DataSourceOptions['entities'] = [],
  options: CreatePostgresDataSourceOptions = {},
): Promise<DataSource> {
  const url = options.url?.trim() || resolvePostgresUrl();
  if (!url) {
    throw new Error('Cannot create PostgreSQL DataSource without DATABASE_URL');
  }

  const dataSource = new DataSource({
    type: 'postgres',
    url,
    ssl: options.ssl ?? false,
    entities,
    synchronize: options.synchronize ?? false,
  });

  if (options.initialize !== false) {
    await dataSource.initialize();
  }
  return dataSource;
}

function quotePostgresTableName(table: string): string {
  const trimmed = table.trim();
  if (!trimmed) {
    throw new Error('PostgreSQL table name must not be empty');
  }
  const parts = trimmed.split('.');
  if (parts.length > 2 || parts.some((part) => !PG_IDENTIFIER_PART.test(part))) {
    throw new Error(`Invalid PostgreSQL table identifier: ${table}`);
  }
  return parts.map((part) => `"${part}"`).join('.');
}

/**
 * Truncates the specified PostgreSQL tables using `TRUNCATE ... RESTART IDENTITY CASCADE`.
 */
export async function resetPostgresTables(dataSource: DataSource, tables: readonly string[]): Promise<void> {
  if (tables.length === 0) return;
  const quoted = tables.map(quotePostgresTableName).join(', ');
  await dataSource.query(`TRUNCATE TABLE ${quoted} RESTART IDENTITY CASCADE`);
}
