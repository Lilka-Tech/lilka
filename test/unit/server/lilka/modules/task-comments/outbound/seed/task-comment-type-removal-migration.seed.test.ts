import { describe, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import {
  TASK_COMMENT_TYPE_REMOVAL_MIGRATION_ID,
  TaskCommentTypeRemovalMigrationSeed,
} from '@/server/lilka/task-comments/outbound/seed/task-comment-type-removal-migration.seed';

describe('TaskCommentTypeRemovalMigrationSeed', () => {
  it('drops the legacy type column transactionally and remains idempotent', async () => {
    const dataSource = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
    try {
      await dataSource.query('CREATE TABLE task_comment_entity (id varchar PRIMARY KEY NOT NULL, type text NOT NULL, body text NOT NULL)');
      await dataSource.query('CREATE INDEX "IDX_task_comment_type" ON task_comment_entity ("type")');
      const seed = new TaskCommentTypeRemovalMigrationSeed(dataSource);

      await seed.runPostListenBootstrap();
      await seed.runPostListenBootstrap();

      const columns = (await dataSource.query('PRAGMA table_info("task_comment_entity")')) as Array<{ name: string }>;
      const markers = (await dataSource.query('SELECT id FROM lilka_schema_migration')) as Array<{ id: string }>;
      expect(columns.map(({ name }) => name)).not.toContain('type');
      expect(markers).toEqual([{ id: TASK_COMMENT_TYPE_REMOVAL_MIGRATION_ID }]);
    } finally {
      await dataSource.destroy();
    }
  });
});
