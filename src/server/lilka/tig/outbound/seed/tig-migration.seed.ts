import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource, type EntityManager } from 'typeorm';
import { serializeDataSourceWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

const MIGRATION_ID = '202608290001-tig-v1';
const MIGRATION_V2_ID = '202608290002-tig-v2-repair';
const MIGRATION_V3_ID = '202608290003-tig-root-preference';
const MIGRATION_V4_ID = '202608290004-tig-git-operation-state';
const MIGRATION_V5_ID = '202608290005-tig-terminal-owner';
const MIGRATION_V6_ID = '202608290006-tig-member-identity-repair';
const MIGRATION_V7_ID = '202608290007-tig-git-authorization-source';
const MIGRATION_V8_ID = '202608290008-tig-only-cutover';
const MIGRATION_V9_ID = '202608290009-tig-legacy-table-cleanup';
const MIGRATION_V10_ID = '202608290010-tig-git-base-branch';

@Injectable()
export class TigMigrationSeed implements OnApplicationBootstrap {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectPinoLogger(TigMigrationSeed.name) private readonly logger: PinoLogger,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.ensureApplied();
  }

  async ensureApplied(): Promise<void> {
    await serializeDataSourceWrite(this.dataSource, () => this.migrate());
  }

  private async migrate(): Promise<void> {
    await this.dataSource.query(
      'CREATE TABLE IF NOT EXISTS lilka_schema_migration (id varchar PRIMARY KEY NOT NULL, appliedAt datetime NOT NULL, metadata text)',
    );
    await this.dataSource.transaction(async (manager) => {
      const applied = (await manager.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [MIGRATION_ID])) as unknown[];
      if (applied.length) return;
      await this.createTables(manager);
      await this.addScopeColumns(manager);
      await this.backfill(manager);
      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        MIGRATION_ID,
        JSON.stringify({ mode: 'tig-only' }),
      ]);
    });
    await this.migrateV2();
    await this.migrateV3();
    await this.migrateV4();
    await this.migrateV5();
    await this.migrateV6();
    await this.migrateV7();
    await this.migrateV8();
    await this.migrateV9();
    await this.migrateV10();
    this.logger.info('TIG v1 schema applied');
  }

  private async migrateV10(): Promise<void> {
    const applied = (await this.dataSource.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [MIGRATION_V10_ID])) as unknown[];
    if (applied.length) return;
    await this.dataSource.transaction(async (manager) => {
      await this.addColumnIfMissing(manager, 'tig_root_member_entity', 'baseBranch', 'text');
      await this.addColumnIfMissing(manager, 'tig_session_entity', 'baseBranch', 'text');
      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        MIGRATION_V10_ID,
        JSON.stringify({ reason: 'logical Git base per TIG Root member and session' }),
      ]);
    });
  }

  private async migrateV9(): Promise<void> {
    const applied = (await this.dataSource.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [MIGRATION_V9_ID])) as unknown[];
    if (applied.length) return;
    await this.dataSource.transaction(async (manager) => {
      for (const table of ['workspace_promotion_lease', 'workspace_root_event_entity', 'workspace_root_promotion_entity']) {
        await manager.query(`DROP TABLE IF EXISTS ${table}`);
      }
      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        MIGRATION_V9_ID,
        JSON.stringify({ mode: 'tig-only', remainingLegacyTablesRemoved: true }),
      ]);
    });
  }

  private async migrateV8(): Promise<void> {
    const applied = (await this.dataSource.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [MIGRATION_V8_ID])) as unknown[];
    if (applied.length) return;
    const backupPath = await this.backupDatabase('pre-tig-only');
    await this.dataSource.transaction(async (manager) => {
      await this.addColumnIfMissing(manager, 'tig_root_member_entity', 'driver', "text NOT NULL DEFAULT 'git'");
      await this.addColumnIfMissing(manager, 'tig_session_entity', 'driver', "text NOT NULL DEFAULT 'git'");
      await this.addColumnIfMissing(manager, 'tig_checkpoint_entity', 'driver', "text NOT NULL DEFAULT 'git'");
      await this.addColumnIfMissing(manager, 'tig_checkpoint_entity', 'manifestTreeHash', 'text');
      await this.addColumnIfMissing(manager, 'task_comment_entity', 'tigRootId', 'text');
      for (const table of [
        'workspace_lineage_entity',
        'workspace_root_entity',
        'workspace_session_entity',
        'workspace_bundle_entity',
        'workspace_bundle_promotion_entity',
        'workspace_bundle_promotion_member_entity',
        'workspace_reconciliation_request_entity',
        'task_revision_entity',
        'task_revision_set_entity',
        'conversation_workspace_segment_entity',
      ])
        await manager.query(`DROP TABLE IF EXISTS ${table}`);
      const obsoleteColumns: Record<string, string[]> = {
        task_entity: ['workspaceLineageId', 'workspaceRootId', 'workspaceBundleId', 'workspaceReconciliationRequestId', 'parentRevisionId'],
        conversation_entity: ['workspaceLineageId', 'workspaceBundleId', 'workspaceRootSelection'],
        message_entity: ['workspaceSegmentId'],
        change_scope_entity: ['legacyLineageId'],
        change_scope_repository_entity: ['workspaceBundleId', 'lineageId', 'workspaceSessionId'],
        tig_root_member_entity: ['legacyWorkspaceRootId'],
        execution_trace_entity: ['workspaceLineageId', 'workspaceBundleId'],
        task_comment_entity: ['lineageId'],
      };
      for (const [table, columns] of Object.entries(obsoleteColumns)) {
        const exists = (await manager.query("SELECT name FROM sqlite_master WHERE type='table' AND name=?", [table])) as unknown[];
        if (!exists.length) continue;
        const current = (await manager.query(`PRAGMA table_info(${table})`)) as Array<{ name: string }>;
        for (const column of columns) {
          if (!current.some((item) => item.name === column)) continue;
          const indexes = (await manager.query("SELECT name, sql FROM sqlite_master WHERE type='index' AND tbl_name=? AND sql IS NOT NULL", [table])) as Array<{
            name: string;
            sql: string;
          }>;
          for (const index of indexes) {
            if (new RegExp(`(?:\\b|["\\[]])${column}(?:\\b|["\\]])`, 'i').test(index.sql)) {
              await manager.query(`DROP INDEX IF EXISTS "${index.name.replaceAll('"', '""')}"`);
            }
          }
          await manager.query(`ALTER TABLE ${table} DROP COLUMN ${column}`);
        }
      }
      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        MIGRATION_V8_ID,
        JSON.stringify({ mode: 'tig-only', legacyTablesRemoved: true, backupPath }),
      ]);
    });
  }

  private async migrateV7(): Promise<void> {
    const applied = (await this.dataSource.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [MIGRATION_V7_ID])) as unknown[];
    if (applied.length) return;
    await this.dataSource.transaction(async (manager) => {
      await this.addColumnIfMissing(manager, 'tig_git_operation_entity', 'authorizationSource', "text NOT NULL DEFAULT 'USER_MESSAGE'");
      await manager.query("UPDATE tig_git_operation_entity SET authorizationSource='USER_TERMINAL' WHERE turnId LIKE 'terminal:%'");
      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        MIGRATION_V7_ID,
        JSON.stringify({ reason: 'explicit USER_MESSAGE versus USER_TERMINAL provenance' }),
      ]);
    });
  }

  private async migrateV6(): Promise<void> {
    const applied = (await this.dataSource.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [MIGRATION_V6_ID])) as unknown[];
    if (applied.length) return;
    await this.dataSource.transaction(async (manager) => {
      const duplicates = (await manager.query(`SELECT rootId, repositoryPath FROM tig_root_member_entity
        GROUP BY rootId, repositoryPath HAVING count(*) > 1`)) as Array<{ rootId: string; repositoryPath: string }>;
      for (const duplicate of duplicates) {
        const members = (await manager.query(`SELECT * FROM tig_root_member_entity WHERE rootId=? AND repositoryPath=?`, [
          duplicate.rootId,
          duplicate.repositoryPath,
        ])) as Array<Record<string, string | null>>;
        const canonical = members.find((member) => member.currentCheckpointId) ?? members[0];
        const source = members.find((member) => member.currentCheckpointId) ?? canonical;
        await manager.query(`UPDATE tig_root_member_entity SET currentCheckpointId=?, materializedPath=?, status=?, integrationError=? WHERE id=?`, [
          source.currentCheckpointId,
          source.materializedPath,
          source.status,
          source.integrationError,
          canonical.id,
        ]);
        for (const member of members) {
          if (member.id === canonical.id) continue;
          await manager.query('UPDATE tig_checkpoint_entity SET rootMemberId=?, repositoryId=? WHERE rootMemberId=?', [
            canonical.id,
            canonical.repositoryId,
            member.id,
          ]);
          await manager.query('UPDATE OR IGNORE tig_session_entity SET rootMemberId=?, repositoryId=? WHERE rootMemberId=?', [
            canonical.id,
            canonical.repositoryId,
            member.id,
          ]);
          await manager.query('DELETE FROM tig_session_entity WHERE rootMemberId=?', [member.id]);
          await manager.query('DELETE FROM tig_root_member_entity WHERE id=?', [member.id]);
        }
      }
      await manager.query('CREATE UNIQUE INDEX IF NOT EXISTS uq_tig_member_root_path ON tig_root_member_entity(rootId, repositoryPath)');
      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        MIGRATION_V6_ID,
        JSON.stringify({ repairedDuplicateGroups: duplicates.length }),
      ]);
    });
  }

  private async migrateV5(): Promise<void> {
    const applied = (await this.dataSource.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [MIGRATION_V5_ID])) as unknown[];
    if (applied.length) return;
    await this.dataSource.transaction(async (manager) => {
      await this.addColumnIfMissing(manager, 'change_scope_entity', 'terminalSessionId', 'text');
      await manager.query('CREATE INDEX IF NOT EXISTS idx_change_scope_terminal_session ON change_scope_entity(terminalSessionId)');
      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        MIGRATION_V5_ID,
        JSON.stringify({ reason: 'TIG-owned human terminal scopes' }),
      ]);
    });
  }

  private async migrateV3(): Promise<void> {
    const applied = (await this.dataSource.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [MIGRATION_V3_ID])) as unknown[];
    if (applied.length) return;
    await this.dataSource.transaction(async (manager) => {
      await manager.query(`CREATE TABLE IF NOT EXISTS tig_root_preference_entity (
        id varchar PRIMARY KEY NOT NULL, userId text NOT NULL, projectId text NOT NULL, rootId text NOT NULL,
        updatedAt datetime NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
      await manager.query('CREATE UNIQUE INDEX IF NOT EXISTS uq_tig_root_preference_user_project ON tig_root_preference_entity(userId, projectId)');
      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        MIGRATION_V3_ID,
        JSON.stringify({ reason: 'server-owned active TIG Root preference' }),
      ]);
    });
  }

  private async migrateV4(): Promise<void> {
    const applied = (await this.dataSource.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [MIGRATION_V4_ID])) as unknown[];
    if (applied.length) return;
    await this.dataSource.transaction(async (manager) => {
      await this.addColumnIfMissing(manager, 'tig_git_operation_entity', 'beforeState', 'text');
      await this.addColumnIfMissing(manager, 'tig_git_operation_entity', 'afterState', 'text');
      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        MIGRATION_V4_ID,
        JSON.stringify({ reason: 'complete Git state reconciliation journal' }),
      ]);
    });
  }

  private async migrateV2(): Promise<void> {
    const applied = (await this.dataSource.query('SELECT id FROM lilka_schema_migration WHERE id = ?', [MIGRATION_V2_ID])) as unknown[];
    if (applied.length) return;
    const backupPath = await this.backupDatabase('pre-tig-v2');
    await this.dataSource.transaction(async (manager) => {
      const before = await this.audit(manager);
      await this.addColumnIfMissing(manager, 'conversation_entity', 'tigRootId', 'text');
      await this.addColumnIfMissing(manager, 'task_entity', 'tigRootId', 'text');
      await this.addScopeColumns(manager);
      await manager.query(`INSERT OR IGNORE INTO tig_root_entity(id, projectId, name, status)
        SELECT lower(hex(randomblob(16))), id, 'Principal', 'active' FROM project_entity`);
      for (const table of ['conversation_entity', 'task_entity']) {
        await manager.query(`UPDATE ${table} SET tigRootId = (
          SELECT id FROM tig_root_entity WHERE projectId = ${table}.projectId AND name = 'Principal'
        ) WHERE tigRootId IS NULL AND projectId IS NOT NULL`);
      }
      await manager.query(`UPDATE change_scope_entity SET tigRootId = (
        SELECT id FROM tig_root_entity WHERE projectId = change_scope_entity.projectId AND name = 'Principal'
      ) WHERE tigRootId IS NULL AND projectId IS NOT NULL`);
      const after = await this.audit(manager);
      await manager.query('INSERT INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
        MIGRATION_V2_ID,
        JSON.stringify({ backupPath, before, after, mode: 'tig-only' }),
      ]);
      this.logger.info({ backupPath, before, after }, 'TIG v2 repair migration applied');
    });
  }

  private async backupDatabase(label: string): Promise<string | null> {
    const database = this.dataSource.options.type === 'sqlite' ? this.dataSource.options.database : null;
    if (typeof database !== 'string' || database === ':memory:' || !existsSync(database)) return null;
    const timestamp = new Date().toISOString().replaceAll(/[:.]/g, '-');
    const backupPath = join(dirname(database), `lilka.${label}.${timestamp}.db`);
    const escaped = backupPath.replaceAll("'", "''");
    await this.dataSource.query(`VACUUM INTO '${escaped}'`);
    return backupPath;
  }

  private async audit(manager: EntityManager): Promise<Record<string, number | null>> {
    const count = async (sql: string): Promise<number | null> => {
      try {
        const rows = (await manager.query(sql)) as Array<{ total: number }>;
        return Number(rows[0]?.total ?? 0);
      } catch {
        return null;
      }
    };
    return {
      projectsWithoutPrincipal: await count(`SELECT count(*) total FROM project_entity p WHERE NOT EXISTS (
        SELECT 1 FROM tig_root_entity r WHERE r.projectId = p.id AND r.name = 'Principal')`),
      conversationsWithoutRoot: await count('SELECT count(*) total FROM conversation_entity WHERE projectId IS NOT NULL AND tigRootId IS NULL'),
      tasksWithoutRoot: await count('SELECT count(*) total FROM task_entity WHERE projectId IS NOT NULL AND tigRootId IS NULL'),
      scopesWithoutRoot: await count('SELECT count(*) total FROM change_scope_entity WHERE projectId IS NOT NULL AND tigRootId IS NULL'),
      roots: await count('SELECT count(*) total FROM tig_root_entity'),
      members: await count('SELECT count(*) total FROM tig_root_member_entity'),
      sessions: await count('SELECT count(*) total FROM tig_session_entity'),
      checkpoints: await count('SELECT count(*) total FROM tig_checkpoint_entity'),
    };
  }

  private async addColumnIfMissing(manager: EntityManager, table: string, column: string, definition: string): Promise<void> {
    const exists = (await manager.query("SELECT name FROM sqlite_master WHERE type='table' AND name=?", [table])) as unknown[];
    if (!exists.length) return;
    const columns = (await manager.query(`PRAGMA table_info(${table})`)) as Array<{ name: string }>;
    if (!columns.some((item) => item.name === column)) await manager.query(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }

  private async createTables(manager: EntityManager): Promise<void> {
    await manager.query(`CREATE TABLE IF NOT EXISTS tig_root_entity (
      id varchar PRIMARY KEY NOT NULL, projectId text NOT NULL, name text NOT NULL,
      status text NOT NULL DEFAULT 'active', integrationError text,
      createdAt datetime NOT NULL DEFAULT CURRENT_TIMESTAMP, updatedAt datetime NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
    await manager.query('CREATE UNIQUE INDEX IF NOT EXISTS uq_tig_root_project_name ON tig_root_entity(projectId, name)');
    await manager.query('CREATE INDEX IF NOT EXISTS idx_tig_root_project_status ON tig_root_entity(projectId, status)');
    await manager.query(`CREATE TABLE IF NOT EXISTS tig_root_member_entity (
      id varchar PRIMARY KEY NOT NULL, rootId text NOT NULL, repositoryId text NOT NULL, repositoryPath text NOT NULL,
      repositoryRelativePath text NOT NULL, materializedPath text NOT NULL, currentCheckpointId text, baseBranch text,
      driver text NOT NULL DEFAULT 'git', status text NOT NULL DEFAULT 'active', integrationError text,
      createdAt datetime NOT NULL DEFAULT CURRENT_TIMESTAMP, updatedAt datetime NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
    await manager.query('CREATE UNIQUE INDEX IF NOT EXISTS uq_tig_member_root_repository ON tig_root_member_entity(rootId, repositoryId)');
    await manager.query(`CREATE TABLE IF NOT EXISTS tig_session_entity (
      id varchar PRIMARY KEY NOT NULL, rootId text NOT NULL, rootMemberId text NOT NULL, scopeId text NOT NULL,
      repositoryId text NOT NULL, workspacePath text NOT NULL, baseCheckpointId text NOT NULL, currentCheckpointId text, baseBranch text,
      driver text NOT NULL DEFAULT 'git', status text NOT NULL DEFAULT 'active', createdAt datetime NOT NULL DEFAULT CURRENT_TIMESTAMP, updatedAt datetime NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
    await manager.query('CREATE UNIQUE INDEX IF NOT EXISTS uq_tig_session_scope_repository ON tig_session_entity(scopeId, repositoryId)');
    await manager.query(`CREATE TABLE IF NOT EXISTS tig_checkpoint_entity (
      id varchar PRIMARY KEY NOT NULL, rootId text, rootMemberId text, scopeId text, sessionId text, repositoryId text,
      parentCheckpointId text, gitHeadSha text NOT NULL, treeSha text NOT NULL, checkpointCommitSha text NOT NULL,
      diffHash text NOT NULL, privateRef text NOT NULL, source text NOT NULL, executionId text, attemptId text,
      driver text NOT NULL DEFAULT 'git', manifestTreeHash text,
      createdAt datetime NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
    await manager.query('CREATE INDEX IF NOT EXISTS idx_tig_checkpoint_scope_created ON tig_checkpoint_entity(scopeId, createdAt)');
    await manager.query('CREATE INDEX IF NOT EXISTS idx_tig_checkpoint_member_created ON tig_checkpoint_entity(rootMemberId, createdAt)');
    await manager.query(`CREATE TABLE IF NOT EXISTS tig_git_operation_entity (
      id varchar PRIMARY KEY NOT NULL, scopeId text NOT NULL, turnId text NOT NULL, authorizationSource text NOT NULL DEFAULT 'USER_MESSAGE', repositoryId text NOT NULL,
      operation text NOT NULL, args text NOT NULL, cwd text NOT NULL, beforeHeadSha text, afterHeadSha text,
      branch text, remote text, refspec text, beforeState text, afterState text, preCheckpointId text, postCheckpointId text,
      status text NOT NULL DEFAULT 'running', error text,
      createdAt datetime NOT NULL DEFAULT CURRENT_TIMESTAMP, updatedAt datetime NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
    await manager.query('CREATE INDEX IF NOT EXISTS idx_tig_git_operation_scope_turn ON tig_git_operation_entity(scopeId, turnId, createdAt)');
  }

  private async addScopeColumns(manager: EntityManager): Promise<void> {
    const tables = (await manager.query("SELECT name FROM sqlite_master WHERE type='table' AND name='change_scope_entity'")) as unknown[];
    if (!tables.length) return;
    const columns = (await manager.query('PRAGMA table_info(change_scope_entity)')) as Array<{ name: string }>;
    for (const name of ['tigRootId', 'tigSessionId', 'rootCheckpointId', 'currentCheckpointId', 'gitHeadSha']) {
      if (!columns.some((column) => column.name === name)) await manager.query(`ALTER TABLE change_scope_entity ADD COLUMN ${name} text`);
    }
  }

  private async backfill(manager: EntityManager): Promise<void> {
    const projects = (await manager.query("SELECT name FROM sqlite_master WHERE type='table' AND name='project_entity'")) as unknown[];
    if (!projects.length) return;
    await manager.query(`INSERT OR IGNORE INTO tig_root_entity(id, projectId, name, status)
      SELECT lower(hex(randomblob(16))), id, 'Principal', 'active' FROM project_entity`);
  }
}
