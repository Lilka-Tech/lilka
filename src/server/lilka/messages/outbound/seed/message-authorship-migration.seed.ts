import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource, EntityManager } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

export const MESSAGE_AUTHORSHIP_MIGRATION_ID = '202609160002-message-authorship';

/**
 * Adds the frozen `authorName` column to messages so authorship is embedded on
 * each row (no avatar/photo). `actorUserId` already exists and continues to hold
 * the stable author id; older rows keep NULL until they are re-authored.
 */
@Injectable()
export class MessageAuthorshipMigrationSeed implements OnModuleInit {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async onModuleInit(): Promise<void> {
    await this.run();
  }

  async run(): Promise<void> {
    await runSerializedTransaction(this.dataSource, async (manager) => {
      await manager.query('CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)');
      const applied = (await manager.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [MESSAGE_AUTHORSHIP_MIGRATION_ID])) as unknown[];
      if (applied.length > 0) return;

      await this.addColumnUnlessPresent(manager, 'authorName', 'varchar');
      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        MESSAGE_AUTHORSHIP_MIGRATION_ID,
        JSON.stringify({ kind: 'schema', table: 'message_entity', columns: ['authorName'] }),
      ]);
    });
  }

  private async addColumnUnlessPresent(manager: EntityManager, column: string, definition: string): Promise<void> {
    const columns = (await manager.query('PRAGMA table_info("message_entity")')) as Array<{ name: string }>;
    if (!columns.some((item) => item.name === column)) {
      await manager.query(`ALTER TABLE "message_entity" ADD COLUMN "${column}" ${definition}`);
    }
  }
}
