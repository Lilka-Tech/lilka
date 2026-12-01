import { NormalizedTeamStore } from '@/server/lilka/messages/domain/services/normalized-team-store';
import { contextSourceBudget } from '@/server/shared/helpers/http/stream-resource-budget';
import 'reflect-metadata';
import { afterEach, describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import type { DataSource } from 'typeorm';
import { ToolCallPermissionEntity } from '@/server/lilka/agents/capabilities/domain/entities/tool-call-permission.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { AiContract } from '@/server/lilka/messages/domain/contracts/ai.contract';
import { SubagentMessageDispatcherContract } from '@/server/lilka/messages/domain/contracts/subagent-message-dispatcher.contract';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { AcpTeamCoordinatorService, type AcpTeamPlan } from '@/server/lilka/messages/domain/services/acp-team-coordinator.service';
import { PersistedSubagentService } from '@/server/lilka/messages/domain/services/persisted-subagent.service';
import { SubagentDeliveryService } from '@/server/lilka/messages/domain/services/subagent-delivery.service';
import { MessagesRepositoryAdapter } from '@/server/lilka/messages/outbound/adapters/messages.repository.adapter';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import type { UUID } from '@/server/shared/types/uuid';
import { createLilkaSqliteDataSource } from '../../../../shared/lilka-sqlite-test-db';

const databases: DataSource[] = [];
afterEach(async () => {
  for (const db of databases.splice(0)) if (db.isInitialized) await db.destroy();
});
const logger = { info() {}, debug() {}, warn() {}, error() {} } as never;
async function fixture() {
  const db = await createLilkaSqliteDataSource().initialize();
  databases.push(db);
  const account = randomUUID() as UUID;
  const settings = { getOrCreateDefault: async () => ({ id: account, activeAccountId: account }) } as never;
  const messages = new MessagesRepositoryAdapter(db.getRepository(MessageEntity), logger);
  const children = new PersistedSubagentService(db, settings, messages);
  const deliveries = new SubagentDeliveryService(db, settings);
  const project = await db.getRepository(ProjectEntity).save({ name: 'Team coordinator fixture', ownerId: account });
  const provider = await db.getRepository(ProviderEntity).save({ name: 'fixture', baseUrl: 'http://127.0.0.1:1' });
  const model = await db.getRepository(ModelEntity).save({ name: 'leader-model', provider, supportsTools: true, supportsStreaming: true });
  const agent = (name: string) =>
    db
      .getRepository(AgentEntity)
      .save({ name, scopeProjectId: project.id, scopeType: 'project' as never, model, executionSequence: [{ type: 'model', id: model.id }] });
  const caller = await agent('Caller');
  const leader = await agent('Leader target');
  const workers = await Promise.all([agent('Worker one'), agent('Worker two')]);
  const root = await db
    .getRepository(ConversationEntity)
    .save({ title: 'Root', kind: 'agent' as never, surface: 'chat' as never, targetId: caller.id, projectId: project.id as UUID });
  const grant = (source: AgentEntity, target: AgentEntity) =>
    db.getRepository(ToolCallPermissionEntity).save({ agentId: source.id, kind: 'advisor' as never, advisorAgentId: target.id });
  await Promise.all([grant(caller, leader), ...workers.map((worker) => grant(caller, worker)), ...workers.map((worker) => grant(leader, worker))]);
  const plan: AcpTeamPlan = {
    version: 1,
    callerAgentId: caller.id,
    parentConversationId: root.id,
    leaderConversationId: randomUUID() as UUID,
    leaderTargetAgentId: leader.id,
    leaderName: 'Coordenador',
    objective: 'Delegate and synthesize',
    projectId: project.id as UUID,
    accountUserId: account,
    ancestorDeniedEngines: [{ kind: 'model', id: randomUUID() as UUID }],
    maxDepth: 3,
    leaderDepth: 1,
    workers: workers.map((worker, index) => ({
      targetAgentId: worker.id,
      subagentId: randomUUID() as UUID,
      name: `Especialista ${index + 1}`,
      prompt: `Task ${index}`,
    })),
  };
  const workerCalls: any[] = [];
  const leaderCalls: any[] = [];
  let inspectionRace = false;
  let proseOnly = false;
  let processing = false;
  let heldProcessing = false;
  let attemptOverride = false;
  let submitEarly = false;
  let submitConcurrent = false;
  let followupConcurrent = false;
  let failFollowup = false;
  let throwAfterSubmit = false;
  let resumedAfterSubmit = false;
  let repeatFollowup = false;
  let failBeforeSubmit = false;
  const pendingFinishes: Array<() => Promise<unknown>> = [];
  const effectiveAcp = new Set<string>();
  const dispatcher = {
    dispatch: async (input: any) => {
      const child = await db.getRepository(ConversationEntity).findOneByOrFail({ id: input.subagentId });
      const parent = await db.getRepository(ConversationEntity).findOneByOrFail({ id: input.callerConversationId });
      if (child.parentConversationId !== parent.id) throw new Error('NOT_A_DIRECT_CHILD');
      if (failFollowup && input.message === 'Follow-up') throw new Error('FOLLOWUP_FAILED');
      const claim = input.operationId ? await deliveries.claimOperation({ ...input, operationId: input.operationId }) : undefined;
      if (claim && !['execute', 'retry'].includes(claim.mode)) return deliveries.inspect({ ...input, receiptId: claim.receiptId });
      workerCalls.push(input);
      const runId = claim?.generationRunId ?? (randomUUID() as UUID);
      const conversationMessage = claim?.receipt?.conversationMessage ?? {
        sourceConversationId: parent.id,
        sourceConversationTitle: parent.title,
        targetConversationId: child.id,
        targetConversationTitle: child.title,
        message: input.message,
      };
      const user = claim?.receipt
        ? await messages.findById(claim.receipt.messageId as UUID)
        : await messages.createUserConversationMessage(child.id, [{ type: 'text', text: input.message }], account, runId);
      if (!claim?.receipt) await messages.updateMessage(user.id, { providerMetadata: { conversationMessage } });
      const receipt =
        claim?.receipt ??
        (await deliveries.accept({
          callerConversationId: parent.id,
          subagentId: child.id,
          messageId: user.id,
          generationRunId: runId,
          conversationMessage,
          accountUserId: account,
        }));
      input.receipt = receipt;
      await input.onAccepted?.(receipt);
      const finish = async () => {
        const text = `Result:${input.message}`;
        await messages.createAssistantConversationMessage(child.id, { text, streamParts: [], finishReason: 'stop' }, account, runId);
        input.finished = true;
        return deliveries.finish(receipt, { text });
      };
      if (processing) {
        if (heldProcessing) pendingFinishes.push(finish);
        else setTimeout(() => void finish(), 30);
        return receipt;
      }
      return finish();
    },
  };
  const ai = {
    generateStream: async function* (input: any) {
      leaderCalls.push(input);
      const tools = await input.childExecution.buildTools();
      expect(Object.keys(tools).sort()).toEqual(['inspect_subagent_delivery', 'message_subagent', 'spawn_subagent', 'submit_result']);
      if (proseOnly) return { text: 'I will delegate later', streamParts: [] };
      if (attemptOverride)
        await expect(tools.spawn_subagent.execute({ taskIndex: 0, prompt: 'Please perform generic analysis instead' }, {})).rejects.toThrow(
          'ACP_TEAM_TASK_OVERRIDE_FORBIDDEN',
        );
      if (submitEarly) await expect(tools.submit_result.execute({ result: 'Invented before any worker' }, {})).rejects.toThrow('ACP_TEAM_RESULTS_NOT_READY');
      let results: any[];
      if (!input.history.length) {
        const workerRuns = plan.workers.map((_worker, taskIndex) => tools.spawn_subagent.execute({ taskIndex }, {}));
        let concurrentSubmission: Promise<unknown> | undefined;
        let submittedWhileProcessing = false;
        if (submitConcurrent) {
          concurrentSubmission = tools.submit_result.execute({ result: 'Same-step proposal' }, {}).then((value: unknown) => {
            submittedWhileProcessing = workerCalls.some((call) => !call.finished);
            return value;
          });
        }
        results = await Promise.all(workerRuns);
        if (concurrentSubmission) {
          await concurrentSubmission;
          expect(submittedWhileProcessing).toBe(false);
        }
      } else {
        const calls = plan.workers.map((worker) => tools.message_subagent.execute({ subagentId: worker.subagentId, message: 'Follow-up' }, {}));
        if (followupConcurrent) {
          await expect(tools.message_subagent.execute({ subagentId: plan.workers[0].subagentId, message: 'Duplicate' }, {})).rejects.toThrow(
            'ACP_TEAM_WORKER_BUSY',
          );
          const submission = tools.submit_result.execute({ result: 'Follow-up same-step synthesis' }, {}).then((value: unknown) => {
            expect(workerCalls.filter((call) => call.message === 'Follow-up').every((call) => call.finished)).toBe(true);
            return value;
          });
          await expect(tools.message_subagent.execute({ subagentId: plan.workers[0].subagentId, message: 'During submission' }, {})).rejects.toThrow(
            'ACP_TEAM_ALREADY_SUBMITTED',
          );
          results = await Promise.all(calls);
          await submission;
          const count = workerCalls.length;
          await expect(tools.message_subagent.execute({ subagentId: plan.workers[0].subagentId, message: 'Too late' }, {})).rejects.toThrow(
            'ACP_TEAM_ALREADY_SUBMITTED',
          );
          await expect(tools.spawn_subagent.execute({ taskIndex: 0 }, {})).rejects.toThrow('ACP_TEAM_ALREADY_SUBMITTED');
          expect(workerCalls.length).toBe(count);
        } else results = await Promise.all(calls);
      }
      if (input.history.length && repeatFollowup) {
        const count = workerCalls.length;
        const repeated = await tools.message_subagent.execute({ subagentId: plan.workers[0].subagentId, message: 'Follow-up' }, {});
        expect(repeated.receiptId).toBe(results[0].receiptId);
        expect(workerCalls.length).toBe(count);
      }
      if (input.history.length && !failFollowup) {
        const oldReceipt = workerCalls.find((call) => call.message === plan.workers[0].prompt)?.receipt;
        if (oldReceipt) {
          await tools.inspect_subagent_delivery.execute({ subagentId: plan.workers[0].subagentId, receiptId: oldReceipt.receiptId }, {});
          const saved = (await new NormalizedTeamStore<any>(db).load(plan.leaderConversationId))!;
          expect(saved.workers[0].result.receiptId).toBe(results[0].receiptId);
          expect(saved.workers[0].result.text).toBe('Result:Follow-up');
          expect(saved.workers[0].state).toBe('completed');
        }
      }
      if (inspectionRace) {
        const worker = plan.workers[0];
        const receiptId = results[0].receiptId;
        const original = deliveries.inspect.bind(deliveries);
        const completed = await original({ callerConversationId: plan.leaderConversationId, subagentId: worker.subagentId, receiptId, accountUserId: account });
        let release!: () => void;
        const gate = new Promise<void>((resolve) => {
          release = resolve;
        });
        let inspections = 0;
        deliveries.inspect = (async () => {
          inspections++;
          if (inspections === 1) {
            await gate;
            return { ...completed, executionStatus: 'processing' };
          }
          return completed;
        }) as typeof deliveries.inspect;
        try {
          const stale = tools.inspect_subagent_delivery.execute({ subagentId: worker.subagentId, receiptId }, {});
          await new Promise((resolve) => setTimeout(resolve, 0));
          await tools.inspect_subagent_delivery.execute({ subagentId: worker.subagentId, receiptId }, {});
          release();
          await stale;
        } finally {
          deliveries.inspect = original;
        }
      }
      for (let index = 0; index < results.length; index++) {
        yield {
          type: 'tool-call',
          toolCallId: `worker-${index}`,
          toolName: input.history.length ? 'message_subagent' : 'spawn_subagent',
          input: { taskIndex: index },
        };
        yield {
          type: 'tool-result',
          toolCallId: `worker-${index}`,
          toolName: input.history.length ? 'message_subagent' : 'spawn_subagent',
          output: results[index],
        };
      }
      if (failBeforeSubmit) throw new Error('LEADER_PROVIDER_FAILED_BEFORE_SUBMIT');
      const text = `Leader synthesis: ${results.map((result) => result.text).join(' | ')}`;
      yield { type: 'tool-call', toolCallId: 'accepted-submit', toolName: 'submit_result', input: { result: text } };
      const submitted = await tools.submit_result.execute({ result: text }, {});
      yield { type: 'tool-result', toolCallId: 'accepted-submit', toolName: 'submit_result', output: submitted };
      if (throwAfterSubmit) {
        resumedAfterSubmit = true;
        throw new Error('ROUTER_TIMEOUT_AFTER_ACCEPTED_SUBMIT');
      }
      return { text, streamParts: [], finishReason: 'stop' };
    },
  };
  const agents = {
    queryAgentById: async (id: UUID) => {
      const stored = await db.getRepository(AgentEntity).findOneByOrFail({ id });
      return {
        ...stored,
        model,
        resolvedExecutionSequence: effectiveAcp.has(id) ? [{ type: 'acp', id: randomUUID(), entity: {} }] : [{ type: 'model', id: model.id, entity: model }],
      };
    },
  } as never;
  const moduleRef = { get: (token: unknown) => (token === AiContract ? ai : token === SubagentMessageDispatcherContract ? dispatcher : undefined) } as never;
  const coordinator = () => new AcpTeamCoordinatorService(db, moduleRef, settings, agents, messages, children, deliveries);
  return {
    setInspectionRace: () => {
      inspectionRace = true;
    },
    db,
    plan,
    account,
    root,
    caller,
    leader,
    model,
    provider,
    effectiveAcp,
    workers,
    workerCalls,
    leaderCalls,
    coordinator,
    setLeaderStream: (generate: any) => {
      ai.generateStream = generate;
    },
    dispatcher,
    deliveries,
    setFailBeforeSubmit: (value = true) => {
      failBeforeSubmit = value;
    },
    setRepeatFollowup: () => {
      repeatFollowup = true;
    },
    setThrowAfterSubmit: () => {
      throwAfterSubmit = true;
    },
    resumedAfterSubmit: () => resumedAfterSubmit,
    setFollowupConcurrent: () => {
      followupConcurrent = true;
    },
    setFailFollowup: () => {
      failFollowup = true;
    },
    setProseOnly: () => {
      proseOnly = true;
    },
    setProcessing: () => {
      processing = true;
    },
    setHeldProcessing: () => {
      processing = true;
      heldProcessing = true;
    },
    completePending: () => Promise.all(pendingFinishes.splice(0).map((finish) => finish())),
    setAttemptOverride: () => {
      attemptOverride = true;
    },
    setSubmitEarly: () => {
      submitEarly = true;
    },
    setSubmitConcurrent: () => {
      submitConcurrent = true;
    },
  };
}

describe('ACP durable team coordinator SQLite', () => {
  it('runs leader-controlled delegation and persists root → leader → named workers, then reloads the plan for follow-up', async () => {
    const f = await fixture();
    let accepted = false;
    const result = await f.coordinator().start({
      ...f.plan,
      generationRunId: randomUUID() as UUID,
      onAccepted: async (receipt) => {
        accepted = true;
        expect(f.leaderCalls).toHaveLength(0);
        expect(receipt.executionStatus).toBe('processing');
      },
    });
    expect(accepted).toBe(true);
    expect(result.success).toBe(true);
    expect(result.text).toBe('Leader synthesis: Result:Task 0 | Result:Task 1');
    expect(result.leaderSubagentId).toBe(f.plan.leaderConversationId);
    expect(result.executionStatus).toBe('completed');
    const sourceReceipt = await f.db.getRepository(MessageEntity).findOneByOrFail({ id: result.sourceMessageId as UUID });
    expect(sourceReceipt.streamParts?.[1]).toMatchObject({ type: 'tool-result', output: { durableReceipt: true } });
    expect((result as any).durableReceipt).toBeUndefined();
    const children = await f.db.getRepository(ConversationEntity).find({ where: { parentConversationId: f.root.id } });
    expect(children).toHaveLength(1);
    expect(children[0].title).toBe('Coordenador');
    const workers = await f.db.getRepository(ConversationEntity).find({ where: { parentConversationId: children[0].id } });
    expect(workers.map((worker) => worker.title).sort()).toEqual(['Especialista 1', 'Especialista 2']);
    expect(f.workerCalls.every((input) => input.callerConversationId === children[0].id)).toBe(true);
    expect(f.leaderCalls[0].childExecution.ancestorDeniedEngines).toEqual(f.plan.ancestorDeniedEngines);
    expect(f.workerCalls[0].executionContext).toMatchObject({
      currentDepth: 2,
      maxDepth: 3,
      ancestorDeniedEngines: f.plan.ancestorDeniedEngines,
      parentAgentId: f.leader.id,
    });
    const continuation = f.coordinator();
    expect(await continuation.isTeamConversation(children[0].id)).toBe(true);
    const followup = await continuation.continueTeam({
      callerConversationId: f.root.id,
      subagentId: children[0].id,
      message: 'Ask the existing workers for a follow-up',
      accountUserId: f.account,
    });
    expect(followup.success).toBe(true);
    expect(followup.text).toContain('Result:Follow-up');
    expect(f.workerCalls).toHaveLength(4);
    await expect(
      continuation.continueTeam({
        callerConversationId: f.root.id,
        subagentId: children[0].id,
        message: 'New caller policy forbids this engine',
        accountUserId: f.account,
        executionContext: { currentDepth: 1, maxDepth: 3, ancestorDeniedEngines: [{ kind: 'model', id: f.model.id }] },
      }),
    ).rejects.toThrow('ancestor_engine_denied');
    expect(f.leaderCalls).toHaveLength(2);
    expect(await f.db.getRepository(ConversationEntity).count()).toBe(4);
    await expect(
      f.dispatcher.dispatch({ callerConversationId: f.root.id, subagentId: workers[0].id, message: 'Forbidden direct grandchild access' }),
    ).rejects.toThrow('NOT_A_DIRECT_CHILD');
    await expect(
      f.deliveries.inspect({
        callerConversationId: f.root.id,
        subagentId: result.results[0].subagentId as UUID,
        receiptId: result.results[0].receiptId as string,
        accountUserId: f.account,
      }),
    ).rejects.toThrow('SUBAGENT_DELIVERY_SCOPE_MISMATCH');
    await expect(continuation.continueTeam({ callerConversationId: workers[0].id, subagentId: children[0].id, message: 'Wrong owner' })).rejects.toThrow(
      'ACP_SUBAGENT_NOT_AUTHORIZED',
    );
    const history = await f.db
      .getRepository(MessageEntity)
      .find({ where: { conversationId: children[0].id, role: 'assistant' as never, contextExcluded: false } });
    expect(history).toHaveLength(2);
    expect(history[0].streamParts?.some((part) => part.type === 'tool-result')).toBe(true);
    expect(f.leaderCalls[1].history.every((message: MessageEntity) => !message.contextExcluded)).toBe(true);
  });

  it('requires grants from the root and from the leader before creating any child', async () => {
    const f = await fixture();
    await f.db.getRepository(ToolCallPermissionEntity).delete({ agentId: f.leader.id, advisorAgentId: f.workers[0].id });
    await expect(f.coordinator().start({ ...f.plan, generationRunId: randomUUID() as UUID })).rejects.toThrow('ACP_TEAM_LEADER_WORKER_NOT_GRANTED');
    expect(await f.db.getRepository(ConversationEntity).count()).toBe(1);
    expect(f.leaderCalls).toHaveLength(0);
    expect(f.workerCalls).toHaveLength(0);
  });

  it('rejects a granted model wrapper whose hydrated worker engine is ACP before creating any child', async () => {
    const f = await fixture();
    const wrapper = await f.db
      .getRepository(ModelEntity)
      .save({ name: 'ACP wrapper', provider: f.provider, supportsTools: true, executionSequence: [{ type: 'acp', id: randomUUID() as UUID }] });
    await f.db.getRepository(AgentEntity).update(f.workers[0].id, { executionSequence: [{ type: 'model', id: wrapper.id }] });
    f.effectiveAcp.add(f.workers[0].id);
    await expect(f.coordinator().start({ ...f.plan, generationRunId: randomUUID() as UUID })).rejects.toThrow('ACP_DELEGATION_TARGET_INVALID');
    expect(await f.db.getRepository(ConversationEntity).count()).toBe(1);
    expect(f.leaderCalls).toHaveLength(0);
    expect(f.workerCalls).toHaveLength(0);
  });

  it('preserves ancestor engine denials and refuses to launch a forbidden native leader or worker', async () => {
    const f = await fixture();
    await expect(
      f.coordinator().start({ ...f.plan, ancestorDeniedEngines: [{ kind: 'model', id: f.model.id }], generationRunId: randomUUID() as UUID }),
    ).rejects.toThrow('ancestor_engine_denied');
    expect(await f.db.getRepository(ConversationEntity).count()).toBe(1);
    expect(f.leaderCalls).toHaveLength(0);
    expect(f.workerCalls).toHaveLength(0);
  });

  it('does not replace delegation with synthetic aggregation when a leader only produces prose', async () => {
    const f = await fixture();
    f.setProseOnly();
    const result = await f.coordinator().start({ ...f.plan, generationRunId: randomUUID() as UUID });
    expect(result.success).toBe(false);
    expect(result.error).toBe('ACP_TEAM_WORKERS_NOT_COMPLETED');
    expect(result.executionStatus).toBe('failed');
    expect(f.workerCalls).toHaveLength(0);
    expect(await f.db.getRepository(ConversationEntity).count()).toBe(2);
  });

  it('waits for processing worker receipts before letting the leader synthesize', async () => {
    const f = await fixture();
    f.setProcessing();
    const result = await f.coordinator().start({ ...f.plan, generationRunId: randomUUID() as UUID });
    expect(result.success).toBe(true);
    expect(result.results.every((member) => member.executionStatus === 'completed')).toBe(true);
    expect(result.text).toContain('Result:Task 0');
  });
  it('keeps the declared initial worker prompts immutable even when the leader attempts an override', async () => {
    const f = await fixture();
    f.setAttemptOverride();
    const result = await f.coordinator().start({ ...f.plan, generationRunId: randomUUID() as UUID });
    expect(result.success).toBe(true);
    expect(f.workerCalls.map((call) => call.message).sort()).toEqual(f.plan.workers.map((worker) => worker.prompt).sort());
    expect(f.workerCalls).toHaveLength(2);
  });

  it('rejects synthesis before delegation and waits for concurrently requested workers before accepting submission', async () => {
    const f = await fixture();
    f.setSubmitEarly();
    f.setSubmitConcurrent();
    f.setProcessing();
    const result = await f.coordinator().start({ ...f.plan, generationRunId: randomUUID() as UUID });
    expect(result.success).toBe(true);
    expect(result.results.every((worker) => worker.executionStatus === 'completed')).toBe(true);
    expect(result.text).toBe('Leader synthesis: Result:Task 0 | Result:Task 1');
  });

  it('preserves real processing receipts when coordination reaches its wait budget', async () => {
    const f = await fixture();
    f.setHeldProcessing();
    const coordinator = f.coordinator();
    (coordinator as any).workerWaitMs = 0;
    const result = await coordinator.start({ ...f.plan, generationRunId: randomUUID() as UUID });
    expect(result.success).toBe(false);
    expect(
      result.results.every(
        (worker) =>
          worker.deliveryStatus === 'received' &&
          worker.executionStatus === 'processing' &&
          worker.coordinationError === 'ACP_TEAM_WORKER_PROCESSING_TIMEOUT' &&
          !worker.error,
      ),
    ).toBe(true);
    const saved = (await new NormalizedTeamStore<any>(f.db).load(f.plan.leaderConversationId))!;
    expect(saved.workers.every((worker: any) => worker.state === 'running')).toBe(true);
    expect(f.workerCalls.every((call) => !call.abortSignal.aborted)).toBe(true);
    await f.completePending();
    for (const worker of result.results) {
      expect(
        (
          await f.deliveries.inspect({
            callerConversationId: f.plan.leaderConversationId,
            subagentId: worker.subagentId as UUID,
            receiptId: worker.receiptId as string,
            accountUserId: f.account,
          })
        ).executionStatus,
      ).toBe('completed');
    }
  });
});

it('follow-up and same-step submission wait for fresh receipts and reject duplicate work and post-submit mutations', async () => {
  const f = await fixture();
  try {
    expect((await f.coordinator().start({ ...f.plan, generationRunId: randomUUID() as UUID })).success).toBe(true);
    f.setProcessing();
    f.setFollowupConcurrent();
    const result = await f
      .coordinator()
      .continueTeam({ callerConversationId: f.root.id, subagentId: f.plan.leaderConversationId, message: 'Continue', accountUserId: f.account });
    expect(result.success).toBe(true);
    expect(f.workerCalls.filter((call) => call.message === 'Follow-up')).toHaveLength(2);
  } finally {
    await f.db.destroy();
  }
});

it('failed follow-up replaces old completed results and cannot synthesize success', async () => {
  const f = await fixture();
  try {
    expect((await f.coordinator().start({ ...f.plan, generationRunId: randomUUID() as UUID })).success).toBe(true);
    f.setFailFollowup();
    const result = await f
      .coordinator()
      .continueTeam({ callerConversationId: f.root.id, subagentId: f.plan.leaderConversationId, message: 'Continue', accountUserId: f.account });
    expect(result.success).toBe(false);
    expect(result.results.every((worker: any) => worker.success === false && worker.error === 'FOLLOWUP_FAILED')).toBe(true);
  } finally {
    await f.db.destroy();
  }
});

it('finishes accepted synthesis without requesting the next provider step and persists its tool receipt', async () => {
  const f = await fixture();
  try {
    f.setThrowAfterSubmit();
    const result = await f.coordinator().start({ ...f.plan, generationRunId: randomUUID() as UUID });
    expect(result.success).toBe(true);
    expect(result.executionStatus).toBe('completed');
    expect(f.resumedAfterSubmit()).toBe(false);
    expect(f.leaderCalls[0].childExecution.stopAfterAcceptedSubmit).toBe(true);
    const messages = await f.db.getRepository(MessageEntity).findBy({ conversationId: f.plan.leaderConversationId });
    const assistant = messages.find((message) => message.streamParts?.some((part: any) => part.toolName === 'submit_result' && part.type === 'tool-result'));
    expect(assistant?.streamParts).toContainEqual(expect.objectContaining({ type: 'tool-result', toolName: 'submit_result', output: { accepted: true } }));
    expect(assistant?.content).toBe(result.text);
  } finally {
    await f.db.destroy();
  }
});

it('deduplicates repeated worker sends within one leader turn while allowing identical new-turn messages', async () => {
  const f = await fixture();
  try {
    expect((await f.coordinator().start({ ...f.plan, generationRunId: randomUUID() as UUID })).success).toBe(true);
    f.setRepeatFollowup();
    for (let turn = 0; turn < 2; turn++) {
      const result = await f.coordinator().continueTeam({
        callerConversationId: f.root.id,
        subagentId: f.plan.leaderConversationId,
        message: 'Same intentional root follow-up',
        accountUserId: f.account,
      });
      expect(result.success).toBe(true);
      expect(f.workerCalls).toHaveLength(4 + turn * 2);
    }
    expect(await f.db.getRepository(MessageEntity).count({ where: { conversationId: f.plan.workers[0].subagentId, role: 'user' as never } })).toBe(3);
  } finally {
    await f.db.destroy();
  }
});

it('recovers failed leader synthesis with its original USER and completed worker receipts', async () => {
  const f = await fixture();
  try {
    f.setFailBeforeSubmit();
    const first = await f.coordinator().start({ ...f.plan, generationRunId: randomUUID() as UUID });
    expect(first.executionStatus).toBe('failed');
    expect(f.workerCalls).toHaveLength(2);
    const claim = await f.deliveries.claimOperation({
      callerConversationId: f.root.id,
      subagentId: f.plan.leaderConversationId,
      accountUserId: f.account,
      operationId: `${f.plan.leaderConversationId}:initial`,
      message: f.plan.objective,
      retryFailed: true,
      scopedCoordinator: true,
    });
    expect(claim.mode).toBe('retry');
    f.setFailBeforeSubmit(false);
    const recovered = await f.coordinator().continueTeam({
      callerConversationId: f.root.id,
      subagentId: f.plan.leaderConversationId,
      accountUserId: f.account,
      message: f.plan.objective,
      generationRunId: claim.generationRunId,
      resumedReceipt: claim.receipt,
    });
    expect(recovered.success).toBe(true);
    expect(recovered.attempt).toBe(2);
    expect(recovered.attemptHistory).toHaveLength(1);
    expect(recovered.messageId).toBe(first.messageId);
    expect(recovered.sourceMessageId).toBe(first.sourceMessageId);
    expect(recovered.receiptId).toBe(first.receiptId);
    expect(f.workerCalls).toHaveLength(2);
    expect(await f.db.getRepository(MessageEntity).count({ where: { conversationId: f.plan.leaderConversationId, role: 'user' as never } })).toBe(1);
    expect(await f.db.getRepository(MessageEntity).count({ where: { conversationId: f.root.id } })).toBe(1);
  } finally {
    await f.db.destroy();
  }
});

it('SC17 revoking a worker grant between turns blocks the next action before worker dispatch', async () => {
  const f = await fixture();
  try {
    expect((await f.coordinator().start({ ...f.plan, generationRunId: randomUUID() as UUID })).success).toBe(true);
    const calls = f.workerCalls.length;
    await f.db.getRepository(ToolCallPermissionEntity).delete({ agentId: f.leader.id, advisorAgentId: f.workers[0].id });
    await expect(
      f.coordinator().continueTeam({
        callerConversationId: f.root.id,
        subagentId: f.plan.leaderConversationId,
        message: 'must reject revoked worker',
        accountUserId: f.account,
      }),
    ).rejects.toThrow('ACP_TEAM_LEADER_WORKER_NOT_GRANTED');
    expect(f.workerCalls.length).toBe(calls);
  } finally {
    await f.db.destroy();
  }
});

it('SC16 concurrent receipt inspection cannot regress completed worker to stale processing', async () => {
  const f = await fixture();
  try {
    f.setInspectionRace();
    const result = await f.coordinator().start({ ...f.plan, generationRunId: randomUUID() as UUID });
    expect(result.success).toBe(true);
    const worker = await new NormalizedTeamStore<any>(f.db).loadWorker(f.plan.leaderConversationId, 0);
    expect(worker.state).toBe('completed');
    expect(worker.result.executionStatus).toBe('completed');
  } finally {
    await f.db.destroy();
  }
});

it('holds leader context until actual provider return settles after receiver throws, including cleanup rejection', async () => {
  const f = await fixture(),
    baseline = contextSourceBudget.snapshot().usedBytes;
  await f.db.getRepository(ConversationEntity).save({
    id: f.plan.leaderConversationId,
    parentConversationId: f.root.id,
    targetId: f.leader.id,
    projectId: f.plan.projectId,
    title: 'Coordenador',
    kind: 'agent',
    surface: 'chat',
  } as never);
  const messages = new MessagesRepositoryAdapter(f.db.getRepository(MessageEntity), logger);
  await messages.createUserConversationMessage(f.plan.leaderConversationId, [{ type: 'text', text: 'owned leader history' }], f.account);
  let release!: () => void, entered!: () => void;
  const held = new Promise<void>((resolve) => {
      release = resolve;
    }),
    cleanupEntered = new Promise<void>((resolve) => {
      entered = resolve;
    });
  f.setLeaderStream(async function* () {
    try {
      yield { type: 'text-delta', text: 'leader prefix' };
    } finally {
      entered();
      await held;
      // biome-ignore lint/correctness/noUnsafeFinally: fixture must fail cleanup after signalling entry.
      throw Error('provider-cleanup-failed');
    }
  });
  const operation = f.coordinator().start({
    ...f.plan,
    generationRunId: randomUUID() as UUID,
    emit: (chunk) => {
      if (chunk.type === 'subagent-text-delta') throw Error('receiver-capacity');
    },
  });
  try {
    await Promise.race([cleanupEntered, new Promise((_, reject) => setTimeout(() => reject(Error('PROVIDER_RETURN_NOT_CALLED')), 2000))]);
    expect(contextSourceBudget.snapshot().usedBytes).toBeGreaterThan(baseline);
    release();
    const result = await operation;
    expect(result.success).toBe(false);
    expect(result.error).toBe('receiver-capacity');
    expect(contextSourceBudget.snapshot().usedBytes).toBe(baseline);
  } finally {
    release();
    await operation.catch(() => undefined);
  }
});
