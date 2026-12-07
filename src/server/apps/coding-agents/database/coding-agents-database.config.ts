import * as path from 'node:path';
import type { TypeOrmModuleOptions } from '@nestjs/typeorm';
import { API_MIGRATIONS } from '@/server/api/database/migrations.registry';
import { isApiProductionEnv, shouldRunApiMigrationsOnStart } from '@/server/api/shared/api-database.config';
import { postgresSslOptions } from '@/server/shared/database/postgres-ssl.helper';
import { AppEnv } from '@/server/shared/enums/system/app-env.enum';
import { resolveLilkaDataDirectory } from '@/server/shared/helpers/lilka-data-directory';

export function codingAgentsDatabaseUrl(): string | undefined {
  return process.env.CODING_AGENTS_DATABASE_URL || process.env.DATABASE_URL;
}

export function createCodingAgentsDatabaseOptions(nodeEnv = process.env.NODE_ENV): TypeOrmModuleOptions {
  const isProduction = isApiProductionEnv(nodeEnv);
  const databaseUrl = codingAgentsDatabaseUrl();

  if (databaseUrl?.startsWith('postgres://') || databaseUrl?.startsWith('postgresql://')) {
    return {
      type: 'postgres',
      url: databaseUrl,
      autoLoadEntities: true,
      synchronize: false,
      migrations: API_MIGRATIONS,
      migrationsRun: process.env.CODING_AGENTS_MIGRATE_ON_START === 'true' || shouldRunApiMigrationsOnStart(nodeEnv),
      ssl: postgresSslOptions(),
    };
  }

  return {
    type: 'sqlite',
    database: process.env.CODING_AGENTS_DATABASE_PATH || process.env.DATABASE_PATH || path.join(resolveLilkaDataDirectory(), 'lilka-api.db'),
    enableWAL: true,
    busyTimeout: 5_000,
    autoLoadEntities: true,
    synchronize: !isProduction,
  };
}
