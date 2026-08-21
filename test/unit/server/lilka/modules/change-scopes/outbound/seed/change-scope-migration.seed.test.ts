import { describe, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { ChangeScopeMigrationSeed } from '@/server/lilka/change-scopes/outbound/seed/change-scope-migration.seed';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('ChangeScopeMigrationSeed', () => {
  it('creates the scope schema and backfills one collective scope per agency task', async () => {
    const dataSource = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
    try {
      await dataSource.query(`CREATE TABLE task_entity (
        id varchar PRIMARY KEY, agencyId varchar, projectId varchar, workspaceLineageId varchar,
        createdAt datetime, updatedAt datetime
      )`);
      await dataSource.query(`CREATE TABLE workspace_lineage_entity (
        id varchar PRIMARY KEY, repositoryPath text, destinationBranch text, baseSha text,
        continuationHeadSha text, activeWorktreePath text, status text, lastMeaningfulActivityAt datetime
      )`);
      await dataSource.query("INSERT INTO task_entity VALUES ('task-1','agency-1','project-1','lineage-1',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)");
      await dataSource.query("INSERT INTO workspace_lineage_entity VALUES ('lineage-1','/repo','main','base','head','/workspace','active',CURRENT_TIMESTAMP)");
      const migration = new ChangeScopeMigrationSeed(dataSource, createPinoLoggerMock() as never);

      await migration.onApplicationBootstrap();
      await migration.onApplicationBootstrap();

      const scopes = (await dataSource.query('SELECT * FROM change_scope_entity')) as Array<Record<string, unknown>>;
      expect(scopes).toHaveLength(1);
      expect(scopes[0]).toMatchObject({
        ownerKind: 'agency_task',
        taskId: 'task-1',
        projectId: 'project-1',
        workspacePath: '/workspace',
        legacyLineageId: 'lineage-1',
      });
      expect(await dataSource.query("SELECT id FROM lilka_schema_migration WHERE id='202608210001-change-scopes-v1'")).toHaveLength(1);
      expect(await dataSource.query("SELECT id FROM lilka_schema_migration WHERE id='202608210002-change-scopes-review-v1'")).toHaveLength(1);
      expect(await dataSource.query("SELECT id FROM lilka_schema_migration WHERE id='202608210003-change-scopes-multi-repository-v1'")).toHaveLength(1);
      expect(
        await dataSource.query("SELECT id FROM lilka_schema_migration WHERE id='202608210004-change-scopes-multi-repository-snapshot-index-v1'"),
      ).toHaveLength(1);
      expect((await dataSource.query('PRAGMA table_info(change_scope_repository_entity)')) as Array<{ name: string }>).toContainEqual(
        expect.objectContaining({ name: 'repositoryId' }),
      );
      expect((await dataSource.query('PRAGMA table_info(change_snapshot_entity)')) as Array<{ name: string }>).toContainEqual(
        expect.objectContaining({ name: 'repositoryScopeId' }),
      );
      expect((await dataSource.query('PRAGMA table_info(change_scope_entity)')) as Array<{ name: string }>).toContainEqual(
        expect.objectContaining({ name: 'pendingFeedback' }),
      );
      const snapshot = (id: string, repositoryScopeId: string | null) =>
        dataSource.query('INSERT INTO change_snapshot_entity(id, scopeId, repositoryScopeId, version, baseSha, diffHash) VALUES (?, ?, ?, ?, ?, ?)', [
          id,
          'scope-1',
          repositoryScopeId,
          1,
          'base',
          id,
        ]);
      await snapshot('aggregate-1', null);
      await expect(snapshot('aggregate-duplicate', null)).rejects.toThrow();
      await snapshot('repo-a-1', 'repo-a');
      await expect(snapshot('repo-a-duplicate', 'repo-a')).rejects.toThrow();
      await snapshot('repo-b-1', 'repo-b');
    } finally {
      await dataSource.destroy();
    }
  });
});
