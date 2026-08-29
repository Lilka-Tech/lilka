import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { DataSource } from 'typeorm';

@Injectable()
export class HarnessSchemaMigrationSeed implements OnApplicationBootstrap {
  constructor(private readonly dataSource: DataSource) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await manager.query(`CREATE TABLE IF NOT EXISTS harness_trust_decision (id varchar PRIMARY KEY NOT NULL, projectId varchar NOT NULL, resourcePath varchar NOT NULL, resourceType varchar NOT NULL, digest varchar(64) NOT NULL, decision varchar NOT NULL, reason text, userId varchar, createdAt datetime NOT NULL DEFAULT (datetime('now')), UNIQUE(projectId, resourcePath, digest))`);
      await manager.query(`CREATE INDEX IF NOT EXISTS IDX_harness_trust_project_path ON harness_trust_decision(projectId, resourcePath)`);
      await manager.query(`CREATE TABLE IF NOT EXISTS harness_projection_state (id varchar PRIMARY KEY NOT NULL, projectId varchar NOT NULL, resourcePath varchar NOT NULL, resourceType varchar NOT NULL, appliedDigest varchar(64), status varchar NOT NULL DEFAULT 'pending', lastError text, createdAt datetime NOT NULL DEFAULT (datetime('now')), updatedAt datetime NOT NULL DEFAULT (datetime('now')), UNIQUE(projectId, resourcePath))`);
      await manager.query(`CREATE INDEX IF NOT EXISTS IDX_harness_projection_project_status ON harness_projection_state(projectId, status)`);
    });
  }
}
