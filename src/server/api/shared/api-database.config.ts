import * as path from 'node:path';
import type { TypeOrmModuleOptions } from '@nestjs/typeorm';
import { AppEnv } from '@/server/shared/enums/system/app-env.enum';
import { postgresSslOptions } from '../../shared/database/postgres-ssl.helper';
import { resolveLilkaDataDirectory } from '../../shared/helpers/lilka-data-directory';
import { API_MIGRATIONS } from '../database/migrations.registry';

export function isApiProductionEnv(nodeEnv = process.env.NODE_ENV): boolean {
  return nodeEnv === AppEnv.PRD || nodeEnv === 'production';
}

export function isApiLocalOrTestEnv(nodeEnv = process.env.NODE_ENV): boolean {
  return !nodeEnv || nodeEnv === AppEnv.DEV || nodeEnv === AppEnv.TEST;
}

export function shouldRunApiMigrationsOnStart(nodeEnv = process.env.NODE_ENV): boolean {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl?.startsWith('postgres://') && !databaseUrl?.startsWith('postgresql://')) {
    return false;
  }
  if (process.env.DATABASE_MIGRATE_ON_START === 'false') {
    return false;
  }
  return process.env.DATABASE_MIGRATE_ON_START === 'true' || isApiProductionEnv(nodeEnv) || nodeEnv === AppEnv.STG;
}

export function createApiDatabaseOptions(nodeEnv = process.env.NODE_ENV): TypeOrmModuleOptions {
  const isProduction = isApiProductionEnv(nodeEnv);
  const databaseUrl = process.env.DATABASE_URL;

  if (databaseUrl?.startsWith('postgres://') || databaseUrl?.startsWith('postgresql://')) {
    return {
      type: 'postgres',
      url: databaseUrl,
      autoLoadEntities: true,
      synchronize: false,
      migrations: API_MIGRATIONS,
      migrationsRun: shouldRunApiMigrationsOnStart(nodeEnv),
      ssl: postgresSslOptions(),
    };
  }

  return {
    type: 'sqlite',
    database: process.env.DATABASE_PATH ?? path.join(resolveLilkaDataDirectory(), 'lilka-api.db'),
    enableWAL: true,
    busyTimeout: 5_000,
    autoLoadEntities: true,
    synchronize: !isProduction,
  };
}

export function requireApiAuthSecrets(nodeEnv = process.env.NODE_ENV): void {
  if (isApiProductionEnv(nodeEnv) || nodeEnv === AppEnv.STG) {
    if (!process.env.API_JWT_SECRET || process.env.API_JWT_SECRET.length < 32) {
      throw new Error('API_JWT_SECRET must be at least 32 characters outside local development and tests.');
    }
    if (!process.env.GOOGLE_CLIENT_ID) {
      throw new Error('GOOGLE_CLIENT_ID is required outside local development and tests.');
    }
    if (!process.env.DATABASE_URL) {
      throw new Error('DATABASE_URL is required in staging/production (PostgreSQL).');
    }
  }
}
