import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { Test, type TestingModule } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { AppModule } from '@/server/lilka/app.module';
import { HookReactionDispatcher, ReactionActionHandlerRegistry } from '@/server/lilka/hooks/application/reactions';
import { HookActionEntity, HookDefinitionEntity, HookReactionDispatchEntity } from '@/server/lilka/hooks/domain';
import { HooksModule } from '@/server/lilka/hooks/hooks.module';
import { TypeOrmReactionRepository } from '@/server/lilka/hooks/outbound/repositories/typeorm-reaction.repository';
import { GlobalModule } from '@/server/shared/modules/global.module';
import { createLilkaDbHarness, type LilkaDbHarness } from '../../../../harnesses/lilka-server.harness';
import { createTempWorkspace } from '../../../../harnesses/temp-workspace';
import { lilkaSqliteTypeOrmRoot } from '../../../../shared/lilka-sqlite-test-db';

describe('persisted Hook reaction worker', () => {
  it('recovers a claimed dispatch after restart and permits one side effect across competing workers', async () => {
    const workspace = createTempWorkspace('hook-reaction-restart-');
    const database = workspace.path('lilka.sqlite');
    const connect = () => new DataSource({ type: 'sqlite', database, synchronize: true, entities: [HookReactionDispatchEntity] }).initialize();
    let db: DataSource | undefined;
    try {
      db = await connect();
      const id = randomUUID();
      const repository = new TypeOrmReactionRepository(db.getRepository(HookReactionDispatchEntity));
      const dispatch = await repository.createUnique({ id, hookExecutionId: randomUUID(), actionId: randomUUID() });
      const pendingId = randomUUID();
      await repository.createUnique({ id: pendingId, hookExecutionId: randomUUID(), actionId: randomUUID() });
      expect(dispatch.status).toBe('pending');
      expect((await repository.claim(id))?.status).toBe('running');
      await repository.retry(id, 'LATE_PUBLISH_FAILURE');
      expect((await db.getRepository(HookReactionDispatchEntity).findOneByOrFail({ id })).status).toBe('running');
      expect(await repository.ready(1)).toEqual([pendingId]);
      await db.destroy();

      db = await connect();
      const resumedRepository = new TypeOrmReactionRepository(db.getRepository(HookReactionDispatchEntity));
      const published: string[] = [];
      const effects: string[] = [];
      const publisher = {
        publish: async (dispatchId: string) => {
          published.push(dispatchId);
        },
      };
      const executor = {
        execute: async () => {
          effects.push('reaction');
        },
      };
      const firstWorker = new HookReactionDispatcher(resumedRepository, publisher, executor);
      const secondWorker = new HookReactionDispatcher(resumedRepository, publisher, executor);
      expect(await firstWorker.recover()).toBe(2);
      expect(published.sort()).toEqual([id, pendingId].sort());
      expect(await Promise.all([firstWorker.work(id), secondWorker.work(id)])).toEqual([true, false]);
      expect(await firstWorker.work(pendingId)).toBe(true);
      expect(effects).toEqual(['reaction', 'reaction']);
      expect(await db.getRepository(HookReactionDispatchEntity).findOneByOrFail({ id })).toMatchObject({ status: 'completed', attempt: 2 });
      expect(await db.getRepository(HookReactionDispatchEntity).findOneByOrFail({ id: pendingId })).toMatchObject({ status: 'completed', attempt: 1 });
    } finally {
      if (db?.isInitialized) await db.destroy();
      workspace.cleanup();
    }
  });

  it('bounds startup and later pages to 100 without resetting a live periodic claim', async () => {
    const dbHarness = await createLilkaDbHarness({
      fileBacked: true,
      entities: [HookReactionDispatchEntity],
      prefix: 'hook-reaction-bounded-',
    });
    const db = dbHarness.dataSource;
    try {
      const repository = new TypeOrmReactionRepository(db.getRepository(HookReactionDispatchEntity));
      const ids: string[] = [];
      for (let i = 0; i < 205; i++) {
        const id = randomUUID();
        ids.push(id);
        await repository.createUnique({ id, hookExecutionId: randomUUID(), actionId: randomUUID() });
      }
      const previouslyRunning = ids[0]!;
      await repository.claim(previouslyRunning);
      const published: string[] = [];
      const effects = new Set<string>();
      const dispatcher = new HookReactionDispatcher(
        repository,
        {
          publish: async (id) => {
            published.push(id);
          },
        },
        {
          execute: async (dispatch) => {
            expect(effects.has(dispatch.id)).toBe(false);
            effects.add(dispatch.id);
          },
        },
      );
      expect(await dispatcher.recover()).toBe(100);
      expect(published).toHaveLength(100);
      const live = published[0]!;
      await repository.claim(live);
      const first = published.splice(0);
      for (const id of first.filter((item) => item !== live)) await dispatcher.work(id);
      expect(await dispatcher.maintain()).toBe(100);
      expect(published).not.toContain(live);
      for (const id of published.splice(0)) await dispatcher.work(id);
      expect(await dispatcher.maintain()).toBe(5);
      for (const id of published.splice(0)) await dispatcher.work(id);
      expect(effects.size).toBe(204);
      expect(await repository.ready(100)).toEqual([]);
      expect((await db.getRepository(HookReactionDispatchEntity).findOneByOrFail({ id: live })).status).toBe('running');
      expect((await db.getRepository(HookReactionDispatchEntity).findOneByOrFail({ id: previouslyRunning })).attempt).toBeGreaterThanOrEqual(1);
    } finally {
      await dbHarness.close();
    }
  });
});

describe('TypeORM durable Hook reactions', () => {
  let dbHarness: LilkaDbHarness;
  let db: DataSource;
  let repository: TypeOrmReactionRepository;
  let published: string[];
  let effects: string[];
  const input = () => ({ id: randomUUID(), hookExecutionId: randomUUID(), actionId: randomUUID() });
  const dispatcher = (
    publish = async (id: string) => {
      published.push(id);
    },
  ) =>
    new HookReactionDispatcher(
      repository,
      { publish },
      {
        execute: async (row) => {
          effects.push(row.id);
        },
      },
    );

  beforeEach(async () => {
    dbHarness = await createLilkaDbHarness({ entities: [HookReactionDispatchEntity] });
    db = dbHarness.dataSource;
    repository = new TypeOrmReactionRepository(db.getRepository(HookReactionDispatchEntity));
    published = [];
    effects = [];
  });

  afterEach(async () => {
    await dbHarness?.close();
  });

  it('persists the dispatch before publishing', async () => {
    const value = input();
    const d = dispatcher(async (id) => {
      expect(await db.getRepository(HookReactionDispatchEntity).findOneBy({ id })).not.toBeNull();
      published.push(id);
    });
    await d.enqueue(value);
    expect(published).toEqual([value.id]);
  });

  it('deduplicates one Hook execution and Action identity', async () => {
    const first = input();
    await dispatcher().enqueue(first);
    const duplicate = await dispatcher().enqueue({ ...first, id: randomUUID() });
    expect(duplicate.id).toBe(first.id);
    expect(await db.getRepository(HookReactionDispatchEntity).count()).toBe(1);
  });

  it('allows one of two workers to claim atomically', async () => {
    const value = input();
    await dispatcher().enqueue(value);
    const workerA = new TypeOrmReactionRepository(db.getRepository(HookReactionDispatchEntity));
    const workerB = new TypeOrmReactionRepository(db.getRepository(HookReactionDispatchEntity));
    const claims = await Promise.all([workerA.claim(value.id), workerB.claim(value.id)]);
    expect(claims.filter(Boolean)).toHaveLength(1);
  });

  it('executes one side effect when two workers race', async () => {
    const value = input();
    await dispatcher().enqueue(value);
    const a = dispatcher();
    const b = dispatcher();
    expect((await Promise.all([a.work(value.id), b.work(value.id)])).filter(Boolean)).toHaveLength(1);
    expect(effects).toEqual([value.id]);
  });

  it('records the first publication failure as retry', async () => {
    const value = input();
    await dispatcher(async () => {
      throw new Error('down');
    }).enqueue(value);
    expect(await db.getRepository(HookReactionDispatchEntity).findOneByOrFail({ id: value.id })).toMatchObject({
      status: 'retry',
      failureCode: 'HOOK_REACTION_PUBLISH_FAILED',
    });
  });

  it('claims a persisted retry after publication recovers', async () => {
    const value = input();
    await dispatcher(async () => {
      throw new Error('down');
    }).enqueue(value);
    expect(await dispatcher().work(value.id)).toBe(true);
    expect(effects).toEqual([value.id]);
  });

  it('recovers a running dispatch after repository restart', async () => {
    const value = input();
    await dispatcher().enqueue(value);
    await repository.claim(value.id);
    repository = new TypeOrmReactionRepository(db.getRepository(HookReactionDispatchEntity));
    expect(await dispatcher().recover()).toBe(1);
    expect(published.at(-1)).toBe(value.id);
  });

  it('increments attempts across restart recovery', async () => {
    const value = input();
    await dispatcher().enqueue(value);
    await repository.claim(value.id);
    await repository.recoverRunning(new Date(Date.now() + 1));
    repository = new TypeOrmReactionRepository(db.getRepository(HookReactionDispatchEntity));
    await dispatcher().work(value.id);
    expect((await db.getRepository(HookReactionDispatchEntity).findOneByOrFail({ id: value.id })).attempt).toBe(2);
  });

  it('terminalizes successful execution', async () => {
    const value = input();
    await dispatcher().enqueue(value);
    await dispatcher().work(value.id);
    expect((await db.getRepository(HookReactionDispatchEntity).findOneByOrFail({ id: value.id })).status).toBe('completed');
  });

  it('terminalizes failed execution with a stable outcome', async () => {
    const value = input();
    const d = new HookReactionDispatcher(
      repository,
      { publish: async () => {} },
      {
        execute: async () => {
          throw new Error('REACTION_FAILED');
        },
      },
    );
    await d.enqueue(value);
    await d.work(value.id);
    expect(await db.getRepository(HookReactionDispatchEntity).findOneByOrFail({ id: value.id })).toMatchObject({
      status: 'failed',
      failureCode: 'REACTION_FAILED',
    });
  });
});

describe('HooksModule reaction bootstrap', () => {
  let module: TestingModule | undefined;

  afterEach(async () => {
    await module?.close();
    module = undefined;
  });

  const compile = async () =>
    (module = await Test.createTestingModule({
      imports: [TypeOrmModule.forRoot(lilkaSqliteTypeOrmRoot()), GlobalModule, LoggerModule.forRoot({ pinoHttp: { level: 'silent' } }), HooksModule],
    }).compile());

  it('compiles with concrete publisher and executor bindings', async () => {
    const ready = await compile();
    expect(ready.get(HookReactionDispatcher)).toBeInstanceOf(HookReactionDispatcher);
  });

  it('keeps HooksModule imported by AppModule', () => {
    const imports = Reflect.getMetadata('imports', AppModule) as unknown[];
    expect(imports).toContain(HooksModule);
  });

  it('delivers publish through worker to one registered Action effect', async () => {
    const ready = await compile();
    await ready.init();
    const db = ready.get(DataSource);
    const definitions = db.getRepository(HookDefinitionEntity);
    const actions = db.getRepository(HookActionEntity);
    const dispatches = db.getRepository(HookReactionDispatchEntity);
    const definition = await definitions.save(
      definitions.create({
        ownerType: 'project',
        ownerId: 'p1',
        event: 'session_end',
        resolution: 'compose',
        enabled: true,
        order: 0,
        condition: null,
        revision: 1,
        migrationSource: null,
      }),
    );
    const action = await actions.save(
      actions.create({
        hookDefinitionId: definition.id,
        kind: 'transform',
        enabled: true,
        order: 0,
        condition: null,
        revision: 1,
        config: { id: 'x', kind: 'transform', enabled: true, order: 0, condition: null, transform: { type: 'transform', id: 'reaction' }, config: {} },
        failurePolicy: { kind: 'continue' },
      }),
    );
    const effects: string[] = [];
    ready.get(ReactionActionHandlerRegistry).register('transform', async (value) => {
      effects.push(value.id);
    });
    const dispatcher = ready.get(HookReactionDispatcher);
    const row = await dispatcher.enqueue({ id: 'dispatch-1', hookExecutionId: 'execution-1', actionId: action.id });
    for (let attempt = 0; attempt < 20 && effects.length === 0; attempt += 1) await new Promise((resolve) => setTimeout(resolve, 5));
    expect(effects).toEqual([action.id]);
    expect(await dispatches.findOneByOrFail({ id: row.id })).toMatchObject({ status: 'completed', attempt: 1 });
  });
});
