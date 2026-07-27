import * as os from 'node:os';
import * as path from 'node:path';
import { DataSource, type DataSourceOptions } from 'typeorm';
import { AppEnv } from '@/server/shared/enums/system/app-env.enum';
import { isApiProductionEnv } from '../shared/api-database.config';
import { API_MIGRATIONS } from './migrations.registry';

const DEFAULT_SQLITE_PATH = path.join(os.homedir(), '.lilka', 'lilka-api.db');
const ENTITIES_GLOB = path.join(__dirname, '../**/*.entity.{ts,js}');

export function createApiDataSourceOptions(nodeEnv = process.env.NODE_ENV): DataSourceOptions {
  const isProduction = isApiProductionEnv(nodeEnv);
  const databaseUrl = process.env.DATABASE_URL;

  if (databaseUrl) {
    return {
      type: 'postgres',
      url: databaseUrl,
      entities: [ENTITIES_GLOB],
      migrations: API_MIGRATIONS,
      synchronize: false,
      ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
      logging: !isProduction,
    };
  }

  return {
    type: 'sqlite',
    database: process.env.DATABASE_PATH ?? DEFAULT_SQLITE_PATH,
    entities: [ENTITIES_GLOB],
    migrations: API_MIGRATIONS,
    synchronize: !isProduction,
    logging: nodeEnv !== AppEnv.PRD,
  };
}

export const ApiDataSource = new DataSource(createApiDataSourceOptions());

export async function runApiMigrations(nodeEnv = process.env.NODE_ENV): Promise<void> {
  if (!process.env.DATABASE_URL) return;

  const dataSource = new DataSource(createApiDataSourceOptions(nodeEnv));
  await dataSource.initialize();
  try {
    await dataSource.runMigrations();
  } finally {
    await dataSource.destroy();
  }
}
