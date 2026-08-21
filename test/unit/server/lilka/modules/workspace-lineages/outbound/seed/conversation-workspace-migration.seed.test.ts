import { describe, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import {
  CONVERSATION_WORKSPACE_MIGRATION_ID,
  ConversationWorkspaceMigrationSeed,
} from '@/server/lilka/workspace-lineages/outbound/seed/conversation-workspace-migration.seed';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('ConversationWorkspaceMigrationSeed', () => {
  it('adds expand-only columns and records an idempotent migration', async () => {
    const dataSource = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
    try {
      await dataSource.query('CREATE TABLE conversation_entity (id varchar PRIMARY KEY NOT NULL)');
      await dataSource.query('CREATE TABLE workspace_lineage_entity (id varchar PRIMARY KEY NOT NULL, rootTaskId text NOT NULL)');
      const seed = new ConversationWorkspaceMigrationSeed(dataSource, createPinoLoggerMock() as any);
      await seed.onApplicationBootstrap();
      await seed.onApplicationBootstrap();
      const conversationColumns = (await dataSource.query('PRAGMA table_info(conversation_entity)')) as Array<{ name: string }>;
      const lineageColumns = (await dataSource.query('PRAGMA table_info(workspace_lineage_entity)')) as Array<{ name: string }>;
      const markers = (await dataSource.query('SELECT id FROM lilka_schema_migration')) as Array<{ id: string }>;
      expect(conversationColumns.map(({ name }) => name)).toContain('workspaceLineageId');
      expect(lineageColumns.map(({ name }) => name)).toContain('rootConversationId');
      expect(markers).toEqual([{ id: CONVERSATION_WORKSPACE_MIGRATION_ID }]);
    } finally {
      await dataSource.destroy();
    }
  });
});
