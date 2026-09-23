import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource, EntitySchema } from 'typeorm';
import { ExecutionTraceEntity } from '@/server/lilka/execution-traces/domain/entities/execution-trace.entity';
import { EffectiveHookPlanResolver } from '@/server/lilka/hooks/application/planning';
import { HookRuntimeCoordinator, type RuntimePlan } from '@/server/lilka/hooks/application/runtime';
import { cascadeDeleteProjectOwnedResources, deleteProjectLocalMetadata } from '@/server/lilka/projects/domain/services/project-deletion-policy';

const AgentScopeSchema = new EntitySchema<{ id: string; scopeProjectId: string | null }>({
  name: 'DeletionScopeAgent',
  tableName: 'agent_entity',
  columns: { id: { type: String, primary: true }, scopeProjectId: { type: String, nullable: true } },
});

import {
  HookActionEntity,
  HookConfigurationRepository,
  HookDefinitionEntity,
  HookReactionDispatchEntity,
  HookRevisionConflictError,
} from '@/server/lilka/hooks/domain';

describe('Hook persistence', () => {
  let db: DataSource;
  let repository: HookConfigurationRepository;
  const ownerId = randomUUID();
  const definition = () => ({
    ownerType: 'project' as const,
    ownerId,
    boundary: 'tool' as const,
    phase: 'after' as const,
    resolution: 'compose' as const,
    enabled: true,
    order: 0,
    condition: null,
    revision: 1,
    migrationSource: null,
  });
  const action = () => {
    const id = randomUUID();
    return {
      id,
      kind: 'transform' as const,
      enabled: true,
      order: 0,
      condition: null,
      revision: 1,
      config: { id, kind: 'transform' as const, enabled: true, order: 0, condition: null, transform: { type: 'transform' as const, id: 'rtk' }, config: {} },
      failurePolicy: { kind: 'continue' as const },
    };
  };

  beforeEach(async () => {
    db = await new DataSource({
      type: 'sqlite',
      database: ':memory:',
      synchronize: true,
      entities: [HookDefinitionEntity, HookActionEntity, HookReactionDispatchEntity, ExecutionTraceEntity, AgentScopeSchema],
    }).initialize();
    repository = new HookConfigurationRepository(db);
  });
  afterEach(async () => {
    if (db.isInitialized) await db.destroy();
  });

  it('persists a scoped definition with ordered Actions', async () => {
    const saved = await repository.createDefinition(definition(), [action(), { ...action(), order: 1, config: { ...action().config, order: 1 } }]);
    expect((await repository.listForOwner('project', ownerId))[0]).toMatchObject({ id: saved.id, ownerType: 'project', ownerId, revision: 1 });
    expect((await repository.listForOwner('project', ownerId))[0]?.actions.map((item) => item.order)).toEqual([0, 1]);
  });
  it('reloads customized and disabled Hooks and executes only the effective Actions', async () => {
    const configured = action();
    configured.config.config = { note: 'configured by user' };
    const disabledAction = action();
    disabledAction.enabled = false;
    disabledAction.config.enabled = false;
    const enabled = await repository.createDefinition({ ...definition(), resolution: 'compose', order: 7 }, [configured, disabledAction]);
    const disabledOverride = await repository.createDefinition({ ...definition(), resolution: 'override', enabled: false, order: 9 }, [action()]);

    // A new repository instance reads the persisted state, as application reload does.
    const reloaded = await new HookConfigurationRepository(db).listForOwner('project', ownerId);
    expect(reloaded.find((hook) => hook.id === enabled.id)).toMatchObject({ order: 7, resolution: 'compose' });
    expect(reloaded.find((hook) => hook.id === disabledOverride.id)).toMatchObject({ enabled: false, resolution: 'override' });
    expect(reloaded.find((hook) => hook.id === enabled.id)?.actions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: configured.id, enabled: true, config: expect.objectContaining({ config: { note: 'configured by user' } }) }),
        expect.objectContaining({ id: disabledAction.id, enabled: false }),
      ]),
    );

    const plan = new EffectiveHookPlanResolver().resolve({
      event: { boundary: 'tool', phase: 'after' },
      owners: { user: randomUUID(), project: ownerId, agent: randomUUID() },
      metadata: {},
      definitions: reloaded,
    });
    expect(plan.resolution).toMatchObject({ winnerId: disabledOverride.id, disabled: true });
    const executed: string[] = [];
    await new HookRuntimeCoordinator().execute({
      plan: plan as RuntimePlan,
      state: {},
      executeAction: async (selected) => {
        executed.push(selected.id);
        return {};
      },
    });
    expect(executed).toEqual([configured.id]);
  });
  it('does not leak definitions across owners', async () => {
    await repository.createDefinition(definition(), [action()]);
    expect(await repository.listForOwner('project', randomUUID())).toEqual([]);
  });
  it('advances the persisted revision on an expected update', async () => {
    const saved = await repository.createDefinition(definition(), []);
    expect(await repository.updateDefinition(saved.id, 1, { enabled: false })).toMatchObject({ enabled: false, revision: 2 });
  });
  it('rejects a stale revision without changing state', async () => {
    const saved = await repository.createDefinition(definition(), []);
    await repository.updateDefinition(saved.id, 1, { order: 2 });
    await expect(repository.updateDefinition(saved.id, 1, { order: 9 })).rejects.toBeInstanceOf(HookRevisionConflictError);
    expect(await db.getRepository(HookDefinitionEntity).findOneByOrFail({ id: saved.id })).toMatchObject({ order: 2, revision: 2 });
  });
  it('cascades Actions when a definition is deleted', async () => {
    const saved = await repository.createDefinition(definition(), [action()]);
    await db.getRepository(HookDefinitionEntity).delete(saved.id);
    expect(await db.getRepository(HookActionEntity).countBy({ hookDefinitionId: saved.id })).toBe(0);
  });
  it('deletes all configuration owned by a Project', async () => {
    await repository.createDefinition(definition(), [action()]);
    await repository.createDefinition({ ...definition(), order: 1 }, []);
    await repository.deleteOwner('project', ownerId);
    expect(await repository.listForOwner('project', ownerId)).toEqual([]);
    expect(await db.getRepository(HookActionEntity).count()).toBe(0);
  });
  it('removes Project Hook configuration and traces under Project deletion policy', async () => {
    const otherProjectId = randomUUID();
    const owned = await repository.createDefinition(definition(), [action()]);
    const agentId = randomUUID();
    await db.getRepository(AgentScopeSchema).save({ id: agentId, scopeProjectId: ownerId });
    const agentOwned = await repository.createDefinition({ ...definition(), ownerType: 'agent', ownerId: agentId }, [action()]);
    const unrelated = await repository.createDefinition({ ...definition(), ownerId: otherProjectId }, [action()]);
    const trace = await db.getRepository(ExecutionTraceEntity).save({ projectId: ownerId, kind: 'conversation', status: 'completed' });
    const otherTrace = await db.getRepository(ExecutionTraceEntity).save({ projectId: otherProjectId, kind: 'conversation', status: 'completed' });
    await db.transaction(async (manager) => {
      await cascadeDeleteProjectOwnedResources(manager, ownerId);
      await deleteProjectLocalMetadata(manager, ownerId);
    });
    expect(await repository.listForOwner('project', ownerId)).toEqual([]);
    expect(await db.getRepository(HookActionEntity).countBy({ hookDefinitionId: owned.id })).toBe(0);
    expect(await repository.listForOwner('agent', agentId)).toEqual([]);
    expect(await db.getRepository(HookActionEntity).countBy({ hookDefinitionId: agentOwned.id })).toBe(0);
    expect(await repository.listForOwner('project', otherProjectId)).toHaveLength(1);
    expect(await db.getRepository(HookActionEntity).countBy({ hookDefinitionId: unrelated.id })).toBe(1);
    expect(await db.getRepository(ExecutionTraceEntity).findOneBy({ id: trace.id })).toBeNull();
    expect(await db.getRepository(ExecutionTraceEntity).findOneBy({ id: otherTrace.id })).not.toBeNull();
  });
  it('rolls back a definition when Action persistence fails', async () => {
    const duplicate = action();
    await expect(repository.createDefinition(definition(), [duplicate, duplicate])).rejects.toThrow();
    expect(await db.getRepository(HookDefinitionEntity).count()).toBe(0);
    expect(await db.getRepository(HookActionEntity).count()).toBe(0);
  });
  it('rejects an invalid Action graph before writing', async () => {
    const invalid = action();
    invalid.failurePolicy = { kind: 'fallback', actionId: randomUUID() } as any;
    await expect(repository.createDefinition(definition(), [invalid])).rejects.toThrow('HOOK_FALLBACK_NOT_FOUND');
    expect(await db.getRepository(HookDefinitionEntity).count()).toBe(0);
  });
  it('enforces one dispatch identity', async () => {
    const input = { hookExecutionId: randomUUID(), actionId: randomUUID() };
    await repository.enqueueReaction(input);
    await expect(repository.enqueueReaction(input)).rejects.toThrow();
    expect(await db.getRepository(HookReactionDispatchEntity).count()).toBe(1);
  });
  it('allows exactly one worker to claim a pending dispatch', async () => {
    const dispatch = await repository.enqueueReaction({ hookExecutionId: randomUUID(), actionId: randomUUID() });
    const [first, second] = await Promise.all([repository.claimReaction(dispatch.id, 'worker-a'), repository.claimReaction(dispatch.id, 'worker-b')]);
    expect([first, second].filter(Boolean)).toHaveLength(1);
    expect([first, second].find(Boolean)).toMatchObject({ status: 'running', attempt: 1 });
  });
  it('does not claim a terminal dispatch', async () => {
    const dispatch = await repository.enqueueReaction({ hookExecutionId: randomUUID(), actionId: randomUUID() });
    await db.getRepository(HookReactionDispatchEntity).update(dispatch.id, { status: 'completed' });
    expect(await repository.claimReaction(dispatch.id, 'worker')).toBeNull();
  });
});
