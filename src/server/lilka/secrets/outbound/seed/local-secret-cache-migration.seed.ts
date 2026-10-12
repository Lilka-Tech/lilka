import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

const CACHE_MIGRATION_ID = '202609180001-local-secret-cache';
const VAULT_MIGRATION_ID = '202610080001-local-secret-vault';

/**
 * Idempotent migration seed that creates the local secret cache table. Guarded by
 * lilka_schema_migration so re-runs are no-ops (SEC-07).
 */
@Injectable()
export class LocalSecretCacheMigrationSeed implements OnModuleInit {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async onModuleInit(): Promise<void> {
    await this.run();
  }

  async run(): Promise<void> {
    await runSerializedTransaction(this.dataSource, async (manager) => {
      await manager.query('CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)');
      const cacheApplied = (await manager.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [CACHE_MIGRATION_ID])) as Array<{ id: string }>;
      if (!cacheApplied.length) {
        await manager.query(
          `CREATE TABLE IF NOT EXISTS lilka_local_secret_cache (
          id varchar PRIMARY KEY NOT NULL,
          projectId varchar NOT NULL,
          secretId varchar NOT NULL,
          ciphertext text NOT NULL,
          version integer NOT NULL DEFAULT 1,
          cachedAt datetime NOT NULL DEFAULT (CURRENT_TIMESTAMP),
          updatedAt datetime NOT NULL DEFAULT (CURRENT_TIMESTAMP)
        )`,
        );
        await manager.query('CREATE UNIQUE INDEX IF NOT EXISTS idx_lilka_local_secret_cache_project_secret ON lilka_local_secret_cache (projectId, secretId)');
        await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
          CACHE_MIGRATION_ID,
          JSON.stringify({ kind: 'schema', table: 'lilka_local_secret_cache' }),
        ]);
      }

      const vaultApplied = (await manager.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [VAULT_MIGRATION_ID])) as Array<{ id: string }>;
      if (vaultApplied.length) return;
      await manager.query(
        `CREATE TABLE IF NOT EXISTS lilka_local_secret_vault (
          id varchar PRIMARY KEY NOT NULL,
          cacheKey varchar NOT NULL,
          name varchar NOT NULL,
          createdAt datetime NOT NULL DEFAULT (CURRENT_TIMESTAMP),
          updatedAt datetime NOT NULL DEFAULT (CURRENT_TIMESTAMP)
        )`,
      );
      await manager.query('CREATE UNIQUE INDEX IF NOT EXISTS idx_lilka_local_secret_vault_cache_name ON lilka_local_secret_vault (cacheKey, name)');
      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        VAULT_MIGRATION_ID,
        JSON.stringify({ kind: 'schema', table: 'lilka_local_secret_vault' }),
      ]);
    });
  }
}
