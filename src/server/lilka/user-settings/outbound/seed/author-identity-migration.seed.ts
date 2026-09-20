import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource, EntityManager } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

export const AUTHOR_IDENTITY_MIGRATION_ID = '202609160001-author-identity';

/**
 * Adds the local authorship columns to user settings: a locally editable
 * username used when signed out, and the cached account display name used when
 * signed in. Both nullable; no avatar/photo columns are ever added.
 */
@Injectable()
export class AuthorIdentityMigrationSeed {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async run(): Promise<void> {
    await runSerializedTransaction(this.dataSource, async (manager) => {
      await manager.query('CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)');
      const applied = (await manager.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [AUTHOR_IDENTITY_MIGRATION_ID])) as unknown[];
      if (applied.length > 0) return;

      await this.addColumnUnlessPresent(manager, 'localDisplayName', 'varchar');
      await this.addColumnUnlessPresent(manager, 'activeAccountName', 'varchar');
      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        AUTHOR_IDENTITY_MIGRATION_ID,
        JSON.stringify({ columns: ['localDisplayName', 'activeAccountName'] }),
      ]);
    });
  }

  private async addColumnUnlessPresent(manager: EntityManager, column: string, definition: string): Promise<void> {
    const columns = (await manager.query('PRAGMA table_info("user_settings_entity")')) as Array<{ name: string }>;
    if (!columns.some((item) => item.name === column)) {
      await manager.query(`ALTER TABLE "user_settings_entity" ADD COLUMN "${column}" ${definition}`);
    }
  }
}
