import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

export const IDENTITY_LINK_MIGRATION_ID = '202609160003-identity-link';

/**
 * Creates the identity_link table that maps installation-local author ids to
 * signed-in accounts for display resolution. Populated at login; never used to
 * rewrite the immutable authorship embedded on messages/tasks.
 */
@Injectable()
export class IdentityLinkMigrationSeed implements OnModuleInit {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async onModuleInit(): Promise<void> {
    await this.run();
  }

  async run(): Promise<void> {
    await runSerializedTransaction(this.dataSource, async (manager) => {
      await manager.query('CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)');
      const applied = (await manager.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [IDENTITY_LINK_MIGRATION_ID])) as unknown[];
      if (applied.length > 0) return;

      await manager.query(
        `CREATE TABLE IF NOT EXISTS "identity_link_entity" (
          "localUuid" varchar PRIMARY KEY NOT NULL,
          "accountId" varchar NOT NULL,
          "accountName" varchar,
          "linkedAt" datetime NOT NULL DEFAULT (CURRENT_TIMESTAMP)
        )`,
      );
      await manager.query('CREATE INDEX IF NOT EXISTS idx_identity_link_account ON identity_link_entity(accountId)');
      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        IDENTITY_LINK_MIGRATION_ID,
        JSON.stringify({ kind: 'schema', table: 'identity_link_entity' }),
      ]);
    });
  }
}
