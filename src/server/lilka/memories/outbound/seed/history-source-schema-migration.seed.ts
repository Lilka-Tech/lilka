import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { HISTORY_CAPTURE_STATUS_TABLE } from '../../domain/services/history-capture-status';

@Injectable()
export class HistorySourceSchemaMigrationSeed {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}
  async runPostListenBootstrap(): Promise<void> {
    await runSerializedTransaction(this.dataSource, async (manager) => {
      await manager.query('CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)');
      const id = '202609070002-history-sources-settings';
      if ((await manager.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [id])).length) return;
      await manager.query(`CREATE TABLE IF NOT EXISTS history_setting_entity (
        id varchar PRIMARY KEY NOT NULL, principalId varchar NOT NULL, scopeType varchar NOT NULL,
        scopeId varchar NOT NULL, deviceId varchar NOT NULL, chroniclesEnabled boolean NOT NULL DEFAULT (0),
        policy text NOT NULL, rules text NOT NULL, version integer NOT NULL DEFAULT (1),
        enabledAfter datetime NOT NULL, lastProcessedAt datetime, captureState varchar, lastCaptureAt datetime)`);
      await manager.query('CREATE UNIQUE INDEX IF NOT EXISTS IDX_history_setting_owner_scope ON history_setting_entity(principalId, scopeType, scopeId)');
      await manager.query(`CREATE TABLE IF NOT EXISTS history_source_entity (
        id varchar PRIMARY KEY NOT NULL, principalId varchar NOT NULL, deviceId varchar NOT NULL,
        sourceKey varchar NOT NULL, kind varchar NOT NULL, projectId varchar, policyVersion integer NOT NULL,
        hash varchar NOT NULL, observedAt datetime NOT NULL, localDate varchar NOT NULL, textPath varchar NOT NULL,
        screenshotPath varchar, byteSize integer NOT NULL, screenshotBytes integer NOT NULL DEFAULT (0),
        state varchar NOT NULL DEFAULT ('available'), createdAt datetime NOT NULL DEFAULT (datetime('now')))`);
      await manager.query('CREATE UNIQUE INDEX IF NOT EXISTS IDX_history_source_identity ON history_source_entity(principalId, deviceId, sourceKey)');
      await manager.query('CREATE INDEX IF NOT EXISTS IDX_history_source_owner_time ON history_source_entity(principalId, observedAt)');
      await manager.query('INSERT INTO lilka_schema_migration VALUES (?, CURRENT_TIMESTAMP, ?)', [id, '{}']);
    });
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const id = '202609070006-history-artifact-hashes';
      if ((await manager.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [id])).length) return;
      const columns = (await manager.query('PRAGMA table_info(history_source_entity)')) as Array<{ name: string }>;
      for (const column of ['textHash', 'screenshotHash']) {
        if (!columns.some((item) => item.name === column)) await manager.query(`ALTER TABLE history_source_entity ADD COLUMN ${column} varchar`);
      }
      await manager.query('INSERT INTO lilka_schema_migration VALUES (?, CURRENT_TIMESTAMP, ?)', [id, '{}']);
    });
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const columns = (await manager.query('PRAGMA table_info(history_setting_entity)')) as Array<{ name: string }>;
      await manager.query(HISTORY_CAPTURE_STATUS_TABLE);
      await manager.query(`CREATE TABLE IF NOT EXISTS history_capture_coverage (
        principalId varchar NOT NULL, deviceId varchar NOT NULL, sessionId varchar NOT NULL,
        lastSequence integer NOT NULL, missing text NOT NULL,
        updatedAt datetime NOT NULL DEFAULT (datetime('now')), PRIMARY KEY(principalId,deviceId,sessionId))`);
      await manager.query(`CREATE TABLE IF NOT EXISTS history_capture_segment (
        id varchar PRIMARY KEY NOT NULL, principalId varchar NOT NULL, deviceId varchar NOT NULL,
        sessionId varchar NOT NULL, policyVersion integer NOT NULL, hash varchar NOT NULL,
        firstSequence integer NOT NULL, lastSequence integer NOT NULL, startedAt datetime NOT NULL,
        endedAt datetime NOT NULL, sourceIds text NOT NULL, createdAt datetime NOT NULL DEFAULT (datetime('now')))`);
      if (!columns.some((item) => item.name === 'chronicleModelId')) await manager.query('ALTER TABLE history_setting_entity ADD COLUMN chronicleModelId varchar');
      if (!columns.some((item) => item.name === 'collectionCursor')) await manager.query('ALTER TABLE history_setting_entity ADD COLUMN collectionCursor text');
      for (const column of ['chroniclesEnabledAfter', 'historyEnabledAfter']) {
        if (!columns.some((item) => item.name === column)) await manager.query(`ALTER TABLE history_setting_entity ADD COLUMN ${column} datetime`);
      }
      if (!columns.some((item) => item.name === 'trainingDataConsent'))
        await manager.query('ALTER TABLE history_setting_entity ADD COLUMN trainingDataConsent boolean NOT NULL DEFAULT (1)');
      if (!columns.some((item) => item.name === 'trainingDataConsentUpdatedAt'))
        await manager.query('ALTER TABLE history_setting_entity ADD COLUMN trainingDataConsentUpdatedAt datetime');
      await manager.query('UPDATE history_setting_entity SET trainingDataConsent = 1 WHERE trainingDataConsentUpdatedAt IS NULL');
    });
  }
}
