import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { AcpDelegationSchemaMigrationSeed } from '@/server/lilka/acps/outbound/seed/acp-delegation-schema-migration.seed';
import { DeterministicHooksMigrationSeed } from '@/server/lilka/hooks/outbound/migration/deterministic-hooks-migration.seed';
import { KnowledgeLabProjectOwnershipMigrationSeed } from '@/server/lilka/knowledge-labs/outbound/seed/knowledge-lab-project-ownership-migration.seed';
import { PluginSchemaMigrationSeed } from '@/server/lilka/plugins/outbound/plugin-schema-migration.seed';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { AssignOrphansToDefaultProjectSeed } from '@/server/lilka/projects/outbound/seed/assign-orphans-to-default-project.seed';
import { LILKA_SQLITE_ENTITIES } from '../../../../shared/lilka-sqlite-test-db';

it('serializes fresh bootstrap migrations sharing SQLite without rolling back another seed transaction', async () => {
  for (let attempt = 0; attempt < 5; attempt++) {
    const errors: unknown[] = [];
    const db = await new DataSource({
      type: 'sqlite',
      database: ':memory:',
      entities: [LILKA_SQLITE_ENTITIES],
      synchronize: true,
      logging: ['error'],
      logger: {
        logQuery() {},
        logQueryError(error) {
          errors.push(error);
        },
        logQuerySlow() {},
        logSchemaBuild() {},
        logMigration() {},
        log() {},
      },
    }).initialize();
    try {
      const project = await db.getRepository(ProjectEntity).save({ name: 'Bootstrap fixture', ownerId: randomUUID() });
      const acp = new AcpDelegationSchemaMigrationSeed(db);
      const plugin = new PluginSchemaMigrationSeed(db);
      const orphans = new AssignOrphansToDefaultProjectSeed({ info() {}, warn() {}, debug() {} } as never, { execute: async () => project } as never, db);
      const hooks = new DeterministicHooksMigrationSeed(db);
      const knowledge = new KnowledgeLabProjectOwnershipMigrationSeed(db);
      await Promise.all([acp.run(), plugin.onModuleInit(), orphans.runBootstrap(), hooks.runBootstrap(), knowledge.onModuleInit()]);
      expect(errors).toEqual([]);
      expect(db.createQueryRunner().isTransactionActive).toBe(false);
      const tables = await db.query("SELECT name FROM sqlite_master WHERE type='table'");
      expect(tables.map((table: { name: string }) => table.name)).toEqual(
        expect.arrayContaining(['native_plugin', 'native_plugin_component', 'acp_delegation_invocation', 'subagent_delivery_operation']),
      );
      const columns = await db.query('PRAGMA table_info(native_plugin)');
      expect(columns.some((column: { name: string }) => column.name === 'pendingVersionId')).toBe(true);
      await Promise.all([acp.run(), plugin.onModuleInit(), orphans.runBootstrap(), knowledge.onModuleInit()]);
      expect(errors).toEqual([]);
    } finally {
      await db.destroy();
    }
  }
});
