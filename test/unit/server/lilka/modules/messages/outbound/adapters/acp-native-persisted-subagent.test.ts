import { Database } from 'bun:sqlite';
import { afterEach, describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { AcpNativeDelegation } from '@/server/lilka/messages/outbound/adapters/acp-native-delegation';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';

const databases: Database[] = [];
afterEach(() => {
  for (const db of databases.splice(0)) db.close();
});
function fixture() {
  const sqlite = new Database(':memory:');
  databases.push(sqlite);
  sqlite.run('CREATE TABLE project_entity(id TEXT PRIMARY KEY)');
  sqlite.run(
    "CREATE TABLE acp_delegation_invocation(id TEXT PRIMARY KEY, projectId TEXT, principalId TEXT, runId TEXT, callerId TEXT, targets TEXT, inputHash TEXT, state TEXT, resolutionAudit TEXT, attemptHistory TEXT DEFAULT '[]', result TEXT, createdAt TEXT DEFAULT CURRENT_TIMESTAMP)",
  );
  sqlite.run("INSERT INTO project_entity VALUES ('project')");
  const children = new Map<string, any>();
  const grants = new Set(['native-1', 'native-2', 'native-leader']);
  const calls: any[] = [];
  const events: any[] = [];
  const created: any[] = [];
  const caller = { id: 'caller', scopeProjectId: 'project' };
  const query = async (sql: string, params: any[] = []) => {
    const statement = sqlite.query(sql);
    return /^(SELECT|PRAGMA)/i.test(sql.trim()) ? statement.all(...params) : (statement.run(...params), []);
  };
  const db: any = {
    query,
    transaction: async (fn: any) => {
      sqlite.run('BEGIN');
      try {
        const result = await fn({ query });
        sqlite.run('COMMIT');
        return result;
      } catch (error) {
        sqlite.run('ROLLBACK');
        throw error;
      }
    },
    getRepository: (entity: unknown) => ({
      findOneBy: async ({ id }: any) =>
        entity === ProjectEntity
          ? { id, ownerId: 'account' }
          : entity === ConversationEntity
            ? children.get(id)
            : entity === AgentEntity
              ? id === 'caller'
                ? caller
                : { id, name: id, scopeProjectId: 'project', executionSequence: [{ type: 'model', id: 'model' }] }
              : null,
      findOne: async () => (entity === ModelEntity ? { provider: { name: 'fixture' } } : null),
    }),
  };
  let failTarget: string | undefined;
  let waitForAbort = false;
  const dispatcher: any = {
    dispatch: async (args: any) => {
      calls.push(args);
      const child = children.get(args.subagentId);
      if (args.abortSignal?.aborted) throw new Error('cancelled');
      if (waitForAbort)
        await new Promise<void>((resolve, reject) => args.abortSignal.addEventListener('abort', () => reject(new Error('cancelled')), { once: true }));
      if (child.targetId === failTarget) throw new Error('synthetic failure');
      return {
        text: `reply:${child.targetId}`,
        conversationMessage: {
          sourceConversationId: 'parent',
          sourceConversationTitle: 'Parent',
          targetConversationId: child.id,
          targetConversationTitle: child.title,
          message: args.message,
        },
      };
    },
  };
  const creator: any = {
    create: async (input: any) => {
      if (children.has(input.subagentId)) return children.get(input.subagentId);
      const child = {
        id: input.subagentId,
        title: input.title,
        projectId: 'project',
        parentConversationId: input.parentConversationId,
        targetId: input.targetAgentId,
      };
      children.set(child.id, child);
      created.push(child);
      return child;
    },
  };
  const permissions: any = async () => [...grants].map((id) => ({ kind: 'advisor', advisorAgentId: id }));
  const coordinated: any[] = [];
  const teamCoordinator: any = {
    validatePlan: async () => {},
    start: async (plan: any) => {
      coordinated.push(plan);
      const leader = await creator.create({
        parentConversationId: plan.parentConversationId,
        targetAgentId: plan.leaderTargetAgentId,
        subagentId: plan.leaderConversationId,
        title: plan.leaderName || 'Leader',
      });
      const results = await Promise.all(
        plan.workers.map(async (worker: any) => {
          const child = await creator.create({
            parentConversationId: leader.id,
            targetAgentId: worker.targetAgentId,
            subagentId: worker.subagentId,
            title: worker.name,
          });
          try {
            return {
              ...(await dispatcher.dispatch({ callerConversationId: leader.id, subagentId: child.id, message: worker.prompt, abortSignal: plan.abortSignal })),
              success: true,
              subagentId: child.id,
              conversationId: child.id,
              targetAgentId: child.targetId,
            };
          } catch {
            return { success: false, subagentId: child.id, conversationId: child.id, targetAgentId: child.targetId, error: 'synthetic member failure' };
          }
        }),
      );
      return {
        success: results.every((result: any) => result.success),
        text: 'Coordinator fixture result',
        subagentId: leader.id,
        conversationId: leader.id,
        leaderSubagentId: leader.id,
        results,
        conversationMessage: {
          sourceConversationId: plan.parentConversationId,
          sourceConversationTitle: 'Parent',
          targetConversationId: leader.id,
          targetConversationTitle: 'Leader',
          message: plan.objective,
        },
      };
    },
  };
  const make = () =>
    new AcpNativeDelegation(
      db,
      {
        consultAdvisorStream: () => {
          throw new Error('Spawn must not use ephemeral advisor');
        },
      } as never,
      { getOrCreateDefault: async () => ({ activeAccountId: 'account' }) } as never,
      caller as never,
      permissions,
      (event) => events.push(event),
      undefined,
      dispatcher,
      creator,
      teamCoordinator,
    );
  const scope: any = { projectId: 'project', conversationId: 'parent', generationRunId: 'run', memoryPrincipal: 'account' };
  return {
    sqlite,
    db,
    creator,
    grants,
    children,
    calls,
    events,
    created,
    coordinated,
    make,
    scope,
    fail: (id: string) => {
      failTarget = id;
    },
    wait: () => {
      waitForAbort = true;
    },
  };
}

describe('ACP persisted native spawn', () => {
  it('creates one child, runs it once, replays its receipt and messages the same owned child', async () => {
    const f = fixture();
    const invocation = randomUUID();
    const agent = f.make();
    const jobs = [{ targetAgentId: 'native-1', prompt: 'initial prompt' }];
    const result: any = await agent.invoke('spawn_subagent', invocation, jobs, f.scope);
    expect(result.success).toBe(true);
    expect(result.subagentId).toMatch(/^[0-9a-f-]{36}$/);
    expect(result.results[0]).toMatchObject({
      subagentId: result.subagentId,
      conversationId: result.subagentId,
      targetAgentId: 'native-1',
      text: 'reply:native-1',
      conversationMessage: { targetConversationId: result.subagentId },
    });
    expect(f.created).toHaveLength(1);
    expect(f.calls).toHaveLength(1);
    expect(await f.make().invoke('spawn_subagent', invocation, jobs, f.scope)).toEqual(result);
    expect(f.created).toHaveLength(1);
    expect(f.calls).toHaveLength(1);
    const tools = await agent.tools(f.scope);
    const reply: any = await tools.message_subagent.execute!({ subagentId: result.subagentId, message: 'follow up' } as never, {} as never);
    expect(reply.conversationMessage.targetConversationId).toBe(result.subagentId);
    f.grants.delete('native-1');
    await expect(tools.message_subagent.execute!({ subagentId: result.subagentId, message: 'revoked' } as never, {} as never)).rejects.toThrow(
      'ACP_DELEGATION_NOT_GRANTED',
    );
    expect(f.calls).toHaveLength(2);
    expect(f.events.map((event) => event.type)).toEqual(['subagent-start', 'subagent-done']);
  });

  it('rejects legacy team arguments without a selected leader before reserving a receipt or creating chats', async () => {
    const f = fixture();
    await expect(f.make().invoke('spawn_subagent_team', randomUUID(), [{ targetAgentId: 'native-1', prompt: 'Legacy request' }], f.scope)).rejects.toThrow(
      'ACP_TEAM_LEADER_REQUIRED',
    );
    expect(f.created).toHaveLength(0);
    expect(f.calls).toHaveLength(0);
    expect(f.sqlite.query('SELECT COUNT(*) AS count FROM acp_delegation_invocation').get()).toEqual({ count: 0 });
  });

  it('creates two independent team children and never clones them on a replay', async () => {
    const f = fixture();
    const invocation = randomUUID();
    const jobs = [
      { targetAgentId: 'native-1', prompt: 'one' },
      { targetAgentId: 'native-2', prompt: 'two' },
    ];
    const result: any = await f
      .make()
      .invoke('spawn_subagent_team', invocation, jobs, f.scope, { leaderTargetAgentId: 'native-leader', leaderName: 'Coordinator' });
    expect(result.success).toBe(true);
    expect(result.results).toHaveLength(2);
    expect(new Set(result.results.map((member: any) => member.subagentId)).size).toBe(2);
    expect(f.created[0].parentConversationId).toBe('parent');
    expect(f.created.slice(1).every((child) => child.parentConversationId === f.created[0].id)).toBe(true);
    expect(result.leaderSubagentId).toBe(f.created[0].id);
    expect(result.durableReceipt).toBeUndefined();
    expect(
      await f.make().invoke('spawn_subagent_team', invocation, jobs, f.scope, { leaderTargetAgentId: 'native-leader', leaderName: 'Coordinator' }),
    ).toEqual(result);
    expect(f.created).toHaveLength(3);
    expect(f.calls).toHaveLength(2);
    expect(f.coordinated).toHaveLength(1);
  });

  it('persists failure receipts and child IDs without replaying a failed member', async () => {
    const f = fixture();
    f.fail('native-1');
    const invocation = randomUUID();
    const jobs = [{ targetAgentId: 'native-1', prompt: 'fail' }];
    const result: any = await f.make().invoke('spawn_subagent', invocation, jobs, f.scope);
    expect(result.success).toBe(false);
    expect(result.results[0].subagentId).toBe(f.created[0].id);
    expect(f.sqlite.query('SELECT state FROM acp_delegation_invocation').get()).toEqual({ state: 'failed' });
    expect(await f.make().invoke('spawn_subagent', invocation, jobs, f.scope)).toEqual(result);
    expect(f.calls).toHaveLength(1);
    expect(f.created).toHaveLength(1);
  });

  it('preserves failed coordinator member receipts and replays without repeating a team', async () => {
    const f = fixture();
    f.fail('native-1');
    const invocation = randomUUID();
    const jobs = [
      { targetAgentId: 'native-1', prompt: 'fail' },
      { targetAgentId: 'native-2', prompt: 'sibling' },
    ];
    const result: any = await f
      .make()
      .invoke('spawn_subagent_team', invocation, jobs, f.scope, { leaderTargetAgentId: 'native-leader', leaderName: 'Coordinator' });
    expect(result.success).toBe(false);
    expect(result.results).toHaveLength(2);
    expect(result.results.every((member: any) => f.children.has(member.subagentId))).toBe(true);
    const calls = f.calls.length;
    expect(
      await f.make().invoke('spawn_subagent_team', invocation, jobs, f.scope, { leaderTargetAgentId: 'native-leader', leaderName: 'Coordinator' }),
    ).toEqual(result);
    expect(f.created).toHaveLength(3);
    expect(f.calls).toHaveLength(calls);
  });

  it('refuses a child whose persisted ownership differs and reports no usable child ID', async () => {
    const f = fixture();
    f.creator.create = async (input: any) => ({
      id: input.subagentId,
      parentConversationId: 'unrelated-parent',
      projectId: 'project',
      targetId: input.targetAgentId,
    });
    const result: any = await f.make().invoke('spawn_subagent', randomUUID(), [{ targetAgentId: 'native-1', prompt: 'guard' }], f.scope);
    expect(result.success).toBe(false);
    expect(result.subagentId).toBeUndefined();
    expect(result.results[0].subagentId).toBeUndefined();
    expect(f.calls).toHaveLength(0);
  });

  it('joins cancelled children and refuses to replay an unknown running receipt', async () => {
    const f = fixture();
    f.wait();
    const controller = new AbortController();
    const scope = { ...f.scope, abortSignal: controller.signal };
    const invocation = randomUUID();
    const jobs = [{ targetAgentId: 'native-1', prompt: 'wait' }];
    const pending = f.make().invoke('spawn_subagent', invocation, jobs, scope);
    while (!f.calls.length) await Bun.sleep(1);
    controller.abort();
    await expect(pending).rejects.toThrow('ACP_DELEGATION_CANCELLED');
    const result: any = JSON.parse((f.sqlite.query('SELECT result FROM acp_delegation_invocation').get() as any).result);
    expect(result.success).toBe(false);
    expect(result.results[0].code).toBe('ACP_DELEGATION_CANCELLED');
    expect(f.sqlite.query('SELECT state FROM acp_delegation_invocation').get()).toEqual({ state: 'cancelled' });
    f.sqlite.run("UPDATE acp_delegation_invocation SET state='running'");
    expect(await f.make().invoke('spawn_subagent', invocation, jobs, f.scope)).toMatchObject({
      success: false,
      code: 'ACP_DELEGATION_RECONCILIATION_REQUIRED',
    });
    expect(f.calls).toHaveLength(1);
    expect(f.created).toHaveLength(1);
  });
});

it('retries an explicitly failed spawn using its original child and logical delivery operation', async () => {
  const f = fixture();
  const invocation = randomUUID();
  const jobs = [{ targetAgentId: 'native-1', prompt: 'same initial request' }];
  f.fail('native-1');
  expect(((await f.make().invoke('spawn_subagent', invocation, jobs, f.scope)) as any).success).toBe(false);
  f.fail(undefined as never);
  const recovered: any = await f.make().invoke('spawn_subagent', invocation, jobs, f.scope, undefined, true);
  expect(recovered.success).toBe(true);
  expect(f.created).toHaveLength(1);
  expect(f.calls).toHaveLength(2);
  expect(f.calls[0].operationId).toBe(`${f.created[0].id}:initial`);
  expect(f.calls[1].operationId).toBe(f.calls[0].operationId);
  expect(f.calls[1].retryFailed).toBe(true);
  const row = f.sqlite.query('SELECT state,attemptHistory FROM acp_delegation_invocation').get() as any;
  expect(row.state).toBe('completed');
  expect(JSON.parse(row.attemptHistory)).toHaveLength(1);
  expect(JSON.parse(row.attemptHistory)[0].state).toBe('failed');
});
