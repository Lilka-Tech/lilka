import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource, EntityManager } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

export const ONBOARDING_COMPLETION_MIGRATION_ID = '202609180002-onboarding-completion';

/**
 * Adds the persisted first-run onboarding flag (AD-006/AD-010, ONB-01). Guarded and
 * idempotent: a recorded migration id short-circuits, and the column is only added when
 * absent. Existing profiles default to not-completed so the prompt still shows once.
 */
@Injectable()
export class OnboardingCompletionMigrationSeed {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async run(): Promise<void> {
    await runSerializedTransaction(this.dataSource, async (manager) => {
      await manager.query('CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)');
      const applied = (await manager.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [ONBOARDING_COMPLETION_MIGRATION_ID])) as unknown[];
      if (applied.length > 0) return;

      await this.addColumnUnlessPresent(manager, 'onboardingCompleted', 'boolean NOT NULL DEFAULT 0');
      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        ONBOARDING_COMPLETION_MIGRATION_ID,
        JSON.stringify({ columns: ['onboardingCompleted'], default: false }),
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
