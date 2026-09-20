import { lstat, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { HARNESS_DIRECTORY_NAME } from '@/server/shared/schemas/harness-git.schema';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { stringify } from 'yaml';
import { ProjectHarnessCreationDetectorService } from '@/server/lilka/projects/domain/services/project-harness-creation-detector.service';
import { isHomeProjectPath } from '@/server/shared/helpers/git-workspace.helper';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { HarnessFilesystemStore } from '../../domain/services/harness-filesystem.store';
import { HarnessManifestParser } from '../../domain/services/harness-manifest-parser.service';
import { HarnessSecurityService } from '../../domain/services/harness-security.service';

@Injectable()
export class HarnessSchemaMigrationSeed implements OnModuleInit {
  private readonly security = new HarnessSecurityService();
  private readonly parser = new HarnessManifestParser(this.security);
  private readonly filesystem = new HarnessFilesystemStore(this.parser, this.security);
  private readonly detector = new ProjectHarnessCreationDetectorService();
  constructor(private readonly dataSource: DataSource) {}

  async onModuleInit(): Promise<void> {
    const projectFolders = await runSerializedTransaction(this.dataSource, async (manager) => {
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
      const projectColumns = new Set(((await manager.query('PRAGMA table_info("project_entity")')) as Array<{ name: string }>).map((column) => column.name));
      if (projectColumns.size > 0 && !projectColumns.has('harnessRepositoryPath')) {
        await manager.query('ALTER TABLE "project_entity" ADD COLUMN "harnessRepositoryPath" varchar');
      }
      if (projectColumns.size > 0 && !projectColumns.has('harnessAdoptionStatus')) {
        await manager.query(`ALTER TABLE "project_entity" ADD COLUMN "harnessAdoptionStatus" varchar NOT NULL DEFAULT 'not_checked'`);
      }
      if (projectColumns.size > 0 && !projectColumns.has('harnessSharingEnabled')) {
        await manager.query('ALTER TABLE "project_entity" ADD COLUMN "harnessSharingEnabled" boolean NOT NULL DEFAULT 0');
      }
      if (projectColumns.size > 0) {
        // Enforce the strict 1:1 model at the database level. SQLite cannot add a
        // UNIQUE constraint via ALTER TABLE ADD COLUMN, so create a partial unique
        // index. NULLs are excluded so embedded-only projects (no dedicated repo)
        // can coexist freely.
        await manager.query(
          'CREATE UNIQUE INDEX IF NOT EXISTS "IDX_project_harness_repository_path" ON "project_entity" ("harnessRepositoryPath") WHERE "harnessRepositoryPath" IS NOT NULL',
        );
      }
      await manager.query(`DELETE FROM "connector_entity" WHERE "authMethod" = 'browser_session' OR lower("providerSlug") = 'whatsapp'`);
      await manager.query(
        `DELETE FROM "harness_trust_decision" WHERE "resourceType" = 'browser-session' OR "resourcePath" LIKE 'resources/browser-sessions/%'`,
      );
      await manager.query(
        `DELETE FROM "harness_projection_state" WHERE "resourceType" = 'browser-session' OR "resourcePath" LIKE 'resources/browser-sessions/%'`,
      );
      const tables = new Set(((await manager.query(`SELECT name FROM sqlite_master WHERE type = 'table'`)) as Array<{ name: string }>).map((row) => row.name));
      if (tables.has('tools')) {
        if (tables.has('tool_call_permission_entity')) {
          await manager.query(`DELETE FROM "tool_call_permission_entity" WHERE "toolId" IN (SELECT "id" FROM "tools" WHERE "name" LIKE 'browse_%')`);
        }
        await manager.query(`DELETE FROM "tools" WHERE "name" LIKE 'browse_%'`);
      }
      if (tables.has('tool_groups')) await manager.query(`DELETE FROM "tool_groups" WHERE "slug" = 'browser_cli'`);
      await manager.query('DROP TABLE IF EXISTS "browse_session_entity"');
      const projects = tables.has('project_entity')
        ? ((await manager.query(
            `SELECT "id", "localFolderPath", "harnessRepositoryPath", "harnessAdoptionStatus", "harnessSharingEnabled" FROM "project_entity" WHERE ("localFolderPath" IS NOT NULL AND trim("localFolderPath") <> '') OR ("harnessRepositoryPath" IS NOT NULL AND trim("harnessRepositoryPath") <> '')`,
          )) as Array<{
            id: string;
            localFolderPath: string | null;
            harnessRepositoryPath: string | null;
            harnessAdoptionStatus: string;
            harnessSharingEnabled: boolean;
          }>)
        : [];
      return projects.map((project) => ({
        ...project,
        harnessRoot: project.harnessRepositoryPath?.trim()
          ? project.harnessRepositoryPath.trim()
          : join(project.localFolderPath as string, HARNESS_DIRECTORY_NAME),
      }));
    });
    for (const project of projectFolders) {
      if (isHomeProjectPath(project.localFolderPath)) continue;
      const interrupted = project.harnessAdoptionStatus === 'initializing';
      const legacy = project.harnessAdoptionStatus === 'not_checked' || interrupted;
      if (!legacy && !(project.harnessAdoptionStatus === 'adopted' && project.harnessSharingEnabled)) continue;
      try {
        const discovery = project.localFolderPath?.trim()
          ? await this.detector.inspect(project.localFolderPath.trim())
          : await this.detector.inspectRoot(project.harnessRoot);
        if (interrupted) await this.filesystem.recoverInterruptedWrites(project.harnessRoot);
        await this.removeLegacyBrowserResources(discovery.harnessPath, project.id);
        if (!legacy) continue;
        const adopted = discovery.status === 'pending_review' && (!discovery.originId || discovery.originId === project.id);
        await this.dataSource.query(`UPDATE "project_entity" SET "harnessAdoptionStatus" = ?, "harnessSharingEnabled" = ? WHERE "id" = ?`, [
          adopted ? 'adopted' : discovery.status,
          adopted ? 1 : 0,
          project.id,
        ]);
      } catch {
        // One invalid legacy Harness must not prevent the application from opening
        // its project review screen. Never retry discovery on later bootstraps.
        await this.dataSource.query(`UPDATE "project_entity" SET "harnessAdoptionStatus" = 'invalid', "harnessSharingEnabled" = 0 WHERE "id" = ?`, [
          project.id,
        ]);
      }
    }
  }

  private async removeLegacyBrowserResources(harnessRoot: string, projectId: string): Promise<void> {
    try {
      const manifest = (await this.filesystem.readResource(harnessRoot, 'manifest.yaml')) as {
        schemaVersion?: number;
        project?: { originId?: string };
        resources?: Record<string, unknown>;
      };
      if (![1, 2].includes(manifest.schemaVersion ?? 0) || (manifest.project?.originId && manifest.project.originId !== projectId)) return;
      if (manifest.resources && Object.hasOwn(manifest.resources, 'browser-session')) {
        delete manifest.resources['browser-session'];
        await this.filesystem.writeManifest(harnessRoot, this.parser.parseManifest(stringify(manifest)));
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      return;
    }
    const resourcePath = join(harnessRoot, 'resources', 'browser-sessions');
    await this.security.assertNoSymlinkEscape(harnessRoot, resourcePath);
    const resourceStats = await lstat(resourcePath).catch((error: NodeJS.ErrnoException) => (error.code === 'ENOENT' ? null : Promise.reject(error)));
    if (resourceStats && !resourceStats.isSymbolicLink() && resourceStats.isDirectory()) await rm(resourcePath, { recursive: true, force: true });
  }
}
