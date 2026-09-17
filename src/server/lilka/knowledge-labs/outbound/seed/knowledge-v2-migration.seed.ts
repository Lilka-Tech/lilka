import { createHash, randomUUID } from 'node:crypto';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { runSerializedTransaction, serializeDataSourceWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

const MIGRATION_ID = 'knowledge-v2-core-2026-08-27.2';
const MANUAL_SYNC_MIGRATION_ID = '202609010003-knowledge-manual-sync-only';
const LAB_NAME_UNIQUENESS_MIGRATION_ID = '202609040001-knowledge-lab-name-uniqueness';

@Injectable()
export class KnowledgeV2MigrationSeed implements OnModuleInit {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectPinoLogger(KnowledgeV2MigrationSeed.name) private readonly logger: PinoLogger,
  ) {}

  async onModuleInit(): Promise<void> {
    await serializeDataSourceWrite(this.dataSource, () => this.run());
  }

  private async run(): Promise<void> {
    await this.dataSource.query(
      'CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)',
    );
    const applied = (await this.dataSource.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [MIGRATION_ID])) as Array<{ id: string }>;
    if (applied.length > 0) {
      await this.applyManualSyncMigration();
      await this.applyLabNameUniquenessMigration();
      return;
    }

    await runSerializedTransaction(this.dataSource, async (manager) => {
      const orphaned = (await manager.query(`
        SELECT l.id,
          (SELECT COUNT(*) FROM knowledge_source_entity s WHERE s.labId = l.id) AS sourceCount,
          (SELECT COUNT(*) FROM knowledge_note_entity n WHERE n.labId = l.id) AS noteCount,
          (SELECT COUNT(*) FROM knowledge_artifact_entity a WHERE a.labId = l.id) AS artifactCount
        FROM knowledge_lab_entity l WHERE l.projectId IS NULL
      `)) as Array<{ id: string; sourceCount: number; noteCount: number; artifactCount: number }>;
      const nonEmpty = orphaned.filter((lab) => Number(lab.sourceCount) + Number(lab.noteCount) + Number(lab.artifactCount) > 0);
      if (nonEmpty.length > 0) {
        throw new Error(`Knowledge V2 migration blocked: ${nonEmpty.length} projectless non-empty lab(s) require explicit project assignment`);
      }
      if (orphaned.length > 0) {
        await manager.query('DELETE FROM knowledge_lab_entity WHERE projectId IS NULL');
      }
      await manager.query(`CREATE TRIGGER IF NOT EXISTS knowledge_lab_project_required_insert
        BEFORE INSERT ON knowledge_lab_entity WHEN NEW.projectId IS NULL
        BEGIN SELECT RAISE(ABORT, 'Knowledge Lab projectId is required'); END`);
      await manager.query(`CREATE TRIGGER IF NOT EXISTS knowledge_lab_project_required_update
        BEFORE UPDATE OF projectId ON knowledge_lab_entity WHEN NEW.projectId IS NULL
        BEGIN SELECT RAISE(ABORT, 'Knowledge Lab projectId is required'); END`);

      await manager.query(`CREATE TABLE IF NOT EXISTS agent_knowledge_lab_binding_entity (
        id varchar PRIMARY KEY NOT NULL, agentId varchar NOT NULL, labId varchar NOT NULL, createdBy varchar, createdAt datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT uq_agent_knowledge_lab UNIQUE(agentId, labId),
        FOREIGN KEY(agentId) REFERENCES agent_entity(id) ON DELETE CASCADE,
        FOREIGN KEY(labId) REFERENCES knowledge_lab_entity(id) ON DELETE CASCADE
      )`);
      await manager.query(`CREATE TABLE IF NOT EXISTS knowledge_source_version_entity (
        id varchar PRIMARY KEY NOT NULL, sourceId varchar NOT NULL, previousVersionId varchar, status varchar NOT NULL, contentHash varchar NOT NULL,
        parser varchar NOT NULL, parserVersion varchar NOT NULL, extractedContent text, metadata text, errorMessage text, createdBy varchar,
        createdAt datetime NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(sourceId, contentHash),
        FOREIGN KEY(sourceId) REFERENCES knowledge_source_entity(id) ON DELETE CASCADE
      )`);
      await manager.query(`CREATE TABLE IF NOT EXISTS knowledge_ingestion_job_entity (
        id varchar PRIMARY KEY NOT NULL, projectId varchar NOT NULL, labId varchar NOT NULL, sourceId varchar NOT NULL, sourceVersionId varchar,
        idempotencyKey varchar NOT NULL UNIQUE, status varchar NOT NULL, stage varchar NOT NULL, attempt integer NOT NULL DEFAULT 0,
        progress float NOT NULL DEFAULT 0, leaseOwner varchar, leaseExpiresAt datetime, nextAttemptAt datetime, errorMessage text,
        createdAt datetime NOT NULL DEFAULT CURRENT_TIMESTAMP, updatedAt datetime NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`);
      await manager.query(`CREATE TABLE IF NOT EXISTS knowledge_audit_event (
        id varchar PRIMARY KEY NOT NULL, projectId varchar NOT NULL, labId varchar, action varchar NOT NULL,
        actor varchar, details text, createdAt datetime NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`);
      const sourceColumns = (await manager.query('PRAGMA table_info(knowledge_source_entity)')) as Array<{ name: string }>;
      if (!sourceColumns.some((column) => column.name === 'publishedVersionId')) {
        await manager.query('ALTER TABLE knowledge_source_entity ADD COLUMN publishedVersionId varchar');
      }
      if (!sourceColumns.some((column) => column.name === 'syncEnabled')) {
        await manager.query('ALTER TABLE knowledge_source_entity ADD COLUMN syncEnabled boolean NOT NULL DEFAULT 0');
      }
      const chunkColumns = (await manager.query('PRAGMA table_info(knowledge_chunk_entity)')) as Array<{ name: string }>;
      if (!chunkColumns.some((column) => column.name === 'sourceVersionId')) {
        await manager.query('ALTER TABLE knowledge_chunk_entity ADD COLUMN sourceVersionId varchar');
      }
      const legacySources = (await manager.query(`SELECT s.id, s.status
        FROM knowledge_source_entity s
        WHERE EXISTS (SELECT 1 FROM knowledge_chunk_entity c WHERE c.sourceId = s.id AND c.sourceVersionId IS NULL)`)) as Array<{ id: string; status: string }>;
      for (const source of legacySources) {
        const chunks = (await manager.query('SELECT content FROM knowledge_chunk_entity WHERE sourceId = ? ORDER BY position', [source.id])) as Array<{
          content: string;
        }>;
        const content = chunks.map((chunk) => chunk.content).join('\n\n');
        const versionId = randomUUID();
        await manager.query(
          `INSERT OR IGNORE INTO knowledge_source_version_entity
           (id, sourceId, previousVersionId, status, contentHash, parser, parserVersion, extractedContent, metadata, errorMessage, createdBy, createdAt)
           VALUES (?, ?, NULL, ?, ?, 'legacy-backfill', '1', ?, ?, NULL, 'migration', CURRENT_TIMESTAMP)`,
          [
            versionId,
            source.id,
            source.status === 'failed' ? 'failed' : 'ready',
            createHash('sha256').update(content).digest('hex'),
            content,
            JSON.stringify({ migrated: true }),
          ],
        );
        const persisted = (await manager.query('SELECT id FROM knowledge_source_version_entity WHERE sourceId = ? AND contentHash = ?', [
          source.id,
          createHash('sha256').update(content).digest('hex'),
        ])) as Array<{ id: string }>;
        const persistedId = persisted[0]?.id ?? versionId;
        await manager.query('UPDATE knowledge_chunk_entity SET sourceVersionId = ? WHERE sourceId = ? AND sourceVersionId IS NULL', [persistedId, source.id]);
        await manager.query('UPDATE knowledge_source_entity SET publishedVersionId = ? WHERE id = ? AND publishedVersionId IS NULL', [persistedId, source.id]);
      }
      await manager.query(`CREATE VIRTUAL TABLE IF NOT EXISTS knowledge_chunk_fts USING fts5(
        chunkId UNINDEXED, labId UNINDEXED, sourceId UNINDEXED, sourceVersionId UNINDEXED, content, heading
      )`);
      await manager.query('DELETE FROM knowledge_chunk_fts');
      await manager.query(`INSERT INTO knowledge_chunk_fts(chunkId, labId, sourceId, sourceVersionId, content, heading)
        SELECT id, labId, sourceId, sourceVersionId, content, COALESCE(heading, '') FROM knowledge_chunk_entity`);
      await manager.query('UPDATE knowledge_source_entity SET status = ? WHERE status = ?', ['ready', 'indexed']);
      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        MIGRATION_ID,
        JSON.stringify({ deletedEmptyOrphans: orphaned.length }),
      ]);
      this.logger.info({ deletedEmptyOrphans: orphaned.length }, 'Knowledge V2 migration applied');
    });
    await this.applyManualSyncMigration();
    await this.applyLabNameUniquenessMigration();
  }

  private async applyManualSyncMigration(): Promise<void> {
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const applied = (await manager.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [MANUAL_SYNC_MIGRATION_ID])) as Array<{ id: string }>;
      if (applied.length) return;
      const columns = (await manager.query(`PRAGMA table_info('knowledge_source_entity')`)) as Array<{ name: string }>;
      if (columns.some((column) => column.name === 'syncEnabled')) {
        await manager.query('UPDATE knowledge_source_entity SET syncEnabled = 0 WHERE syncEnabled != 0');
      }
      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        MANUAL_SYNC_MIGRATION_ID,
        JSON.stringify({ kind: 'data-fix', behavior: 'manual-sync-only' }),
      ]);
    });
  }

  private async applyLabNameUniquenessMigration(): Promise<void> {
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const applied = (await manager.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [LAB_NAME_UNIQUENESS_MIGRATION_ID])) as Array<{
        id: string;
      }>;
      if (applied.length) return;
      const duplicates = (await manager.query(`SELECT projectId, LOWER(TRIM(name)) AS normalizedName, COUNT(*) AS count
        FROM knowledge_lab_entity GROUP BY projectId, LOWER(TRIM(name)) HAVING COUNT(*) > 1 LIMIT 1`)) as Array<Record<string, unknown>>;
      if (duplicates.length) {
        throw new Error('Knowledge Lab name uniqueness migration blocked: duplicate names exist in the same project');
      }
      await manager.query('CREATE UNIQUE INDEX IF NOT EXISTS uq_knowledge_lab_project_name ON knowledge_lab_entity(projectId, LOWER(TRIM(name)))');
      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        LAB_NAME_UNIQUENESS_MIGRATION_ID,
        JSON.stringify({ policy: 'unique normalized name per project' }),
      ]);
    });
  }
}
