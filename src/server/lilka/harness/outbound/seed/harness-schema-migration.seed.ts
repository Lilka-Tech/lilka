import { lstat, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { parseDocument, stringify } from 'yaml';

@Injectable()
export class HarnessSchemaMigrationSeed implements OnModuleInit {
  constructor(private readonly dataSource: DataSource) {}

  async onModuleInit(): Promise<void> {
    const projectFolders = await this.dataSource.transaction(async (manager) => {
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
      const projects = (await manager.query(
        `SELECT "localFolderPath" FROM "project_entity" WHERE "localFolderPath" IS NOT NULL AND trim("localFolderPath") <> ''`,
      )) as Array<{ localFolderPath: string }>;
      return [...new Set(projects.map((project) => project.localFolderPath))];
    });
    for (const projectFolder of projectFolders) await this.removeLegacyBrowserResources(projectFolder);
  }

  private async removeLegacyBrowserResources(projectFolder: string): Promise<void> {
    const harnessRoot = join(projectFolder, '.lilka');
    const manifestPath = join(harnessRoot, 'manifest.yaml');
    try {
      const manifestStats = await lstat(manifestPath);
      if (!manifestStats.isSymbolicLink() && manifestStats.isFile()) {
        const document = parseDocument(await readFile(manifestPath, 'utf8'), { prettyErrors: true, strict: true });
        if (document.errors.length) throw new Error(document.errors.map((error) => error.message).join('; '));
        const manifest = document.toJS({ maxAliasCount: 0 }) as { resources?: Record<string, unknown> };
        if (manifest.resources && Object.hasOwn(manifest.resources, 'browser-session')) {
          delete manifest.resources['browser-session'];
          const temporaryPath = `${manifestPath}.browser-session-cleanup.tmp`;
          await writeFile(temporaryPath, stringify(manifest, { aliasDuplicateObjects: false, lineWidth: 120, sortMapEntries: true }), 'utf8');
          await rename(temporaryPath, manifestPath);
        }
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    const resourcePath = join(harnessRoot, 'resources', 'browser-sessions');
    const resourceStats = await lstat(resourcePath).catch((error: NodeJS.ErrnoException) => (error.code === 'ENOENT' ? null : Promise.reject(error)));
    if (resourceStats && !resourceStats.isSymbolicLink() && resourceStats.isDirectory()) await rm(resourcePath, { recursive: true, force: true });
  }
}
