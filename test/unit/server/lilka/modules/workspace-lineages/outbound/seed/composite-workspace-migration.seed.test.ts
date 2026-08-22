import { describe, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import {
  COMPOSITE_WORKSPACE_LEGACY_MODE_MIGRATION_ID,
  COMPOSITE_WORKSPACE_MEMBERSHIP_BACKOFF_MIGRATION_ID,
  COMPOSITE_WORKSPACE_MIGRATION_ID,
  CompositeWorkspaceMigrationSeed,
} from '@/server/lilka/workspace-lineages/outbound/seed/composite-workspace-migration.seed';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('CompositeWorkspaceMigrationSeed', () => {
  it('backfills one-member bundles, revision sets, references, and repo-qualified revision uniqueness', async () => {
    const dataSource = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
    try {
      await dataSource.query(`CREATE TABLE workspace_lineage_entity (
        id varchar PRIMARY KEY NOT NULL, projectId varchar, repositoryPath text NOT NULL, rootTaskId text,
        rootConversationId text, destinationBranch text NOT NULL, baseSha text NOT NULL, continuationHeadSha text NOT NULL,
        activeWorktreePath text, status text NOT NULL, retentionUntil datetime, lastMeaningfulActivityAt datetime,
        createdAt datetime NOT NULL, updatedAt datetime NOT NULL
      )`);
      await dataSource.query(
        'CREATE UNIQUE INDEX legacy_lineage_conversation ON workspace_lineage_entity(rootConversationId) WHERE rootConversationId IS NOT NULL',
      );
      await dataSource.query('CREATE TABLE conversation_entity (id varchar PRIMARY KEY NOT NULL, workspaceLineageId varchar)');
      await dataSource.query('CREATE TABLE task_entity (id varchar PRIMARY KEY NOT NULL, workspaceLineageId text)');
      await dataSource.query('CREATE TABLE execution_trace_entity (id varchar PRIMARY KEY NOT NULL, workspaceLineageId varchar)');
      await dataSource.query(`CREATE TABLE task_revision_entity (
        id varchar PRIMARY KEY NOT NULL, taskId text NOT NULL, attempt integer NOT NULL, executionAttemptId text,
        lineageId text NOT NULL, executionStatus text NOT NULL, createdAt datetime NOT NULL
      )`);
      await dataSource.query('CREATE UNIQUE INDEX legacy_revision_attempt ON task_revision_entity(taskId, attempt)');
      await dataSource.query('CREATE UNIQUE INDEX legacy_revision_execution ON task_revision_entity(taskId, executionAttemptId)');
      await dataSource.query(`INSERT INTO workspace_lineage_entity VALUES (
        'lineage-1', 'project-1', '/project/repo', 'task-1', 'conversation-1', 'main', 'base', 'head', '/worktree',
        'active', NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
      )`);
      await dataSource.query("INSERT INTO conversation_entity VALUES ('conversation-1', 'lineage-1')");
      await dataSource.query("INSERT INTO task_entity VALUES ('task-1', 'lineage-1')");
      await dataSource.query("INSERT INTO execution_trace_entity VALUES ('trace-1', 'lineage-1')");
      await dataSource.query("INSERT INTO task_revision_entity VALUES ('revision-1', 'task-1', 1, 'execution-1', 'lineage-1', 'completed', CURRENT_TIMESTAMP)");

      const seed = new CompositeWorkspaceMigrationSeed(dataSource, createPinoLoggerMock() as never);
      await seed.onApplicationBootstrap();
      await seed.onApplicationBootstrap();

      const bundles = (await dataSource.query(
        `SELECT id, rootConversationId, sourceRootPath, status, schemaVersion,
          membershipReconciliationFailureCount, membershipReconciliationBackoffUntil
        FROM workspace_bundle_entity`,
      )) as Array<Record<string, unknown>>;
      const lineage = (await dataSource.query('SELECT workspaceBundleId, repositoryRelativePath, repositoryId FROM workspace_lineage_entity WHERE id = ?', [
        'lineage-1',
      ])) as Array<Record<string, unknown>>;
      const references = (await Promise.all([
        dataSource.query("SELECT workspaceBundleId FROM conversation_entity WHERE id = 'conversation-1'"),
        dataSource.query("SELECT workspaceBundleId FROM task_entity WHERE id = 'task-1'"),
        dataSource.query("SELECT workspaceBundleId FROM execution_trace_entity WHERE id = 'trace-1'"),
      ])) as Array<Array<{ workspaceBundleId: string }>>;
      const revisionSets = (await dataSource.query(
        'SELECT taskId, attempt, executionAttemptId, workspaceBundleId, status, expectedMemberCount, capturedMemberCount FROM task_revision_set_entity',
      )) as Array<Record<string, unknown>>;
      const revision = (await dataSource.query('SELECT revisionSetId FROM task_revision_entity WHERE id = ?', ['revision-1'])) as Array<{
        revisionSetId: string;
      }>;

      expect(bundles).toEqual([
        {
          id: 'lineage-1',
          rootConversationId: 'conversation-1',
          sourceRootPath: '/project/repo',
          status: 'active',
          schemaVersion: 0,
          membershipReconciliationFailureCount: 0,
          membershipReconciliationBackoffUntil: null,
        },
      ]);
      expect(lineage).toEqual([{ workspaceBundleId: 'lineage-1', repositoryRelativePath: '.', repositoryId: 'lineage-1' }]);
      expect(references.flatMap((rows) => rows.map((row) => row.workspaceBundleId))).toEqual(['lineage-1', 'lineage-1', 'lineage-1']);
      expect(revisionSets).toEqual([
        {
          taskId: 'task-1',
          attempt: 1,
          executionAttemptId: 'execution-1',
          workspaceBundleId: 'lineage-1',
          status: 'complete',
          expectedMemberCount: 1,
          capturedMemberCount: 1,
        },
      ]);
      expect(revision[0]?.revisionSetId).toBeTruthy();

      await dataSource.query(`INSERT INTO task_revision_entity (
        id, taskId, attempt, executionAttemptId, lineageId, executionStatus, createdAt
      ) VALUES ('revision-2', 'task-1', 1, 'execution-1', 'lineage-2', 'completed', CURRENT_TIMESTAMP)`);
      const markers = (await dataSource.query('SELECT id FROM lilka_schema_migration')) as Array<{ id: string }>;
      expect(markers).toEqual([
        { id: COMPOSITE_WORKSPACE_MIGRATION_ID },
        { id: COMPOSITE_WORKSPACE_LEGACY_MODE_MIGRATION_ID },
        { id: COMPOSITE_WORKSPACE_MEMBERSHIP_BACKOFF_MIGRATION_ID },
      ]);
    } finally {
      await dataSource.destroy();
    }
  });
});
