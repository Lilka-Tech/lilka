import { Database } from 'bun:sqlite';
import { describe, expect, it } from 'bun:test';
import { HookDefinitionDecisionPreludeSeed } from '@/server/lilka/hooks/outbound/migration/hook-definition-decision-prelude.seed';
import { ProjectSystemOneSettingsSeed } from '@/server/lilka/projects/outbound/seed/project-system-one-settings.seed';

describe('ProjectSystemOneSettingsSeed', () => {
  it('upgrades an existing project table without losing data and can run twice', async () => {
    const db = new Database(':memory:');
    try {
      db.run('CREATE TABLE project_entity (id text PRIMARY KEY, name text)');
      db.run("INSERT INTO project_entity VALUES ('project-1', 'Existing project')");
      const seed = new ProjectSystemOneSettingsSeed(
        {
          query: async (sql: string, params: never[] = []) => db.query(sql).all(...params),
        } as never,
        { info: () => undefined } as never,
      );
      await seed.runBootstrap();
      await seed.runBootstrap();
      db.run('CREATE TABLE hook_definition_entity (id text PRIMARY KEY)');
      const hookSeed = new HookDefinitionDecisionPreludeSeed(
        { query: async (sql: string, params: never[] = []) => db.query(sql).all(...params) } as never,
        { info: () => undefined } as never,
      );
      await hookSeed.runBootstrap();
      await hookSeed.runBootstrap();
      expect(db.query('SELECT decisionPrelude FROM hook_definition_entity').all()).toEqual([]);
      expect(db.query('SELECT * FROM project_entity').all()).toEqual([{ id: 'project-1', name: 'Existing project', systemOneSettings: null }]);
      expect(db.query('SELECT count(*) AS total FROM lilka_schema_migration').get()).toEqual({ total: 2 });
    } finally {
      db.close();
    }
  });
});
