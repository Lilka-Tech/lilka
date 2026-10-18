import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { ScopedLifecycleSink, type SinkLifecycleEvent } from '@/server/lilka/hooks/application/runtime/scoped-lifecycle-sink';
import { HookActionEntity } from '@/server/lilka/hooks/domain/entities/hook-action.entity';
import { HookDefinitionEntity } from '@/server/lilka/hooks/domain/entities/hook-definition.entity';
import { HookReactionDispatchEntity } from '@/server/lilka/hooks/domain/entities/hook-reaction-dispatch.entity';
import { HookConfigurationRepository } from '@/server/lilka/hooks/domain/hook-configuration.repository';
import { IdleSkillReviewService } from '@/server/lilka/hooks/domain/services/idle-skill-review.service';
import { IMPROVEMENT_MANAGER_AGENT_ID } from '@/server/shared/constants/improvement-manager.constants';

describe('idle project skill review lifecycle', () => {
  let db: DataSource;
  let idle: IdleSkillReviewService;
  let sink: ScopedLifecycleSink;
  let actionId: string;
  let definitionId: string;
  let activeUser: string;
  const scope = { user: randomUUID(), project: randomUUID(), agent: randomUUID() };
  let calls: Array<{ scope: unknown; input: unknown; event: SinkLifecycleEvent }>;
  const event = (runId = 'run-1'): SinkLifecycleEvent => ({
    boundary: 'run',
    phase: 'after',
    runId,
    operationId: runId,
    planRevision: 0,
    userId: scope.user,
    projectId: scope.project,
    agentId: scope.agent,
    conversationId: 'conversation-1',
    userMessageCount: 1,
  });

  beforeEach(async () => {
    db = await new DataSource({
      type: 'sqlite',
      database: ':memory:',
      synchronize: true,
      entities: [HookActionEntity, HookDefinitionEntity, HookReactionDispatchEntity],
    }).initialize();
    await db.query('CREATE TABLE project_entity (id varchar PRIMARY KEY)');
    await db.query('CREATE TABLE agent_entity (id varchar PRIMARY KEY, scopeProjectId varchar)');
    await db.query('INSERT INTO project_entity VALUES (?)', [scope.project]);
    await db.query('INSERT INTO agent_entity VALUES (?, ?)', [scope.agent, scope.project]);
    actionId = randomUUID();
    const definition = await new HookConfigurationRepository(db).createDefinition(
      { ownerType: 'agent', ownerId: scope.agent, event: 'session_end', resolution: 'compose', enabled: true, order: 0, revision: 1 },
      [
        {
          id: actionId,
          kind: 'agent',
          enabled: true,
          order: 0,
          revision: 1,
          config: {
            id: actionId,
            kind: 'agent',
            enabled: true,
            order: 0,
            condition: null,
            agent: { type: 'agent', id: IMPROVEMENT_MANAGER_AGENT_ID },
            inputTemplate: 'Organize skills',
            memoryScope: 'project',
            timeoutMs: 180_000,
          },
          failurePolicy: { kind: 'continue' },
        },
      ],
    );
    definitionId = definition.id;
    idle = new IdleSkillReviewService();
    calls = [];
    activeUser = scope.user;
    sink = new ScopedLifecycleSink(
      db,
      async (preferred) => preferred ?? activeUser,
      async (action, boundary, owner) => {
        calls.push({ scope: owner, input: action.config.inputTemplate, event: boundary });
        return {};
      },
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      idle,
    );
  });
  afterEach(async () => {
    idle.clear();
    await db.destroy();
  });

  it('defers a single-message review, replaces repeated closures, and uses the latest config', async () => {
    await sink.emit(event());
    await sink.emit(event('run-2'));
    expect(calls).toEqual([]);
    const row = await db.getRepository(HookActionEntity).findOneByOrFail({ id: actionId });
    await db.getRepository(HookActionEntity).update(actionId, { config: { ...row.config, inputTemplate: 'Updated review' } as never });
    await idle.drain(Number.MAX_SAFE_INTEGER);
    expect(calls).toHaveLength(1);
    expect(calls[0].scope).toEqual(scope);
    expect(calls[0].input).toBe('Updated review');
    expect(calls[0].event.runId).toBe('skill-review:run-2');
    await idle.drain(Number.MAX_SAFE_INTEGER);
    expect(calls).toHaveLength(1);
  });

  it('preserves distinct conversations in the same project', async () => {
    await sink.emit(event());
    await sink.emit({ ...event('run-2'), conversationId: 'conversation-2' });
    await idle.drain(Number.MAX_SAFE_INTEGER);
    await idle.drain(Number.MAX_SAFE_INTEGER);
    expect(calls.map((call) => call.event.conversationId)).toEqual(['conversation-1', 'conversation-2']);
  });

  it('accepts a global source agent while keeping the project context', async () => {
    await sink.emit(event());
    await db.query('UPDATE agent_entity SET scopeProjectId = NULL WHERE id = ?', [scope.agent]);
    await idle.drain(Number.MAX_SAFE_INTEGER);
    expect(calls).toHaveLength(1);
  });

  it('does not retain a live-run blocker when session capture fails', async () => {
    await sink.emit(event());
    const failing = new ScopedLifecycleSink(
      db,
      async () => {
        throw new Error('SETTINGS_UNAVAILABLE');
      },
      async () => ({}),
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      idle,
    );
    await expect(failing.emit({ ...event('failed-run'), phase: 'before' })).rejects.toThrow('SETTINGS_UNAVAILABLE');
    await idle.drain(Number.MAX_SAFE_INTEGER);
    expect(calls).toHaveLength(1);
  });

  it('rechecks a disabled hook rather than executing its old snapshot', async () => {
    await sink.emit(event());
    await db.getRepository(HookDefinitionEntity).update(definitionId, { enabled: false });
    await idle.drain(Number.MAX_SAFE_INTEGER);
    expect(calls).toEqual([]);
  });

  it('discards pending review after an account change', async () => {
    await sink.emit(event());
    activeUser = randomUUID();
    await idle.drain(Number.MAX_SAFE_INTEGER);
    expect(calls).toEqual([]);
  });

  it('discards pending review when its agent leaves the owning project', async () => {
    await sink.emit(event());
    await db.query('UPDATE agent_entity SET scopeProjectId = ? WHERE id = ?', [randomUUID(), scope.agent]);
    await idle.drain(Number.MAX_SAFE_INTEGER);
    expect(calls).toEqual([]);
  });

  it('does not launch the model during a new active conversation run', async () => {
    await sink.emit(event());
    await sink.emit({ ...event('run-2'), phase: 'before' });
    await idle.drain(Number.MAX_SAFE_INTEGER);
    expect(calls).toEqual([]);
    await sink.emit(event('run-2'));
    await idle.drain(Number.MAX_SAFE_INTEGER);
    expect(calls).toHaveLength(1);
  });
});
