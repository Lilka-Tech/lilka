import * as path from 'node:path';
import { DataSource, type DataSourceOptions } from 'typeorm';
import { postgresSslOptions } from '@/server/shared/database/postgres-ssl.helper';
import { AppEnv } from '@/server/shared/enums/system/app-env.enum';
import { resolveLilkaDataDirectory } from '../../shared/helpers/lilka-data-directory';
import { isApiProductionEnv } from '../shared/api-database.config';
import { API_ENTITIES } from './entities.registry';
import { API_MIGRATIONS } from './migrations.registry';

export function createApiDataSourceOptions(nodeEnv = process.env.NODE_ENV): DataSourceOptions {
  const isProduction = isApiProductionEnv(nodeEnv);
  const databaseUrl = process.env.DATABASE_URL;

  if (databaseUrl) {
    return {
      type: 'postgres',
      url: databaseUrl,
      entities: API_ENTITIES,
      migrations: API_MIGRATIONS,
      synchronize: false,
      ssl: postgresSslOptions(),
      logging: !isProduction,
    };
  }

  return {
    type: 'sqlite',
    database: process.env.DATABASE_PATH ?? path.join(resolveLilkaDataDirectory(), 'lilka-api.db'),
    enableWAL: true,
    busyTimeout: 5_000,
    entities: API_ENTITIES,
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
