import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

@Injectable()
export class GuideMigrationSeed implements OnModuleInit {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}
  async onModuleInit() {
    await runSerializedTransaction(this.dataSource, async (manager) => {
      await manager.query(`CREATE TABLE IF NOT EXISTS "guide_entity" (
        "id" varchar PRIMARY KEY NOT NULL, "projectId" varchar NOT NULL, "name" varchar(200) NOT NULL, "description" text NOT NULL DEFAULT '',
        "kind" varchar NOT NULL, "sourceType" varchar NOT NULL, "sourcePath" text, "managedContent" text, "loading" varchar NOT NULL DEFAULT 'on-demand',
        "matchers" text NOT NULL DEFAULT '{}', "isPublic" boolean NOT NULL DEFAULT 1, "audience" varchar NOT NULL DEFAULT 'all-project-agents', "isActive" boolean NOT NULL DEFAULT 1,
        "isProtected" boolean NOT NULL DEFAULT 0, "contentHash" varchar NOT NULL DEFAULT '', "version" integer NOT NULL DEFAULT 1,
        "createdAt" datetime NOT NULL DEFAULT (datetime('now')), "updatedAt" datetime NOT NULL DEFAULT (datetime('now')))`);
      await manager.query('CREATE UNIQUE INDEX IF NOT EXISTS "UQ_guide_project_name" ON "guide_entity" ("projectId", "name")');
      await manager.query(`CREATE TABLE IF NOT EXISTS "agent_guide_binding_entity" (
        "id" varchar PRIMARY KEY NOT NULL, "agentId" varchar NOT NULL, "guideId" varchar NOT NULL DEFAULT '', "mode" varchar NOT NULL DEFAULT 'available', "alwaysLoadForAgent" boolean NOT NULL DEFAULT 0,
        FOREIGN KEY("guideId") REFERENCES "guide_entity"("id") ON DELETE CASCADE)`);
      await manager.query('CREATE UNIQUE INDEX IF NOT EXISTS "UQ_agent_guide_binding" ON "agent_guide_binding_entity" ("agentId", "guideId")');
      const guideColumns = new Set((await manager.query('PRAGMA table_info("guide_entity")')).map((column: { name: string }) => column.name));
      if (!guideColumns.has('audience'))
        await manager.query('ALTER TABLE "guide_entity" ADD COLUMN "audience" varchar NOT NULL DEFAULT \'all-project-agents\'');
      await manager.query('UPDATE "guide_entity" SET "audience" = CASE WHEN "isPublic" = 1 THEN \'all-project-agents\' ELSE \'selected-agents\' END');
      await manager.query('UPDATE "guide_entity" SET "loading" = \'on-match\' WHERE "loading" = \'required-on-match\'');
      // A project may historically hold more than one `project-instructions`
      // guide (e.g. from repeated imports). Renaming them all to 'agents.md'
      // would collide on UQ_guide_project_name (projectId, name). Keep the
      // earliest per project as the canonical agents.md and drop the rest before
      // the rename so the unique index is never violated.
      await manager.query(`DELETE FROM "guide_entity" WHERE "kind" = 'project-instructions' AND "id" NOT IN (
        SELECT "id" FROM (
          SELECT "id", ROW_NUMBER() OVER (PARTITION BY "projectId" ORDER BY "createdAt", "id") AS rn
          FROM "guide_entity" WHERE "kind" = 'project-instructions'
        ) WHERE rn = 1
      )`);
      // Also guard against a pre-existing distinct guide already named 'agents.md'
      // in the same project: skip the rename for a project where that would
      // duplicate an unrelated guide, leaving the canonical row's current name.
      await manager.query(`UPDATE "guide_entity" SET "name" = 'agents.md', "sourcePath" = 'agents.md', "audience" = 'all-project-agents', "isPublic" = 1
        WHERE "kind" = 'project-instructions'
        AND NOT EXISTS (
          SELECT 1 FROM "guide_entity" other
          WHERE other."projectId" = "guide_entity"."projectId" AND other."name" = 'agents.md' AND other."id" <> "guide_entity"."id"
        )`);
      const bindingColumns = new Set((await manager.query('PRAGMA table_info("agent_guide_binding_entity")')).map((column: { name: string }) => column.name));
      if (!bindingColumns.has('alwaysLoadForAgent'))
        await manager.query('ALTER TABLE "agent_guide_binding_entity" ADD COLUMN "alwaysLoadForAgent" boolean NOT NULL DEFAULT 0');
      await manager.query('UPDATE "agent_guide_binding_entity" SET "alwaysLoadForAgent" = CASE WHEN "mode" = \'required\' THEN 1 ELSE 0 END');
      await manager.query(`CREATE TABLE IF NOT EXISTS "guide_type_entity" (
        "id" varchar PRIMARY KEY NOT NULL, "projectId" varchar NOT NULL, "slug" varchar(100) NOT NULL, "displayName" varchar(200) NOT NULL,
        "description" text NOT NULL DEFAULT '', "reserved" boolean NOT NULL DEFAULT 0,
        "createdAt" datetime NOT NULL DEFAULT (datetime('now')), "updatedAt" datetime NOT NULL DEFAULT (datetime('now')))`);
      await manager.query('CREATE UNIQUE INDEX IF NOT EXISTS "UQ_guide_type_project_slug" ON "guide_type_entity" ("projectId", "slug")');
      await manager.query(`INSERT OR IGNORE INTO "guide_type_entity" ("id", "projectId", "slug", "displayName", "description", "reserved")
        SELECT lower(hex(randomblob(16))), "projectId", "kind", replace("kind", '-', ' '), '', CASE WHEN "kind" = 'project-instructions' THEN 1 ELSE 0 END
        FROM "guide_entity" GROUP BY "projectId", "kind"`);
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
