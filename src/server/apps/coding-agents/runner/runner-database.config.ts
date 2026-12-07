import type { TypeOrmModuleOptions } from '@nestjs/typeorm';
import { postgresSslOptions } from '@/server/shared/database/postgres-ssl.helper';

export function createRunnerDatabaseOptions(): TypeOrmModuleOptions {
  const url = process.env.RUNNER_DATABASE_URL ?? process.env.DATABASE_URL;
  if (!url?.startsWith('postgres://') && !url?.startsWith('postgresql://')) {
    throw new Error('RUNNER_DATABASE_URL must be a PostgreSQL URL');
  }
  return {
    type: 'postgres',
    url,
    autoLoadEntities: true,
    synchronize: false,
    migrationsRun: false,
    ssl: postgresSslOptions(),
  };
}
