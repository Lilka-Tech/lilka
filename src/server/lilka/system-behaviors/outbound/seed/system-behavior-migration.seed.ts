import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

@Injectable()
export class SystemBehaviorMigrationSeed implements OnModuleInit {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}
  async onModuleInit() {
    await this.dataSource.transaction(async (manager) => {
      await manager.query(`CREATE TABLE IF NOT EXISTS "system_behavior_setting_entity" ("id" varchar PRIMARY KEY NOT NULL, "behaviorKey" varchar NOT NULL, "projectId" varchar, "enabled" boolean NOT NULL, "prompts" text NOT NULL DEFAULT '{}', "defaultVersion" varchar NOT NULL, "customized" boolean NOT NULL DEFAULT 0, "createdAt" datetime NOT NULL DEFAULT (datetime('now')), "updatedAt" datetime NOT NULL DEFAULT (datetime('now')))`);
      await manager.query('CREATE UNIQUE INDEX IF NOT EXISTS "UQ_system_behavior_scope" ON "system_behavior_setting_entity" ("behaviorKey", "projectId")');
    });
  }
}
