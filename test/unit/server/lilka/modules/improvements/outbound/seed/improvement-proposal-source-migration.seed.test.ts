import { describe, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import {
  IMPROVEMENT_PROPOSAL_SOURCE_MIGRATION_ID,
  ImprovementProposalSourceMigrationSeed,
} from '@/server/lilka/improvements/outbound/seed/improvement-proposal-source-migration.seed';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('ImprovementProposalSourceMigrationSeed', () => {
  it('adds the source column to an existing database and is idempotent', async () => {
    const dataSource = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
    try {
      await dataSource.query('CREATE TABLE improvement_proposal_entity (id varchar PRIMARY KEY NOT NULL, title varchar NOT NULL)');
      const seed = new ImprovementProposalSourceMigrationSeed(dataSource, createPinoLoggerMock() as never);

      await seed.onApplicationBootstrap();
      await seed.onApplicationBootstrap();

      const columns = (await dataSource.query('PRAGMA table_info("improvement_proposal_entity")')) as Array<{ name: string }>;
      const markers = (await dataSource.query('SELECT id FROM lilka_schema_migration')) as Array<{ id: string }>;
      expect(columns.map(({ name }) => name)).toContain('source');
      expect(markers).toEqual([{ id: IMPROVEMENT_PROPOSAL_SOURCE_MIGRATION_ID }]);
    } finally {
      await dataSource.destroy();
    }
  });
});
