import { Injectable, type OnModuleInit } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

@Injectable()
export class PluginSchemaMigrationSeed implements OnModuleInit {
  constructor(private readonly dataSource: DataSource) {}

  async onModuleInit(): Promise<void> {
    await runSerializedTransaction(this.dataSource, async (manager) => {
      await manager.query(
        `CREATE TABLE IF NOT EXISTS native_plugin (id varchar PRIMARY KEY NOT NULL, namespace varchar NOT NULL UNIQUE, name varchar NOT NULL, description text NOT NULL DEFAULT '', format varchar NOT NULL, scope varchar NOT NULL, projectId varchar, status varchar NOT NULL DEFAULT 'review-required', trusted boolean NOT NULL DEFAULT 0, degradedReason text, activeVersionId varchar, createdAt datetime NOT NULL DEFAULT (datetime('now')), updatedAt datetime NOT NULL DEFAULT (datetime('now')))`,
      );
      const pluginColumns = (await manager.query(`PRAGMA table_info('native_plugin')`)) as Array<{ name: string }>;
      if (!pluginColumns.some((column) => column.name === 'pendingVersionId'))
        await manager.query(`ALTER TABLE native_plugin ADD COLUMN pendingVersionId varchar`);
      await manager.query(
        `CREATE TABLE IF NOT EXISTS native_plugin_version (id varchar PRIMARY KEY NOT NULL, pluginId varchar NOT NULL, version varchar NOT NULL, format varchar NOT NULL, digest varchar(64) NOT NULL, storagePath varchar NOT NULL, manifestPath varchar NOT NULL, license varchar, diagnostics text NOT NULL DEFAULT '[]', provenance varchar NOT NULL DEFAULT 'local-import', createdAt datetime NOT NULL DEFAULT (datetime('now')), UNIQUE(pluginId, digest))`,
      );
      await manager.query(
        `CREATE TABLE IF NOT EXISTS native_plugin_component (id varchar PRIMARY KEY NOT NULL, pluginId varchar NOT NULL, versionId varchar NOT NULL, componentRef varchar NOT NULL, namespace varchar NOT NULL, kind varchar NOT NULL, name varchar NOT NULL, description text NOT NULL DEFAULT '', sourcePath varchar, compatibility varchar NOT NULL, config text NOT NULL DEFAULT '{}', requiredSecrets text NOT NULL DEFAULT '[]', projectionId varchar, projectionType varchar, UNIQUE(versionId, componentRef))`,
      );
      await manager.query(
        `CREATE TABLE IF NOT EXISTS native_plugin_agent_binding (id varchar PRIMARY KEY NOT NULL, pluginId varchar NOT NULL, componentId varchar NOT NULL, agentId varchar NOT NULL, permissionId varchar, active boolean NOT NULL DEFAULT 1, degradedReason text, UNIQUE(agentId, componentId))`,
      );
      await manager.query(
        `CREATE TABLE IF NOT EXISTS native_plugin_secret (id varchar PRIMARY KEY NOT NULL, pluginId varchar NOT NULL, name varchar NOT NULL, value text NOT NULL, createdAt datetime NOT NULL DEFAULT (datetime('now')), updatedAt datetime NOT NULL DEFAULT (datetime('now')), UNIQUE(pluginId, name))`,
      );
      await manager.query(
        `CREATE TABLE IF NOT EXISTS native_plugin_requirement (id varchar PRIMARY KEY NOT NULL, projectId varchar NOT NULL, requirementRef varchar NOT NULL, format varchar NOT NULL, version varchar NOT NULL, digest varchar(64) NOT NULL, source text, componentRefs text NOT NULL DEFAULT '[]', bindings text NOT NULL DEFAULT '[]', status varchar NOT NULL DEFAULT 'unresolved', resolvedPluginId varchar, message text, createdAt datetime NOT NULL DEFAULT (datetime('now')), updatedAt datetime NOT NULL DEFAULT (datetime('now')), UNIQUE(projectId, requirementRef))`,
      );
      await manager.query('CREATE INDEX IF NOT EXISTS IDX_native_plugin_project_status ON native_plugin(projectId, status)');
      await manager.query('CREATE INDEX IF NOT EXISTS IDX_native_plugin_component_plugin ON native_plugin_component(pluginId, versionId)');
      await manager.query('CREATE INDEX IF NOT EXISTS IDX_native_plugin_binding_plugin ON native_plugin_agent_binding(pluginId)');
      await manager.query('CREATE INDEX IF NOT EXISTS IDX_native_plugin_secret_plugin ON native_plugin_secret(pluginId)');
      await manager.query('CREATE INDEX IF NOT EXISTS IDX_native_plugin_requirement_project ON native_plugin_requirement(projectId, status)');
    });
  }
}
