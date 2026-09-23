import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { HookReactionDispatcher } from '@/server/lilka/hooks/application/reactions';
import { ReactionActionHandlerRegistry } from '@/server/lilka/hooks/application/reactions/reaction-action-handler.registry';
import { TypeOrmReactionExecutor } from '@/server/lilka/hooks/application/reactions/typeorm-reaction.executor';
import { HookActionEntity } from '@/server/lilka/hooks/domain/entities/hook-action.entity';
import { HookDefinitionEntity } from '@/server/lilka/hooks/domain/entities/hook-definition.entity';
import { HookReactionDispatchEntity } from '@/server/lilka/hooks/domain/entities/hook-reaction-dispatch.entity';
import { HookReactionSnapshotMigrationSeed } from '@/server/lilka/hooks/outbound/migration/hook-reaction-snapshot-migration.seed';
import { TypeOrmReactionRepository } from '@/server/lilka/hooks/outbound/repositories/typeorm-reaction.repository';

it('runs the persisted captured memory Action after the live Action is edited and deleted', async () => {
  const db = await new DataSource({
    type: 'sqlite',
    database: ':memory:',
    synchronize: true,
    entities: [HookDefinitionEntity, HookActionEntity, HookReactionDispatchEntity],
  }).initialize();
  try {
    const userId = randomUUID();
    const projectId = randomUUID();
    const actionId = randomUUID();
    const runId = randomUUID();
    const definition = await db.getRepository(HookDefinitionEntity).save({
      ownerType: 'user',
      ownerId: userId,
      boundary: 'turn',
      phase: 'after',
      resolution: 'compose',
      enabled: true,
      order: 0,
      condition: null,
      revision: 1,
      migrationSource: null,
    });
    const config = {
      id: actionId,
      enabled: true,
      order: 0,
      condition: null,
      kind: 'transform' as const,
      transform: { type: 'transform' as const, id: 'memory-extraction' },
      config: { scope: 'user' },
    };
    await db.getRepository(HookActionEntity).save({
      id: actionId,
      hookDefinitionId: definition.id,
      kind: 'transform',
      enabled: true,
      order: 0,
      condition: null,
      config,
      failurePolicy: { kind: 'continue' },
      revision: 1,
    });
    const calls: Array<{ runId: string; scope: string; targetId?: string }> = [];
    const curation = {
      runGenerationMemory: async (id: string, scope: string, targetId?: string) => {
        calls.push({ runId: id, scope, targetId });
        return { processed: 1 };
      },
    };
    const repository = new TypeOrmReactionRepository(db.getRepository(HookReactionDispatchEntity));
    const executor = new TypeOrmReactionExecutor(db.getRepository(HookActionEntity), new ReactionActionHandlerRegistry(), curation as never);
    const dispatcher = new HookReactionDispatcher(repository, { publish: async () => {} }, executor);
    const enqueued = await dispatcher.enqueue({
      id: randomUUID(),
      hookExecutionId: runId,
      actionId,
      actionSnapshot: {
        kind: 'memory-extraction',
        config,
        revision: 1,
        scope: { user: userId, project: projectId, agent: randomUUID() },
        target: { type: 'user', id: userId },
      },
    });
    expect((await db.getRepository(HookReactionDispatchEntity).findOneByOrFail({ id: enqueued.id })).actionSnapshot?.config).toEqual(config);
    await db.getRepository(HookActionEntity).update(actionId, { config: { ...config, config: { scope: 'project' } }, revision: 2 });
    await db.getRepository(HookActionEntity).delete(actionId);
    expect(await dispatcher.work(enqueued.id)).toBe(true);
    expect(calls).toEqual([{ runId, scope: 'user', targetId: userId }]);
    expect((await db.getRepository(HookReactionDispatchEntity).findOneByOrFail({ id: enqueued.id })).status).toBe('completed');
    expect(await dispatcher.work(enqueued.id)).toBe(false);
    expect(calls).toHaveLength(1);
  } finally {
    await db.destroy();
  }
});

it('creates the reaction table on an existing database that never had it', async () => {
  const db = await new DataSource({ type: 'sqlite', database: ':memory:', synchronize: false, entities: [HookReactionDispatchEntity] }).initialize();
  try {
    const before = (await db.query('PRAGMA table_info("hook_reaction_dispatch_entity")')) as unknown[];
    expect(before).toHaveLength(0);
    const migration = new HookReactionSnapshotMigrationSeed(db);
    await migration.onModuleInit();
    const columns = (await db.query('PRAGMA table_info("hook_reaction_dispatch_entity")')) as Array<{ name: string }>;
    expect(columns.map((column) => column.name)).toEqual(
      expect.arrayContaining([
        'id',
        'hookExecutionId',
        'actionId',
        'actionSnapshot',
        'status',
        'attempt',
        'claimedBy',
        'claimedAt',
        'failureCode',
        'createdAt',
        'updatedAt',
      ]),
    );
    const repository = new TypeOrmReactionRepository(db.getRepository(HookReactionDispatchEntity), migration);
    const input = {
      id: randomUUID(),
      hookExecutionId: randomUUID(),
      actionId: randomUUID(),
      actionSnapshot: {
        kind: 'memory-extraction' as const,
        config: { kind: 'transform' },
        revision: 1,
        scope: { user: randomUUID(), project: randomUUID(), agent: randomUUID() },
        target: { type: 'user' as const, id: randomUUID() },
      },
    };
    const created = await repository.createUnique(input);
    expect(created.actionSnapshot).toEqual(input.actionSnapshot);
    // The unique identity index must prevent duplicate dispatches.
    expect((await repository.createUnique(input)).id).toBe(created.id);
  } finally {
    await db.destroy();
  }
});

it('adds the captured Action column once on an existing reaction table', async () => {
  const db = await new DataSource({ type: 'sqlite', database: ':memory:', synchronize: false, entities: [HookReactionDispatchEntity] }).initialize();
  try {
    await db.query(
      'CREATE TABLE "hook_reaction_dispatch_entity" ("id" varchar PRIMARY KEY, "hookExecutionId" varchar NOT NULL, "actionId" varchar NOT NULL, "status" varchar NOT NULL DEFAULT \'pending\', "attempt" integer NOT NULL DEFAULT 0, "claimedBy" varchar, "claimedAt" datetime, "failureCode" varchar, "createdAt" datetime NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" datetime NOT NULL DEFAULT CURRENT_TIMESTAMP)',
    );
    const migration = new HookReactionSnapshotMigrationSeed(db);
    await migration.onModuleInit();
    await migration.run();
    const columns = (await db.query('PRAGMA table_info("hook_reaction_dispatch_entity")')) as Array<{ name: string }>;
    expect(columns.filter((column) => column.name === 'actionSnapshot')).toHaveLength(1);
    const repository = new TypeOrmReactionRepository(db.getRepository(HookReactionDispatchEntity), migration);
    const input = {
      id: randomUUID(),
      hookExecutionId: randomUUID(),
      actionId: randomUUID(),
      actionSnapshot: {
        kind: 'memory-extraction' as const,
        config: { kind: 'transform' },
        revision: 1,
        scope: { user: randomUUID(), project: randomUUID(), agent: randomUUID() },
        target: { type: 'user' as const, id: randomUUID() },
      },
    };
    expect((await repository.createUnique(input)).actionSnapshot).toEqual(input.actionSnapshot);
  } finally {
    await db.destroy();
  }
});
