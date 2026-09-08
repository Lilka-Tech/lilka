import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

@Injectable()
export class SystemBehaviorMigrationSeed implements OnModuleInit {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectPinoLogger(SystemBehaviorMigrationSeed.name) private readonly logger: PinoLogger,
  ) {}
  async onModuleInit() {
    await runSerializedTransaction(this.dataSource, async (manager) => {
      await manager.query(
        `CREATE TABLE IF NOT EXISTS "system_behavior_setting_entity" ("id" varchar PRIMARY KEY NOT NULL, "behaviorKey" varchar NOT NULL, "projectId" varchar, "enabled" boolean NOT NULL, "prompts" text NOT NULL DEFAULT '{}', "defaultVersion" varchar NOT NULL, "customized" boolean NOT NULL DEFAULT 0, "createdAt" datetime NOT NULL DEFAULT (datetime('now')), "updatedAt" datetime NOT NULL DEFAULT (datetime('now')))`,
      );
      await manager.query('CREATE UNIQUE INDEX IF NOT EXISTS "UQ_system_behavior_scope" ON "system_behavior_setting_entity" ("behaviorKey", "projectId")');
      await manager.query('CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)');
      const migrationId = '202609010001-explicit-system-automation';
      const applied = (await manager.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [migrationId])) as unknown[];
      if (applied.length) return;

      // Existing installations must become opt-in without depending on an
      // in-memory default. Later user choices are never overwritten because
      // this migration is recorded before returning.
      for (const key of ['memory-extraction', 'self-improvement']) {
        await manager.query(
          `INSERT OR IGNORE INTO system_behavior_setting_entity
           (id, behaviorKey, projectId, enabled, prompts, defaultVersion, customized)
           VALUES (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', abs(random()) % 4 + 1, 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6))), ?, NULL, 0, '{}', ?, 0)`,
          [key, `${key}/v1`],
        );
      }
      await manager.query(
        `UPDATE trigger_entity SET isActive = 0
         WHERE type = 'cron' AND isActive = 1 AND agencyId IN
           (SELECT id FROM agency_entity WHERE name IN ('Memory Extraction', 'Self Improvement'))`,
      );
      const orphaned = (await manager.query(
        `SELECT id FROM trigger_entity
         WHERE projectId IS NULL AND isActive = 0 AND type = 'cron'
           AND (agencyId IN (SELECT id FROM agency_entity WHERE name IN ('Memory Extraction', 'Self Improvement'))
             OR name IN ('Memory Extraction (daily)', 'Self Improvement (daily)'))`,
      )) as Array<{ id: string }>;
      if (orphaned.length)
        this.logger.warn(`removing paused canonical projectless triggers count=${orphaned.length} ids=${orphaned.map((row) => row.id).join(',')}`);
      await manager.query(
        `DELETE FROM trigger_entity
         WHERE projectId IS NULL AND isActive = 0 AND type = 'cron'
           AND (agencyId IN (SELECT id FROM agency_entity WHERE name IN ('Memory Extraction', 'Self Improvement'))
             OR name IN ('Memory Extraction (daily)', 'Self Improvement (daily)'))`,
      );
      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        migrationId,
        JSON.stringify({ kind: 'data-fix', owner: 'explicit-system-automation' }),
      ]);
    });
  }
}
