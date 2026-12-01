import { ConversationOrphanPrefixRecoveryService } from '@/server/lilka/messages/domain/services/conversation-orphan-prefix-recovery.service';
import { InlineChildJournalAttempt, inlineAssistantId } from '@/server/lilka/messages/domain/services/inline-child-journal';
import { JournalTranscriptSourceService } from '@/server/lilka/messages/domain/services/journal-transcript-source.service';
import { recoverOrphanSubagentReceipts } from '@/server/lilka/messages/domain/services/subagent-receipt-recovery';
import { ExecutionJournalService } from '@/server/lilka/messages/journal/application/services/execution-journal.service';
import { ExecutionTraceService } from '@/server/lilka/messages/journal/application/services/execution-trace.service';
import { ContextCheckpointEntity } from '@/server/lilka/messages/journal/domain/entities/context-checkpoint.entity';
import { ContextSnapshotEntity } from '@/server/lilka/messages/journal/domain/entities/context-snapshot.entity';
import { ContextSnapshotBodyEntity } from '@/server/lilka/messages/journal/domain/entities/context-snapshot-body.entity';
import { ExecutionModelCallEntity } from '@/server/lilka/messages/journal/domain/entities/execution-model-call.entity';
import { ExecutionTraceEntity } from '@/server/lilka/messages/journal/domain/entities/execution-trace.entity';
import { ResponsePartBatchEntity } from '@/server/lilka/messages/journal/domain/entities/response-part-batch.entity';
import { TraceEventEntity } from '@/server/lilka/messages/journal/domain/entities/trace-event.entity';
import { TraceRedactionService } from '@/server/lilka/messages/journal/domain/services/trace-redaction.service';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { desktopStreamBudget } from '@/server/shared/helpers/http/stream-resource-budget';
import type { AssistantGenerationResult, MessageStreamChunk } from '@/server/shared/types/message-generation.type';
import 'reflect-metadata';
import { afterEach, describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import type { DataSource } from 'typeorm';
import { ToolCallPermissionEntity } from '@/server/lilka/agents/capabilities/domain/entities/tool-call-permission.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { PersistedSubagentService } from '@/server/lilka/messages/domain/services/persisted-subagent.service';
import { SubagentDeliveryService } from '@/server/lilka/messages/domain/services/subagent-delivery.service';
import { SubagentMessageDispatcherService } from '@/server/lilka/messages/domain/services/subagent-message-dispatcher.service';
import { MessagesRepositoryAdapter } from '@/server/lilka/messages/outbound/adapters/messages.repository.adapter';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { ToolEntity } from '@/server/lilka/tools/domain/entities/tool.entity';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { createLilkaSqliteDataSource } from '../../../../shared/lilka-sqlite-test-db';

const databases: DataSource[] = [];
afterEach(async () => {
  for (const db of databases.splice(0)) if (db.isInitialized) await db.destroy();
});
const logger = { info() {}, debug() {}, warn() {}, error() {} } as never;
async function fixture() {
  if (!process.env.LILKA_DATA_DIR) throw Error('H01_REQUIRED');
  const db = await createLilkaSqliteDataSource()
    .setOptions({ database: process.env.LILKA_DATA_DIR + '/inline-' + randomUUID() + '.sqlite' })
    .initialize();
  databases.push(db);
  const account = randomUUID() as UUID;
  let active = account;
  const settings = { getOrCreateDefault: async () => ({ id: account, activeAccountId: active }) } as never;
  const messages = new MessagesRepositoryAdapter(db.getRepository(MessageEntity), logger);
  const service = new PersistedSubagentService(db, settings, messages);
  const project = await db.getRepository(ProjectEntity).save({ name: 'Persisted subagent test', ownerId: account });
  const other = await db.getRepository(ProjectEntity).save({ name: 'Other project', ownerId: account });
  const provider = await db.getRepository(ProviderEntity).save({ name: 'fixture-native', baseUrl: 'http://127.0.0.1:1' });
  const model = await db
    .getRepository(ModelEntity)
    .save({ name: 'fixture-native-model', providerId: provider.id, supportsTools: true, supportsStreaming: true });
  const parentAgent = await db.getRepository(AgentEntity).save({
    name: 'Parent native agent',
    type: AgentType.INTERNAL,
    scopeType: AgentScopeType.PROJECT,
    scopeProjectId: project.id,
    systemPrompt: 'Original parent instructions',
    model,
    executionSequence: [{ type: 'model', id: model.id }],
    fallbackModelIds: [model.id],
    acpCommand: 'must-not-copy',
    acpEnv: '{"synthetic":"private"}',
  });
  const tool = await db
    .getRepository(ToolEntity)
    .save({ name: 'fixture_read', description: 'Synthetic permission', source: 'test', kind: 'builtin', parametersSchema: { type: 'object' } });
  parentAgent.toolCallPermissions = await db
    .getRepository(ToolCallPermissionEntity)
    .save([{ agentId: parentAgent.id, kind: ToolCallPermissionKind.TOOL, toolId: tool.id }]);
  const parent = await db
    .getRepository(ConversationEntity)
    .save({ title: 'Parent chat', kind: ConversationKind.AGENT, surface: ConversationSurface.CHAT, projectId: project.id as UUID, targetId: parentAgent.id });
  return {
    db,
    account,
    project,
    other,
    model,
    parentAgent,
    parent,
    messages,
    service,
    setPrincipal: (id: UUID) => {
      active = id;
    },
  };
}

function gate() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}
async function integrated() {
  const f = await fixture(),
    redaction = new TraceRedactionService();
  const traces = new ExecutionTraceService(
    logger,
    f.db.getRepository(ExecutionTraceEntity),
    f.db.getRepository(TraceEventEntity),
    f.db.getRepository(ContextSnapshotEntity),
    f.db.getRepository(ContextCheckpointEntity),
    f.db.getRepository(TaskEntity),
    f.db.getRepository(ProjectEntity),
    redaction,
    f.db.getRepository(ContextSnapshotBodyEntity),
    f.db,
  );
  const journal = new ExecutionJournalService(
    f.db.getRepository(ExecutionModelCallEntity),
    f.db.getRepository(ResponsePartBatchEntity),
    traces,
    redaction,
    f.db,
  );
  const settings = { getOrCreateDefault: async () => ({ id: f.account, activeAccountId: f.account }) } as never;
  const deliveries = new SubagentDeliveryService(f.db, settings),
    service = new PersistedSubagentService(f.db, settings, f.messages, deliveries, journal, traces, new JournalTranscriptSourceService(f.db, journal));
  const begin = () =>
    service.beginInline({
      parentConversationId: f.parent.id,
      parentAgent: f.parentAgent,
      model: f.model,
      prompt: 'task',
      systemPrompt: 'worker',
      accountUserId: f.account,
    });
  return { ...f, traces, journal, service, begin };
}
async function waitCommitted(f: Awaited<ReturnType<typeof integrated>>, executionId: string) {
  for (let n = 0; n < 100; n++) {
    const [row] = await f.db.query('SELECT COUNT(*) count FROM response_part_batch_entity WHERE executionId=?', [executionId]);
    if (row.count) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw Error('CHILD_PREFIX_NOT_COMMITTED');
}
it('journals two child identities before inference and cancels one with exactly committed own prefix, retaining the independent child', async () => {
  const baseline = desktopStreamBudget.snapshot().usedBytes,
    f = await integrated(),
    a = await f.begin(),
    b = await f.begin(),
    abort = new AbortController(),
    releaseB = gate();
  const attemptA = await InlineChildJournalAttempt.prepare(f.journal, f.traces, {
    projectId: f.project.id,
    conversationId: a.conversationId,
    generationRunId: a.generationRunId,
    modelId: f.model.id,
    signal: abort.signal,
  });
  const attemptB = await InlineChildJournalAttempt.prepare(f.journal, f.traces, {
    projectId: f.project.id,
    conversationId: b.conversationId,
    generationRunId: b.generationRunId,
    modelId: f.model.id,
  });
  const sourceA = async function* (): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown> {
    await attemptA.beforeDispatch();
    yield { type: 'text-delta', text: 'COMMITTED_A' };
    await new Promise<void>((_, reject) => abort.signal.addEventListener('abort', () => reject(abort.signal.reason), { once: true }));
    return { text: 'FORBIDDEN_A', streamParts: [] };
  };
  const sourceB = async function* (): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown> {
    await attemptB.beforeDispatch();
    yield { type: 'text-delta', text: 'COMMITTED_B' };
    await releaseB.promise;
    return { text: 'COMMITTED_B', streamParts: [] };
  };
  const consume = async (source: AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown>) => {
    for (;;) {
      const next = await source.next();
      if (next.done) return next.value;
    }
  };
  const runningA = consume(attemptA.track(sourceA())).catch((error) => error),
    runningB = consume(attemptB.track(sourceB()));
  await waitCommitted(f, attemptA.executionId);
  await waitCommitted(f, attemptB.executionId);
  abort.abort(Error('ACTUAL_ABORT'));
  await runningA;
  const result = await f.service.finishInline(a, { text: 'FORBIDDEN_PROVISIONAL', cancelled: true }, abort.signal.reason);
  expect(result.text).toBe('COMMITTED_A');
  expect(result.executionStatus).toBe('cancelled');
  const saved = await f.messages.findAssistantByGenerationRunId(a.generationRunId);
  expect(saved?.id).toBe(inlineAssistantId(a.generationRunId));
  expect(saved?.lifecycleStatus).toBe('cancelled');
  expect(saved?.content).toEqual('COMMITTED_A');
  const [other] = await f.db.query('SELECT status FROM execution_model_call_entity WHERE id=?', [attemptB.modelCallId]);
  expect(other.status).toBe('streaming');
  releaseB.release();
  await runningB;
  await f.service.finishInline(b, { text: 'COMMITTED_B' });
  const completed = await f.messages.findAssistantByGenerationRunId(b.generationRunId);
  expect(completed?.content).toEqual('COMMITTED_B');
  expect(completed?.completedAt).toBeInstanceOf(Date);
  expect(completed?.failedAt).toBeNull();
  expect(completed?.cancelledAt).toBeNull();
  expect((await f.db.query('SELECT status FROM execution_trace_entity WHERE id=?', [attemptB.executionId]))[0].status).toBe('completed');
  expect(desktopStreamBudget.snapshot().usedBytes).toBe(baseline);
});
it('boot recovers inline committed prefix without generation-run row, preserves identities and is idempotent on real connection reopen', async () => {
  const f = await integrated(),
    child = await f.begin();
  const attempt = await InlineChildJournalAttempt.prepare(f.journal, f.traces, {
    projectId: f.project.id,
    conversationId: child.conversationId,
    generationRunId: child.generationRunId,
    modelId: f.model.id,
  });
  await f.journal.markModelCallSent(attempt.modelCallId);
  await f.journal.appendPartBatch({
    executionId: attempt.executionId,
    modelCallId: attempt.modelCallId,
    parts: [{ partId: attempt.modelCallId + ':0', partIndex: 0, type: 'text-delta', occurredAt: new Date(), payload: { text: 'DURABLE_RESTART' } }],
  });
  expect(await f.db.query('SELECT id FROM conversation_generation_run_entity WHERE id=?', [child.generationRunId])).toHaveLength(0);
  await f.db.destroy();
  await f.db.initialize();
  const recovered = await recoverOrphanSubagentReceipts(f.db);
  expect(recovered.recovered).toBe(1);
  const [assistant] = await f.db.query("SELECT id,content,lifecycleStatus FROM message_entity WHERE conversationId=? AND role='assistant'", [
    child.conversationId,
  ]);
  expect(assistant.id).toBe(inlineAssistantId(child.generationRunId));
  expect(JSON.parse(assistant.content)).toBe('DURABLE_RESTART');
  expect(assistant.lifecycleStatus).toBe('failed');
  const [receipt] = await f.db.query('SELECT providerMetadata FROM message_entity WHERE id=?', [child.userMessageId]);
  expect(JSON.parse(receipt.providerMetadata).subagentDelivery).toMatchObject({ executionStatus: 'failed', error: 'runtime_restart', text: 'DURABLE_RESTART' });
  await f.db.destroy();
  await f.db.initialize();
  expect((await recoverOrphanSubagentReceipts(f.db)).recovered).toBe(0);
  expect(await f.db.query("SELECT id FROM message_entity WHERE conversationId=? AND role='assistant'", [child.conversationId])).toHaveLength(1);
});
it('fresh resumed logical calls share only their exact child trace and reject foreign ownership at recovery', async () => {
  const f = await integrated(),
    a = await f.begin(),
    b = await f.begin();
  const input = { projectId: f.project.id, conversationId: a.conversationId, generationRunId: a.generationRunId, modelId: f.model.id };
  const first = await InlineChildJournalAttempt.prepare(f.journal, f.traces, input),
    second = await InlineChildJournalAttempt.prepare(f.journal, f.traces, input);
  expect(first.executionId).toBe(second.executionId);
  expect(first.modelCallId).not.toBe(second.modelCallId);
  await expect(
    new ConversationOrphanPrefixRecoveryService(f.db).recoverInline({
      runId: a.generationRunId,
      conversationId: b.conversationId,
      principalId: f.account,
      projectId: f.project.id,
    }),
  ).rejects.toThrow('INLINE_ORPHAN_OWNER_MISMATCH');
  expect(
    await f.db.query("SELECT id FROM message_entity WHERE role='assistant' AND conversationId IN (?,?)", [a.conversationId, b.conversationId]),
  ).toHaveLength(0);
});

it('actual HTTP SDK cancellation preserves child committed prefix, one accepted request and no inference continuation', async () => {
  const { startModelFixture } = await import('../../../../harness/desktop/fixtures/model-http');
  const { CustomOpenAiCompatibleProviderFactory } = await import('@/server/shared/modules/ai/custom-openai.port');
  const { streamText } = await import('ai');
  const f = await integrated(),
    child = await f.begin(),
    abort = new AbortController();
  const fixture = await startModelFixture({
    scenario: {
      id: 'inline-journal-real-sdk',
      turns: [
        {
          id: 'child',
          expect: { model: 'fixture-model', lastUserMessage: 'task' },
          chunks: [{ text: 'SDK_CONFIRMED' }, { barrier: 'sdk-held' }, { text: 'FORBIDDEN' }],
          expectedOutcome: 'cancelled',
        },
      ],
    },
  });
  try {
    const model = await new CustomOpenAiCompatibleProviderFactory().create({
      modelName: 'fixture-model',
      providerName: 'fixture',
      baseUrl: fixture.baseUrl,
      apiKey: 'fixture-only',
      authFields: [],
    });
    const attempt = await InlineChildJournalAttempt.prepare(f.journal, f.traces, {
      projectId: f.project.id,
      conversationId: child.conversationId,
      generationRunId: child.generationRunId,
      modelId: f.model.id,
      signal: abort.signal,
    });
    async function* source(): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown> {
      await attempt.beforeDispatch();
      const response = streamText({ model, prompt: 'task', abortSignal: abort.signal });
      for await (const part of response.fullStream) {
        if (part.type === 'text-delta') yield { type: 'text-delta', text: part.text };
        if (part.type === 'error') throw part.error;
      }
      abort.signal.throwIfAborted();
      return { text: await response.text, streamParts: [] };
    }
    const consumed = (async () => {
      for await (const _ of attempt.track(source())) {
        /* actual stream consumer */
      }
    })().catch((error) => error);
    await fixture.waitForEvent((event) => event.type === 'barrier' && event.detail === 'sdk-held');
    await waitCommitted(f, attempt.executionId);
    abort.abort(Error('SDK_CANCEL'));
    await consumed;
    const result = await f.service.finishInline(child, { text: 'PROVISIONAL_MUST_NOT_PERSIST', cancelled: true }, abort.signal.reason);
    expect(result.text).toBe('SDK_CONFIRMED');
    await fixture.waitForEvent((event) => event.type === 'cancelled');
    fixture.assertComplete();
    expect(fixture.events.filter((event) => event.type === 'accepted')).toHaveLength(1);
    expect(fixture.events.some((event) => event.type === 'unexpected')).toBe(false);
  } finally {
    abort.abort();
    await fixture.close();
  }
});
it('ambiguous repeated terminal finish preserves one completed canonical assistant and its receipt', async () => {
  const f = await integrated(),
    child = await f.begin();
  const first = await f.service.finishInline(child, { text: 'ALREADY_COMPLETED' });
  expect(first.executionStatus).toBe('completed');
  const later = await f.service.finishInline(child, { text: 'FORBIDDEN_REPLACEMENT', cancelled: true }, Error('late cleanup failure'));
  expect(later.text).toBe('ALREADY_COMPLETED');
  expect(later.executionStatus).toBe('completed');
  expect(later.cancelled).toBe(false);
  expect(await f.db.query("SELECT id FROM message_entity WHERE conversationId=? AND role='assistant'", [child.conversationId])).toEqual([
    { id: inlineAssistantId(child.generationRunId) },
  ]);
});
it('cancel waits actual held child SQL commit before releasing credits and reconstructing the late committed prefix', async () => {
  const baseline = desktopStreamBudget.snapshot().usedBytes,
    f = await integrated(),
    child = await f.begin(),
    abort = new AbortController(),
    entered = gate(),
    releaseWrite = gate();
  const original = f.journal.appendPartBatch.bind(f.journal);
  f.journal.appendPartBatch = async (input) => {
    entered.release();
    await releaseWrite.promise;
    return original(input);
  };
  const attempt = await InlineChildJournalAttempt.prepare(f.journal, f.traces, {
    projectId: f.project.id,
    conversationId: child.conversationId,
    generationRunId: child.generationRunId,
    modelId: f.model.id,
    signal: abort.signal,
  });
  async function* source(): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown> {
    yield { type: 'text-delta', text: 'LATE_CONFIRMED' };
    await new Promise<void>((_, reject) => abort.signal.addEventListener('abort', () => reject(abort.signal.reason), { once: true }));
    return { text: 'FORBIDDEN', streamParts: [] };
  }
  let settled = false;
  const done = (async () => {
    for await (const _ of attempt.track(source())) {
    }
  })()
    .catch(() => {})
    .finally(() => {
      settled = true;
    });
  await entered.promise;
  abort.abort(Error('cancel-held-write'));
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(settled).toBe(false);
  expect(desktopStreamBudget.snapshot().usedBytes).toBeGreaterThan(baseline);
  releaseWrite.release();
  await done;
  const result = await f.service.finishInline(child, { text: 'PROVISIONAL', cancelled: true }, abort.signal.reason);
  expect(result.text).toBe('LATE_CONFIRMED');
  expect(desktopStreamBudget.snapshot().usedBytes).toBe(baseline);
});
it('default32MiB pressure rejects child journal append without hidden extra generator work or retained credit', async () => {
  const f = await integrated(),
    child = await f.begin(),
    baseline = desktopStreamBudget.snapshot().usedBytes;
  let produced = 0;
  const attempt = await InlineChildJournalAttempt.prepare(f.journal, f.traces, {
    projectId: f.project.id,
    conversationId: child.conversationId,
    generationRunId: child.generationRunId,
    modelId: f.model.id,
  });
  const release = desktopStreamBudget.reserve(desktopStreamBudget.maxBytes - baseline - 512);
  async function* source(): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown> {
    produced++;
    yield { type: 'text-delta', text: 'x'.repeat(2048) };
    produced++;
    return { text: 'FORBIDDEN', streamParts: [] };
  }
  let failure: unknown;
  try {
    for await (const _ of attempt.track(source())) {
    }
  } catch (error) {
    failure = error;
  } finally {
    release();
  }
  expect(failure).toBeInstanceOf(Error);
  expect(String(failure)).toContain('retained-byte budget exceeded');
  expect(produced).toBe(1);
  expect(await f.db.query('SELECT id FROM response_part_batch_entity WHERE executionId=?', [attempt.executionId])).toHaveLength(0);
  expect(desktopStreamBudget.snapshot().usedBytes).toBe(baseline);
});

it('global inline child uses a principal-bound nullable-project journal and rejects another principal during restart recovery', async () => {
  const f = await integrated();
  await f.db.getRepository(ConversationEntity).update(f.parent.id, { projectId: null });
  await f.db.getRepository(AgentEntity).update(f.parentAgent.id, { scopeType: AgentScopeType.GLOBAL, scopeProjectId: null });
  f.parentAgent.scopeType = AgentScopeType.GLOBAL;
  f.parentAgent.scopeProjectId = null;
  const child = await f.begin(),
    attempt = await InlineChildJournalAttempt.prepare(f.journal, f.traces, {
      projectId: null,
      principalId: f.account,
      conversationId: child.conversationId,
      generationRunId: child.generationRunId,
      modelId: f.model.id,
    });
  await f.journal.appendPartBatch({
    executionId: attempt.executionId,
    modelCallId: attempt.modelCallId,
    parts: [{ partId: attempt.modelCallId + ':0', partIndex: 0, type: 'text-delta', occurredAt: new Date(), payload: { text: 'GLOBAL_COMMITTED' } }],
  });
  const [trace] = await f.db.query('SELECT projectId,principalId FROM execution_trace_entity WHERE id=?', [attempt.executionId]);
  expect(trace).toEqual({ projectId: null, principalId: f.account });
  await expect(
    new ConversationOrphanPrefixRecoveryService(f.db).recoverInline({
      runId: child.generationRunId,
      conversationId: child.conversationId,
      principalId: randomUUID(),
      projectId: null,
    }),
  ).rejects.toThrow('INLINE_ORPHAN_OWNER_MISMATCH');
  await f.db.destroy();
  await f.db.initialize();
  expect((await recoverOrphanSubagentReceipts(f.db)).recovered).toBe(1);
  const [assistant] = await f.db.query("SELECT actorUserId,content FROM message_entity WHERE conversationId=? AND role='assistant'", [child.conversationId]);
  expect(assistant.actorUserId).toBe(f.account);
  expect(JSON.parse(assistant.content)).toBe('GLOBAL_COMMITTED');
});

it('unknown iterator return and explicit error EOF do not promote provisional text; approved ask/submit stop flushes its own attempt', async () => {
  const f = await integrated(),
    child = await f.begin(),
    input = { projectId: f.project.id, conversationId: child.conversationId, generationRunId: child.generationRunId, modelId: f.model.id };
  async function* source(error = false): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown> {
    yield { type: 'text-delta', text: 'PROVISIONAL' };
    return { text: 'PROVISIONAL', streamParts: [], finishReason: error ? 'error' : 'stop' };
  }
  const returned = await InlineChildJournalAttempt.prepare(f.journal, f.traces, input),
    iterator = returned.track(source());
  await iterator.next();
  await iterator.return({ text: '', streamParts: [] });
  expect(await f.db.query('SELECT id FROM response_part_batch_entity WHERE modelCallId=?', [returned.modelCallId])).toHaveLength(0);
  const errored = await InlineChildJournalAttempt.prepare(f.journal, f.traces, input);
  for await (const _ of errored.track(source(true))) {
  }
  expect(await f.db.query('SELECT id FROM response_part_batch_entity WHERE modelCallId=?', [errored.modelCallId])).toHaveLength(0);
  const approved = await InlineChildJournalAttempt.prepare(f.journal, f.traces, input),
    normal = approved.track(source());
  await normal.next();
  approved.markNormalStop();
  await normal.return({ text: '', streamParts: [] });
  expect(await f.db.query('SELECT id FROM response_part_batch_entity WHERE modelCallId=?', [approved.modelCallId])).toHaveLength(1);
  expect((await f.db.query('SELECT status FROM execution_model_call_entity WHERE id=?', [approved.modelCallId]))[0].status).toBe('completed');
});

it('inline completed 2000x4KiB tool transcript persists one pinned canonical reference and survives late cancellation unchanged', async () => {
  const before = desktopStreamBudget.snapshot().usedBytes,
    f = await integrated(),
    child = await f.begin();
  const attempt = await InlineChildJournalAttempt.prepare(f.journal, f.traces, {
    projectId: f.project.id,
    principalId: f.account,
    conversationId: child.conversationId,
    generationRunId: child.generationRunId,
    modelId: f.model.id,
  });
  async function* source(): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown> {
    await attempt.beforeDispatch();
    yield { type: 'text-delta', text: 'START_' };
    for (let i = 0; i < 2000; i++) yield { type: 'tool-result', toolCallId: `native-${i}`, toolName: 'native', output: `RESULT_${i}_`.padEnd(4096, 'x') };
    yield { type: 'text-delta', text: 'END' };
    return { text: 'START_END', streamParts: [] };
  }
  for await (const _ of attempt.track(source())) {
  }
  await f.service.finishInline(child, { text: 'START_END' });
  const saved = await f.messages.findAssistantByGenerationRunId(child.generationRunId);
  expect(saved?.id).toBe(inlineAssistantId(child.generationRunId));
  expect(saved?.lifecycleStatus).toBe('completed');
  expect(saved?.streamParts).toEqual([
    { type: 'journal-transcript-reference', version: 1, executionId: attempt.executionId, throughSequence: expect.any(Number), ownerKind: 'inline-child' },
  ]);
  const [stats] = await f.db.query('SELECT SUM(partCount) parts,SUM(canonicalByteLength) bytes FROM response_part_batch_entity WHERE executionId=?', [
    attempt.executionId,
  ]);
  expect(stats.parts).toBe(2002);
  expect(stats.bytes).toBeGreaterThan(8 * 1024 * 1024);
  const late = await f.service.finishInline(child, { text: 'FORBIDDEN', cancelled: true }, Error('latecancel'));
  expect(late.text).toBe('START_END');
  expect(late.error).toBeUndefined();
  expect(await f.db.query("SELECT id FROM message_entity WHERE generationRunId=? AND role='assistant'", [child.generationRunId])).toHaveLength(1);
  expect((await f.messages.findAssistantByGenerationRunId(child.generationRunId))?.streamParts).toEqual(saved?.streamParts);
  expect(desktopStreamBudget.snapshot().usedBytes).toBe(before);
});
