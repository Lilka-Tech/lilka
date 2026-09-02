import { describe, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import {
  TASK_COMMENT_EXECUTION_SCOPE_MIGRATION_ID,
  TaskCommentExecutionScopeMigrationSeed,
} from '@/server/lilka/task-comments/outbound/seed/task-comment-execution-scope-migration.seed';

describe('TaskCommentExecutionScopeMigrationSeed', () => {
  it('upgrades an existing database transactionally and remains idempotent', async () => {
    const dataSource = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
    try {
      await dataSource.query('CREATE TABLE task_comment_entity (id varchar PRIMARY KEY NOT NULL, body text NOT NULL)');
      const seed = new TaskCommentExecutionScopeMigrationSeed(dataSource);

      await seed.onApplicationBootstrap();
      await seed.onApplicationBootstrap();

      const columns = (await dataSource.query('PRAGMA table_info("task_comment_entity")')) as Array<{ name: string }>;
      const markers = (await dataSource.query('SELECT id FROM lilka_schema_migration')) as Array<{ id: string }>;
      expect(columns.map(({ name }) => name)).toContain('executionScope');
      expect(markers).toEqual([{ id: TASK_COMMENT_EXECUTION_SCOPE_MIGRATION_ID }]);
    } finally {
      await dataSource.destroy();
    }
  });
});
