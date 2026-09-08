import { expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { forgetOperationalHistoricalVersion } from '@/server/lilka/memories/domain/services/operational-version-forgetting';

for (const scenario of ['commit', 'rollback', 'foreign-keys-off'] as const)
  it(`selective version cleanup uses real SQLite transaction: ${scenario}`, async () => {
    const db = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
    const runner = db.createQueryRunner();
    const target = { pageId: 'a'.repeat(32), workspaceId: 'b'.repeat(32), projectId: 'c'.repeat(32), path: 'fact.md', expectedBody: 'old synthetic fact' };
    const page = Buffer.from(target.pageId, 'hex'),
      workspace = Buffer.from(target.workspaceId, 'hex'),
      project = Buffer.from(target.projectId, 'hex');
    try {
      await runner.query('CREATE TABLE pages(id BLOB PRIMARY KEY,workspace_id BLOB,project_id BLOB,path TEXT,body TEXT,is_latest INTEGER)');
      await runner.query('CREATE TABLE audit_log(id INTEGER PRIMARY KEY,page_id BLOB,workspace_id BLOB,project_id BLOB)');
      await runner.query('CREATE TABLE auto_improve_proposals(id BLOB,applied_page_id BLOB,target_latest_page_id_at_stage BLOB)');
      await runner.query('CREATE TABLE page_embeddings(page_id BLOB REFERENCES pages(id) ON DELETE CASCADE,vector BLOB)');
      if (scenario !== 'rollback') await runner.query('CREATE VIRTUAL TABLE pages_fts USING fts5(body)');
      await runner.query('INSERT INTO pages VALUES(?,?,?,?,?,0)', [page, workspace, project, target.path, target.expectedBody]);
      await runner.query('INSERT INTO pages VALUES(?,?,?,?,?,1)', [
        Buffer.from('d'.repeat(32), 'hex'),
        workspace,
        project,
        target.path,
        'current independent fact',
      ]);
      await runner.query('INSERT INTO audit_log VALUES(1,?,?,?)', [page, workspace, project]);
      await runner.query('INSERT INTO page_embeddings VALUES(?,?)', [page, Buffer.from([1, 2, 3])]);
      if (scenario === 'foreign-keys-off') await runner.query('PRAGMA foreign_keys=OFF');
      await runner.startTransaction();
      if (scenario === 'commit') {
        await forgetOperationalHistoricalVersion(runner, target);
        await runner.commitTransaction();
        expect(await runner.query('SELECT body FROM pages')).toEqual([{ body: 'current independent fact' }]);
        expect(await runner.query('SELECT * FROM page_embeddings')).toHaveLength(0);
        expect(await runner.query('SELECT * FROM audit_log')).toHaveLength(0);
      } else {
        await expect(forgetOperationalHistoricalVersion(runner, target)).rejects.toThrow(scenario === 'rollback' ? 'pages_fts' : 'foreign key');
        // Internal savepoint restores changes before the caller rolls back.
        expect(await runner.query('SELECT * FROM pages')).toHaveLength(2);
        expect(await runner.query('SELECT * FROM audit_log')).toHaveLength(1);
        expect(await runner.query('SELECT * FROM page_embeddings')).toHaveLength(1);
        await runner.rollbackTransaction();
        expect(await runner.query('SELECT * FROM pages')).toHaveLength(2);
        expect(await runner.query('SELECT * FROM page_embeddings')).toHaveLength(1);
        expect(await runner.query('SELECT * FROM audit_log')).toHaveLength(1);
      }
      expect(await runner.query('PRAGMA foreign_key_check')).toHaveLength(0);
    } finally {
      if (runner.isTransactionActive) await runner.rollbackTransaction();
      await runner.release();
      await db.destroy();
    }
  });
