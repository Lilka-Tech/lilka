import { randomUUID } from 'node:crypto';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { DEFAULT_KNOWLEDGE_LAB_NAME } from '../../domain/services/ensure-project-default-knowledge-lab.service';

export const DEFAULT_KNOWLEDGE_LAB_MIGRATION_ID = '202609100003-project-default-knowledge-lab';

/**
 * Adds the `isDefault` and `autoIngestConversations` columns to `knowledge_lab_entity` and
 * backfills exactly one default lab per existing project.
 *
 * New databases get the columns from `synchronize`; existing databases are upgraded here. The
 * backfill is idempotent: it only creates a default lab for projects that do not already have one,
 * and it avoids colliding with a user lab that happens to use the reserved default name.
 */
@Injectable()
export class ProjectDefaultKnowledgeLabMigrationSeed implements OnModuleInit {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async onModuleInit(): Promise<void> {
    await this.dataSource.query(
      'CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)',
    );
    await runSerializedTransaction(this.dataSource, async (manager) => {
      // Only run against a real table; a fresh DB with synchronize already has the columns.
      const tableExists = (await manager.query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='knowledge_lab_entity' LIMIT 1")) as unknown[];
      if (tableExists.length === 0) {
        await this.markApplied(manager);
        return;
      }

      const columns = (await manager.query('PRAGMA table_info("knowledge_lab_entity")')) as Array<{ name: string }>;
      const existing = new Set(columns.map(({ name }) => name));
      if (!existing.has('isDefault')) {
        await manager.query('ALTER TABLE "knowledge_lab_entity" ADD COLUMN "isDefault" boolean NOT NULL DEFAULT (0)');
      }
      if (!existing.has('autoIngestConversations')) {
        await manager.query('ALTER TABLE "knowledge_lab_entity" ADD COLUMN "autoIngestConversations" boolean NOT NULL DEFAULT (0)');
      }

      // Backfill: one default lab per project without one.
      const projects = (await manager.query(
        `SELECT p.id AS projectId FROM project_entity p
         WHERE NOT EXISTS (SELECT 1 FROM knowledge_lab_entity l WHERE l.projectId = p.id AND l.isDefault = 1)`,
      )) as Array<{ projectId: string }>;

      for (const { projectId } of projects) {
        const name = await this.resolveAvailableName(manager, projectId);
        const now = new Date().toISOString();
        await manager.query(
          `INSERT INTO knowledge_lab_entity (id, name, description, projectId, tags, status, isDefault, autoIngestConversations, createdAt, updatedAt)
           VALUES (?, ?, ?, ?, '[]', 'active', 1, 0, ?, ?)`,
          [randomUUID(), name, "This project's own memories, chronicles and conversations, ingested for retrieval.", projectId, now, now],
        );
      }

      await this.markApplied(manager);
    });
  }

  private async resolveAvailableName(manager: { query: (sql: string, params: unknown[]) => Promise<unknown> }, projectId: string): Promise<string> {
    for (let attempt = 0; attempt < 50; attempt++) {
      const candidate = attempt === 0 ? DEFAULT_KNOWLEDGE_LAB_NAME : `${DEFAULT_KNOWLEDGE_LAB_NAME} ${attempt + 1}`;
      const rows = (await manager.query('SELECT 1 FROM knowledge_lab_entity WHERE projectId = ? AND LOWER(TRIM(name)) = LOWER(TRIM(?)) LIMIT 1', [
        projectId,
        candidate,
      ])) as unknown[];
      if (rows.length === 0) return candidate;
    }
    return `${DEFAULT_KNOWLEDGE_LAB_NAME} ${Date.now()}`;
  }

  private async markApplied(manager: { query: (sql: string, params: unknown[]) => Promise<unknown> }): Promise<void> {
    await manager.query('INSERT OR IGNORE INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
      DEFAULT_KNOWLEDGE_LAB_MIGRATION_ID,
      JSON.stringify({ columns: ['isDefault', 'autoIngestConversations'], backfill: 'one-default-lab-per-project' }),
    ]);
  }
}
