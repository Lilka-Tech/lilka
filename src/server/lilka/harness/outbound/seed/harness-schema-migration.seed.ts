import { Injectable, type OnModuleInit } from '@nestjs/common';
import { DataSource } from 'typeorm';

@Injectable()
export class HarnessSchemaMigrationSeed implements OnModuleInit {
  constructor(private readonly dataSource: DataSource) {}

  async onModuleInit(): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await manager.query(
        `CREATE TABLE IF NOT EXISTS harness_trust_decision (id varchar PRIMARY KEY NOT NULL, projectId varchar NOT NULL, resourcePath varchar NOT NULL, resourceType varchar NOT NULL, digest varchar(64) NOT NULL, decision varchar NOT NULL, reason text, userId varchar, createdAt datetime NOT NULL DEFAULT (datetime('now')), UNIQUE(projectId, resourcePath, digest))`,
      );
      await manager.query(`CREATE INDEX IF NOT EXISTS IDX_harness_trust_project_path ON harness_trust_decision(projectId, resourcePath)`);
      await manager.query(
        `CREATE TABLE IF NOT EXISTS harness_projection_state (id varchar PRIMARY KEY NOT NULL, projectId varchar NOT NULL, resourcePath varchar NOT NULL, resourceType varchar NOT NULL, appliedDigest varchar(64), status varchar NOT NULL DEFAULT 'pending', lastError text, createdAt datetime NOT NULL DEFAULT (datetime('now')), updatedAt datetime NOT NULL DEFAULT (datetime('now')), UNIQUE(projectId, resourcePath))`,
      );
      await manager.query(`CREATE INDEX IF NOT EXISTS IDX_harness_projection_project_status ON harness_projection_state(projectId, status)`);
      const providerColumns = new Set(((await manager.query('PRAGMA table_info("provider_entity")')) as Array<{ name: string }>).map((column) => column.name));
      if (providerColumns.size > 0 && !providerColumns.has('configurationRequired')) {
        await manager.query('ALTER TABLE "provider_entity" ADD COLUMN "configurationRequired" boolean NOT NULL DEFAULT 0');
      }
    });
  }
}
