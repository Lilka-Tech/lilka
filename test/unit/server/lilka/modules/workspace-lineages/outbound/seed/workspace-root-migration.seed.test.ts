import { describe, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { WORKSPACE_ROOT_MIGRATION_ID, WorkspaceRootMigrationSeed } from '@/server/lilka/workspace-lineages/outbound/seed/workspace-root-migration.seed';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('WorkspaceRootMigrationSeed', () => {
  it('creates roots, backfills ownership and enables the single automatic policy idempotently', async () => {
    const dataSource = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
    try {
      await dataSource.query(
        'CREATE TABLE project_entity (id varchar PRIMARY KEY, autoIntegrateAgencyTasks boolean NOT NULL DEFAULT 0, autoIntegrateConversations boolean NOT NULL DEFAULT 0)',
      );
      await dataSource.query(
        'CREATE TABLE workspace_lineage_entity (id varchar PRIMARY KEY, projectId varchar, repositoryId text, repositoryPath text, destinationBranch text)',
      );
      await dataSource.query('CREATE TABLE workspace_session_entity (id varchar PRIMARY KEY, lineageId text)');
      await dataSource.query('CREATE TABLE task_revision_entity (id varchar PRIMARY KEY, lineageId text)');
      await dataSource.query("INSERT INTO project_entity VALUES ('project-1', 0, 0)");
      await dataSource.query("INSERT INTO workspace_lineage_entity VALUES ('lineage-1', 'project-1', 'repo', '/repo', 'main')");
      await dataSource.query("INSERT INTO workspace_session_entity VALUES ('session-1', 'lineage-1')");
      await dataSource.query("INSERT INTO task_revision_entity VALUES ('revision-1', 'lineage-1')");
      const roots = { ensurePhysicalRoot: async () => ({ id: 'root-1', headSha: 'head-1' }) };
      const seed = new WorkspaceRootMigrationSeed(dataSource, createPinoLoggerMock() as never, roots as never);

      await seed.onApplicationBootstrap();
      await seed.onApplicationBootstrap();

      expect(await dataSource.query('SELECT workspaceRootId FROM workspace_lineage_entity')).toEqual([{ workspaceRootId: 'root-1' }]);
      expect(await dataSource.query('SELECT workspaceRootId, syncedRootSha, syncStatus FROM workspace_session_entity')).toEqual([
        { workspaceRootId: 'root-1', syncedRootSha: 'head-1', syncStatus: 'synced' },
      ]);
      expect(await dataSource.query('SELECT workspaceRootId, kind FROM task_revision_entity')).toEqual([{ workspaceRootId: 'root-1', kind: 'agent_change' }]);
      expect(await dataSource.query('SELECT autoIntegrateAgencyTasks, autoIntegrateConversations FROM project_entity')).toEqual([
        { autoIntegrateAgencyTasks: 1, autoIntegrateConversations: 1 },
      ]);
      expect(await dataSource.query('SELECT id FROM lilka_schema_migration')).toEqual([{ id: WORKSPACE_ROOT_MIGRATION_ID }]);
      expect((await dataSource.query("SELECT name FROM sqlite_master WHERE type='table' AND name='workspace_root_promotion_entity'")).length).toBe(1);
      const rootColumns = (await dataSource.query('PRAGMA table_info("workspace_root_entity")')) as Array<{ name: string }>;
      expect(rootColumns.map((column) => column.name)).toContain('sourceBaseSha');
      expect(rootColumns.map((column) => column.name)).toContain('lastPromotedHeadSha');
    } finally {
      await dataSource.destroy();
    }
  });
});
