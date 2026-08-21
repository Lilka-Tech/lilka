import { describe, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import {
  WORKSPACE_SESSION_MIGRATION_ID,
  WorkspaceSessionMigrationSeed,
} from '@/server/lilka/workspace-lineages/outbound/seed/workspace-session-migration.seed';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('WorkspaceSessionMigrationSeed', () => {
  it('creates immutable sessions, links legacy revisions, and remains idempotent', async () => {
    const dataSource = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
    try {
      await dataSource.query(`CREATE TABLE workspace_lineage_entity (
        id varchar PRIMARY KEY NOT NULL, baseSha text NOT NULL, continuationHeadSha text NOT NULL,
        activeWorktreePath text, activeBranch text, destinationBranch text NOT NULL, status text NOT NULL,
        promotedAt datetime, createdAt datetime NOT NULL, updatedAt datetime NOT NULL
      )`);
      await dataSource.query(
        'CREATE TABLE task_revision_entity (id varchar PRIMARY KEY NOT NULL, lineageId text NOT NULL, baseSha text NOT NULL, createdAt datetime NOT NULL DEFAULT CURRENT_TIMESTAMP)',
      );
      await dataSource.query(
        `INSERT INTO workspace_lineage_entity VALUES ('lineage-1', 'initial', 'final', '/workspace', 'lilka/session', 'main', 'active', NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
      );
      await dataSource.query(`INSERT INTO task_revision_entity(id, lineageId, baseSha) VALUES ('revision-1', 'lineage-1', 'initial')`);
      const seed = new WorkspaceSessionMigrationSeed(dataSource, createPinoLoggerMock() as never);

      await seed.onApplicationBootstrap();
      await seed.onApplicationBootstrap();

      const sessions = (await dataSource.query('SELECT lineageId, ordinal, initialSha, finalSha, worktreePath, status FROM workspace_session_entity')) as Array<
        Record<string, unknown>
      >;
      const revisions = (await dataSource.query('SELECT workspaceSessionId, observedStartSha FROM task_revision_entity')) as Array<Record<string, unknown>>;
      const lineage = (await dataSource.query('SELECT activeSessionId FROM workspace_lineage_entity')) as Array<Record<string, unknown>>;
      const markers = (await dataSource.query('SELECT id FROM lilka_schema_migration')) as Array<{ id: string }>;
      expect(sessions).toEqual([{ lineageId: 'lineage-1', ordinal: 1, initialSha: 'initial', finalSha: null, worktreePath: '/workspace', status: 'active' }]);
      expect(revisions[0]?.observedStartSha).toBe('initial');
      expect(revisions[0]?.workspaceSessionId).toBe(lineage[0]?.activeSessionId);
      expect(markers).toEqual([{ id: WORKSPACE_SESSION_MIGRATION_ID }]);
    } finally {
      await dataSource.destroy();
    }
  });
});
