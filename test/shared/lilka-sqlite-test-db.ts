import * as path from 'node:path';
import { DataSource } from 'typeorm';

/** Entity glob for Lilka SQLite-backed tests (integration + e2e). Excludes API/cloud Postgres entities. */
export const LILKA_SQLITE_ENTITIES = path.join(__dirname, '../../src/server/lilka/**/*.entity{.ts,.js}');

export function lilkaSqliteTypeOrmRoot() {
  return {
    type: 'sqlite' as const,
    database: ':memory:',
    entities: [LILKA_SQLITE_ENTITIES],
    synchronize: true,
    autoLoadEntities: true,
  };
}

export function createLilkaSqliteDataSource() {
  return new DataSource({
    type: 'sqlite',
    database: ':memory:',
    entities: [LILKA_SQLITE_ENTITIES],
    synchronize: true,
  });
}
