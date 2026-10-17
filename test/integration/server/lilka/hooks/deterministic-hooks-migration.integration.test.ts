import { afterAll, beforeAll, describe, expect, it, mock } from 'bun:test';
import { randomUUID } from 'node:crypto';
import type { DataSource } from 'typeorm';
import { ScopedLifecycleSink } from '@/server/lilka/hooks/application/runtime/scoped-lifecycle-sink';
import { HookDefinitionEntity } from '@/server/lilka/hooks/domain/entities/hook-definition.entity';
import { HookMigrationDiagnosticEntity } from '@/server/lilka/hooks/domain/entities/hook-migration-diagnostic.entity';
import { HookConfigurationRepository } from '@/server/lilka/hooks/domain/hook-configuration.repository';
import { HookMutationInputSchema } from '@/server/lilka/hooks/inbound/dtos/hook-configuration.dto';
import { HookConfigurationService } from '@/server/lilka/hooks/inbound/hook-configuration.service';
import { DeterministicHooksMigrationSeed } from '@/server/lilka/hooks/outbound/migration/deterministic-hooks-migration.seed';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import type { HookCondition } from '@/server/shared/hooks';
import { createLilkaSqliteDataSource } from '../../../../shared/lilka-sqlite-test-db';

const numeric: HookCondition = { op: 'gte', path: 'conversation.userMessageCount', value: 2 };
const gate: HookCondition = { op: 'gte', path: 'decision.run.probability', value: 0.7 };
const prelude = { inputTemplate: '{{prompt}}', questions: [{ kind: 'noul', id: 'run', prompt: 'Run?' }] };

describe('deterministic Hook migration and runtime', () => {
  let db: DataSource;
  const owner = randomUUID();
  const actor = randomUUID();
  let native: HookDefinitionEntity;
  let custom: HookDefinitionEntity;
  let untouched: HookDefinitionEntity;
  beforeAll(async () => {
    db = await createLilkaSqliteDataSource().initialize();
    await db.getRepository(ProjectEntity).save({ id: owner, name: 'Deterministic', ownerId: actor });
    const repo = new HookConfigurationRepository(db);
    const create = async (migrationSource: HookDefinitionEntity['migrationSource'], condition: HookCondition | null, decisionPrelude: unknown = prelude) => {
      const id = randomUUID();
      return repo.createDefinition(
        {
          ownerType: 'project',
          ownerId: owner,
          event: 'agent_message_after',
          resolution: 'compose',
          enabled: true,
          order: 0,
          revision: 1,
          condition,
          decisionPrelude,
          migrationSource,
        } as never,
        [
          {
            id,
            kind: 'transform',
            enabled: true,
            order: 0,
            condition: migrationSource ? gate : null,
            config: {
              id,
              kind: 'transform',
              enabled: true,
              order: 0,
              condition: migrationSource ? gate : null,
              transform: { type: 'transform', id: 'test' },
              config: {},
            },
            failurePolicy: { kind: 'stop' },
            revision: 1,
          },
        ] as never,
      );
    };
    native = await create({ kind: 'lilkagent-test-default', id: owner }, { op: 'all', conditions: [numeric, gate] });
    custom = await create(null, { op: 'all', conditions: [numeric, gate] });
    untouched = await create(null, numeric, null);
    await new DeterministicHooksMigrationSeed(db).runBootstrap();
  });
  afterAll(async () => {
    await db?.destroy();
  });
  it('removes native probabilistic gates, preserves numeric guards, disables gated custom hooks and records diagnostics', async () => {
    const repo = new HookConfigurationRepository(db);
    const saved = await repo.findDefinition(native.id);
    expect(saved).toMatchObject({ enabled: true, decisionPrelude: null, condition: numeric, revision: 2 });
    expect(saved?.actions[0]).toMatchObject({ condition: null, config: { condition: null }, revision: 2 });
    expect(await repo.findDefinition(custom.id)).toMatchObject({
      enabled: false,
      decisionPrelude: null,
      condition: { op: 'all', conditions: [numeric, gate] },
    });
    expect(await repo.findDefinition(untouched.id)).toMatchObject({ enabled: true, condition: numeric, revision: 1 });
    expect(await db.getRepository(HookMigrationDiagnosticEntity).find()).toMatchObject([{ sourceId: custom.id, code: 'SYSTEM_ONE_REMOVED_REVIEW_REQUIRED' }]);
    expect(await new HookConfigurationService(db).diagnostics(actor, { type: 'project', id: owner })).toContainEqual(
      expect.objectContaining({ diagnostic: 'SYSTEM_ONE_REMOVED_REVIEW_REQUIRED' }),
    );
    await new DeterministicHooksMigrationSeed(db).runBootstrap();
    expect((await repo.findDefinition(native.id))?.revision).toBe(2);
  });
  for (const enabled of [false, true]) {
    it(`executes native hooks through numeric guards without invoking System 1 (configured=${enabled})`, async () => {
      await db.getRepository(ProjectEntity).update(owner, {
        systemOneSettings: enabled
          ? {
              version: 1,
              enabled: true,
              provider: 'openai-compat',
              baseUrl: 'http://127.0.0.1:1',
              model: 'unused',
              secretName: 'UNUSED',
              timeoutMs: 1000,
              onProviderError: 'failClosed',
            }
          : null,
      });
      const engine = {
        enrichMetadata: mock(async () => {
          throw new Error('ENGINE_MUST_NOT_BE_CALLED');
        }),
      };
      const calls: string[] = [];
      const sink = new ScopedLifecycleSink(
        db,
        async () => actor,
        async (action) => {
          calls.push(action.id);
          return {};
        },
        undefined,
        undefined,
        undefined,
        undefined,
        engine as never,
      );
      const event = {
        boundary: 'agent_message' as const,
        phase: 'after' as const,
        operationId: randomUUID(),
        runId: randomUUID(),
        planRevision: 0,
        projectId: owner,
        userId: actor,
        eventName: 'agent_message_after' as const,
      };
      await sink.execute({ ...event, userMessageCount: 1 }, {});
      expect(calls).toEqual([]);
      await sink.execute({ ...event, runId: randomUUID(), userMessageCount: 2 }, {});
      expect(calls).toHaveLength(2);
      expect(engine.enrichMetadata).not.toHaveBeenCalled();
    });
  }
  it('clears the migration diagnostic after an explicit deterministic repair', async () => {
    const service = new HookConfigurationService(db);
    const current = await new HookConfigurationRepository(db).findDefinition(custom.id);
    if (!current) throw new Error('Missing migrated custom hook');
    await service.update(actor, custom.id, current.revision, {
      owner: { type: 'project', id: owner },
      event: current.event,
      resolution: current.resolution,
      enabled: true,
      order: current.order,
      condition: numeric,
      actions: current.actions.map((action) => ({ config: { ...action.config, condition: null }, failurePolicy: action.failurePolicy })),
    });
    expect(await service.diagnostics(actor, { type: 'project', id: owner })).not.toContainEqual(
      expect.objectContaining({ diagnostic: 'SYSTEM_ONE_REMOVED_REVIEW_REQUIRED' }),
    );
  });
  it('exposes the persisted legacy-import diagnostic through scoped hook inspection', async () => {
    const definition = await db.getRepository(HookDefinitionEntity).save({
      ownerType: 'project',
      ownerId: owner,
      event: 'session_start',
      resolution: 'compose',
      enabled: false,
      order: 0,
      condition: gate,
      migrationSource: { kind: 'snapshot-hook', id: 'hook:legacy-snapshot' },
    } as never);
    await db
      .getRepository(HookMigrationDiagnosticEntity)
      .save({ sourceKind: 'portable-project-hook', sourceId: 'hook:legacy-snapshot:hook', ownerId: owner, code: 'SYSTEM_ONE_REMOVED_REVIEW_REQUIRED' });
    expect(await new HookConfigurationService(db).diagnostics(actor, { type: 'project', id: owner })).toContainEqual(
      expect.objectContaining({ source: 'hook:hook:legacy-snapshot:hook', diagnostic: 'SYSTEM_ONE_REMOVED_REVIEW_REQUIRED' }),
    );
    expect(definition.enabled).toBe(false);
    await new HookConfigurationService(db).delete(actor, definition.id, definition.revision);
    expect(await db.getRepository(HookMigrationDiagnosticEntity).find({ where: { sourceKind: 'portable-project-hook', ownerId: owner } })).toEqual([]);
  });
  it('rejects new decision gates and preludes while accepting deterministic drafts', () => {
    const id = randomUUID();
    const draft = {
      owner: { type: 'project', id: owner },
      event: 'session_start',
      resolution: 'compose',
      enabled: true,
      order: 0,
      condition: numeric,
      actions: [
        {
          config: { id, kind: 'transform', enabled: true, order: 0, condition: null, transform: { type: 'transform', id: 'test' }, config: {} },
          failurePolicy: { kind: 'continue' },
        },
      ],
    };
    expect(HookMutationInputSchema.safeParse({ draft }).success).toBe(true);
    expect(HookMutationInputSchema.safeParse({ draft: { ...draft, condition: gate } }).success).toBe(false);
    expect(HookMutationInputSchema.safeParse({ draft: { ...draft, decisionPrelude: prelude } }).success).toBe(false);
    expect(
      HookMutationInputSchema.safeParse({ draft: { ...draft, actions: [{ ...draft.actions[0], config: { ...draft.actions[0].config, condition: gate } }] } })
        .success,
    ).toBe(false);
  });
});
