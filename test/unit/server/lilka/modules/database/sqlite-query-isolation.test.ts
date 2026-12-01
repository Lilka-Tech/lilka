import { afterEach, expect, it } from 'bun:test';
import type { MiddlewareOptions } from 'nestjs-trpc';
import { DataSource } from 'typeorm';
import { SqliteQueryIsolationMiddleware } from '@/server/lilka/bootstrap/middlewares/sqlite-query-isolation.middleware';
import { CreateStepUseCase } from '@/server/lilka/steps/domain/use-cases/create-step.use-case';
import { runSerializedTransaction, serializeDataSourceWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

const databases: DataSource[] = [];
afterEach(async () => {
  for (const db of databases.splice(0)) await db.destroy();
});

function barrier() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

it('a public query cannot observe a partially imported agency graph on the shared SQLite connection', async () => {
  const db = await new DataSource({
    type: 'sqlite',
    database: ':memory:',
  }).initialize();
  databases.push(db);
  await db.query('CREATE TABLE steps(id text PRIMARY KEY, parentId text)');
  const importedRow = barrier();
  const finishGraph = barrier();
  const writing = runSerializedTransaction(db, async (manager) => {
    await manager.query("INSERT INTO steps VALUES('review', NULL), ('publish', NULL)");
    importedRow.release();
    await finishGraph.promise;
    await manager.query("UPDATE steps SET parentId='review' WHERE id='publish'");
  });
  await importedRow.promise;
  // Reproduces the old path: TypeORM's default reader uses the active connection and sees the incomplete row.
  expect(await db.query("SELECT parentId FROM steps WHERE id='publish'")).toEqual([{ parentId: null }]);
  let observed = false;
  const reading = new SqliteQueryIsolationMiddleware(db).use({
    type: 'query',
    path: 'stepRouter.queryStepsByAgency',
    next: async () => {
      observed = true;
      return {
        ok: true,
        data: await db.query("SELECT parentId FROM steps WHERE id='publish'"),
      };
    },
  } as MiddlewareOptions);
  await Promise.resolve();
  expect(observed).toBe(false);
  finishGraph.release();
  await writing;
  expect(await reading).toEqual({ ok: true, data: [{ parentId: 'review' }] });
});

it('does not serialize long-running mutations and subscriptions behind a database write', async () => {
  const db = await new DataSource({
    type: 'sqlite',
    database: ':memory:',
  }).initialize();
  databases.push(db);
  const middleware = new SqliteQueryIsolationMiddleware(db);
  const started = barrier();
  const finish = barrier();
  const writing = runSerializedTransaction(db, async () => {
    started.release();
    await finish.promise;
  });
  await started.promise;
  try {
    for (const type of ['mutation', 'subscription', 'query'] as const) {
      expect(
        await middleware.use({
          type,
          path: 'modelRouter.queryModels',
          next: async () => ({ ok: true, data: type }),
        } as MiddlewareOptions),
      ).toEqual({ ok: true, data: type });
    }
  } finally {
    finish.release();
    await writing;
  }
});

it('query work reuses its slot for nested writes and releases it after rollback', async () => {
  const db = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
  databases.push(db);
  await db.query('CREATE TABLE state(value integer)');
  await db.query('INSERT INTO state VALUES(1)');
  const middleware = new SqliteQueryIsolationMiddleware(db);
  await expect(
    middleware.use({
      type: 'query',
      path: 'projectRouter.buildProjectSnapshot',
      next: async () => {
        await serializeDataSourceWrite(db, () =>
          runSerializedTransaction(db, async (manager) => {
            await manager.query('UPDATE state SET value=2');
            throw new Error('rollback query-side write');
          }),
        );
        return { ok: true, data: null };
      },
    } as MiddlewareOptions),
  ).rejects.toThrow('rollback query-side write');
  expect(
    await middleware.use({
      type: 'query',
      path: 'knowledgeLabsRouter.searchKnowledge',
      next: async () => ({ ok: true, data: await db.query('SELECT value FROM state') }),
    } as MiddlewareOptions),
  ).toEqual({ ok: true, data: [{ value: 1 }] });
});

it('a step creation publishes its row and agency entry together to other operations', async () => {
  const db = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
  databases.push(db);
  await db.query('CREATE TABLE agency(id text, entryStepId text)');
  await db.query("INSERT INTO agency VALUES('agency', NULL)");
  await db.query('CREATE TABLE step(id text, agencyId text)');
  const rowCreated = barrier();
  const completeCreation = barrier();
  const service = new CreateStepUseCase(
    { debug() {}, error() {} } as never,
    {
      create: async () => {
        await db.query("INSERT INTO step VALUES('step', 'agency')");
        rowCreated.release();
        await completeCreation.promise;
        return { id: 'step', agencyId: 'agency', parentId: null, stepKind: 'normal' };
      },
    } as never,
    { validateCreate: async (value: unknown) => value } as never,
    {
      findById: async () => (await db.query('SELECT * FROM agency'))[0],
      update: async (_id: string, value: { entryStepId: string }) => {
        await db.query('UPDATE agency SET entryStepId=?', [value.entryStepId]);
      },
    } as never,
    db,
  );
  const writing = service.execute({ agencyId: 'agency', name: 'Review' } as never);
  await rowCreated.promise;
  let observed = false;
  const reading = new SqliteQueryIsolationMiddleware(db).use({
    type: 'query',
    path: 'agencyRouter.queryAgencyById',
    next: async () => {
      observed = true;
      return { ok: true, data: await db.query('SELECT * FROM agency') };
    },
  } as MiddlewareOptions);
  await Promise.resolve();
  expect(observed).toBe(false);
  completeCreation.release();
  await writing;
  expect(await reading).toEqual({ ok: true, data: [{ id: 'agency', entryStepId: 'step' }] });
});
