import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

@Injectable()
export class GuideMigrationSeed implements OnModuleInit {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}
  async onModuleInit() {
    await runSerializedTransaction(this.dataSource, async (manager) => {
      await manager.query(`CREATE TABLE IF NOT EXISTS "guide_entity" (
        "id" varchar PRIMARY KEY NOT NULL, "projectId" varchar NOT NULL, "name" varchar(200) NOT NULL, "description" text NOT NULL DEFAULT '',
        "kind" varchar NOT NULL, "sourceType" varchar NOT NULL, "sourcePath" text, "managedContent" text, "loading" varchar NOT NULL DEFAULT 'on-demand',
        "matchers" text NOT NULL DEFAULT '{}', "isPublic" boolean NOT NULL DEFAULT 1, "isActive" boolean NOT NULL DEFAULT 1,
        "isProtected" boolean NOT NULL DEFAULT 0, "contentHash" varchar NOT NULL DEFAULT '', "version" integer NOT NULL DEFAULT 1,
        "createdAt" datetime NOT NULL DEFAULT (datetime('now')), "updatedAt" datetime NOT NULL DEFAULT (datetime('now')))`);
      await manager.query('CREATE UNIQUE INDEX IF NOT EXISTS "UQ_guide_project_name" ON "guide_entity" ("projectId", "name")');
      await manager.query(`CREATE TABLE IF NOT EXISTS "agent_guide_binding_entity" (
        "id" varchar PRIMARY KEY NOT NULL, "agentId" varchar NOT NULL, "guideId" varchar NOT NULL, "mode" varchar NOT NULL DEFAULT 'available',
        FOREIGN KEY("guideId") REFERENCES "guide_entity"("id") ON DELETE CASCADE)`);
      await manager.query('CREATE UNIQUE INDEX IF NOT EXISTS "UQ_agent_guide_binding" ON "agent_guide_binding_entity" ("agentId", "guideId")');
      await manager.query(`CREATE TABLE IF NOT EXISTS "guide_read_entity" (
        "id" varchar PRIMARY KEY NOT NULL, "projectId" varchar NOT NULL, "guideId" varchar NOT NULL, "agentId" varchar,
        "generationRunId" varchar, "version" integer NOT NULL, "contentHash" varchar NOT NULL, "estimatedTokens" integer NOT NULL,
        "createdAt" datetime NOT NULL DEFAULT (datetime('now')))`);
      await manager.query('CREATE INDEX IF NOT EXISTS "IDX_guide_read_project_guide_created" ON "guide_read_entity" ("projectId", "guideId", "createdAt")');
      await manager.query(`CREATE TABLE IF NOT EXISTS "guide_revision_entity" (
        "id" varchar PRIMARY KEY NOT NULL, "projectId" varchar NOT NULL, "guideId" varchar NOT NULL, "version" integer NOT NULL,
        "contentHash" varchar NOT NULL, "snapshot" text, "createdAt" datetime NOT NULL DEFAULT (datetime('now')))`);
      const revisionColumns = new Set((await manager.query('PRAGMA table_info("guide_revision_entity")')).map((column: { name: string }) => column.name));
      if (!revisionColumns.has('snapshot')) await manager.query('ALTER TABLE "guide_revision_entity" ADD COLUMN "snapshot" text');
      await manager.query('CREATE UNIQUE INDEX IF NOT EXISTS "UQ_guide_revision_version" ON "guide_revision_entity" ("guideId", "version")');
    });
  }
}
