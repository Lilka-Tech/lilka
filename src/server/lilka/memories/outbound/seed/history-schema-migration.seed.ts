import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

export const HISTORY_SCHEMA_MIGRATION_ID = '202609070001-chronicle-curation-batches';
export const CHRONICLE_ENTRIES_MIGRATION_ID = '202609070007-chronicle-structured-entries';
export const CURATION_SCOPE_INDEX_MIGRATION_ID = '202609070008-curation-scope-index';
export const REASSESSMENT_DECISION_MIGRATION_ID = '202609070009-reassessment-decision';
export const REASSESSMENT_APPLICATION_MIGRATION_ID = '202609070010-reassessment-application';

@Injectable()
export class HistorySchemaMigrationSeed implements OnApplicationBootstrap {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async onApplicationBootstrap(): Promise<void> {
    await runSerializedTransaction(this.dataSource, async (manager) => {
      await manager.query('CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)');
      await manager.query(`CREATE TABLE IF NOT EXISTS chronicle_entity (
        id varchar PRIMARY KEY NOT NULL, scopeType varchar NOT NULL, scopeId varchar NOT NULL,
        localDate varchar NOT NULL, revision integer NOT NULL, summary text NOT NULL,
        sources text NOT NULL, batchId varchar NOT NULL, taskId varchar NOT NULL,
        agencyVersion varchar NOT NULL, promptVersion varchar NOT NULL,
        createdAt datetime NOT NULL DEFAULT (datetime('now')))`);
      await manager.query('CREATE UNIQUE INDEX IF NOT EXISTS IDX_chronicle_scope_day_revision ON chronicle_entity(scopeType, scopeId, localDate, revision)');
      await manager.query(`CREATE TABLE IF NOT EXISTS curation_batch_entity (
        id varchar PRIMARY KEY NOT NULL, batchKey varchar NOT NULL, purpose varchar NOT NULL,
        authority text NOT NULL, sources text NOT NULL, state varchar NOT NULL DEFAULT ('pending'),
        leaseToken varchar, leaseUntil datetime, attempts integer NOT NULL DEFAULT (0), errorCode text,
        createdAt datetime NOT NULL DEFAULT (datetime('now')))`);
      await manager.query('CREATE UNIQUE INDEX IF NOT EXISTS IDX_curation_batch_key ON curation_batch_entity(batchKey)');
      await manager.query('INSERT OR IGNORE INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        HISTORY_SCHEMA_MIGRATION_ID,
        JSON.stringify({ localOnly: true, enabledByDefault: false }),
      ]);
    });
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const columns = (await manager.query('PRAGMA table_info(chronicle_entity)')) as Array<{ name: string }>;
      if (!columns.some((column) => column.name === 'entries')) await manager.query('ALTER TABLE chronicle_entity ADD COLUMN entries text');
      await manager.query('INSERT OR IGNORE INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        CHRONICLE_ENTRIES_MIGRATION_ID,
        JSON.stringify({ additive: true, legacyEntries: null }),
      ]);
    });
    await runSerializedTransaction(this.dataSource, async (manager) => {
      await manager.query(`CREATE INDEX IF NOT EXISTS IDX_curation_batch_scope_queue ON curation_batch_entity(
        json_extract(authority, '$.principalId'), json_extract(authority, '$.target.type'),
        json_extract(authority, '$.target.id'), purpose, state, createdAt, id)`);
      await manager.query('INSERT OR IGNORE INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        CURATION_SCOPE_INDEX_MIGRATION_ID,
        JSON.stringify({ additive: true }),
      ]);
    });
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const columns = (await manager.query('PRAGMA table_info(curation_batch_entity)')) as Array<{ name: string }>;
      if (!columns.some((column) => column.name === 'reassessmentDecision'))
        await manager.query('ALTER TABLE curation_batch_entity ADD COLUMN reassessmentDecision text');
      await manager.query('INSERT OR IGNORE INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        REASSESSMENT_DECISION_MIGRATION_ID,
        JSON.stringify({ additive: true, private: true }),
      ]);
    });
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const columns = (await manager.query('PRAGMA table_info(curation_batch_entity)')) as Array<{ name: string }>;
      if (!columns.some((column) => column.name === 'reassessmentApplication'))
        await manager.query('ALTER TABLE curation_batch_entity ADD COLUMN reassessmentApplication text');
      await manager.query('INSERT OR IGNORE INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        REASSESSMENT_APPLICATION_MIGRATION_ID,
        JSON.stringify({ additive: true }),
      ]);
    });
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const columns = (await manager.query('PRAGMA table_info(curation_batch_entity)')) as Array<{ name: string }>;
      if (!columns.some((column) => column.name === 'reassessmentResumeConsent'))
        await manager.query('ALTER TABLE curation_batch_entity ADD COLUMN reassessmentResumeConsent text');
      await manager.query('INSERT OR IGNORE INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        '202609080001-reassessment-resume-consent',
        JSON.stringify({ additive: true, legacyConsent: null }),
      ]);
    });
  }
}
