import { DataSource } from 'typeorm';
import { API_ENTITIES } from '@/server/api/database/entities.registry';
import { API_MIGRATIONS } from '@/server/api/database/migrations.registry';
import { postgresSslOptions } from '@/server/shared/database/postgres-ssl.helper';
import { codingAgentsDatabaseUrl } from './coding-agents-database.config';

export function createCodingAgentsDataSourceOptions() {
  const url = codingAgentsDatabaseUrl();
  if (!url) throw new Error('CODING_AGENTS_DATABASE_URL or DATABASE_URL is required to run coding-agents migrations');
  return {
    type: 'postgres' as const,
    url,
    entities: API_ENTITIES,
    migrations: API_MIGRATIONS,
    synchronize: false,
    ssl: postgresSslOptions(),
  };
}

export async function runCodingAgentsMigrations(): Promise<void> {
  const dataSource = new DataSource(createCodingAgentsDataSourceOptions());
  await dataSource.initialize();
  try {
    await dataSource.runMigrations();
  } finally {
    await dataSource.destroy();
  }
}
