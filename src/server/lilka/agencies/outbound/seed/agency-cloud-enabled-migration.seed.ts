import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

export const AGENCY_CLOUD_ENABLED_MIGRATION_ID = '202609101000-agency-cloud-enabled';

@Injectable()
export class AgencyCloudEnabledMigrationSeed implements OnModuleInit {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async onModuleInit(): Promise<void> {
    await this.dataSource.query(
      'CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)',
    );
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const columns = (await manager.query('PRAGMA table_info("agency_entity")')) as Array<{ name: string }>;
      const existing = new Set(columns.map(({ name }) => name));
      if (!existing.has('cloudEnabled')) {
        await manager.query('ALTER TABLE "agency_entity" ADD COLUMN "cloudEnabled" boolean NOT NULL DEFAULT (1)');
      }
      await manager.query('INSERT OR IGNORE INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        AGENCY_CLOUD_ENABLED_MIGRATION_ID,
        JSON.stringify({ column: 'cloudEnabled', default: true }),
      ]);
    });
  }
}
