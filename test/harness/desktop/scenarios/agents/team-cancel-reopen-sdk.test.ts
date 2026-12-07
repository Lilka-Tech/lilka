import 'reflect-metadata';
import { afterEach, expect, test } from 'bun:test';
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { DataSource } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { admittedLanguageModel, ExecutionAdmission } from '@/server/lilka/messages/domain/services/execution-admission';
import { PersistedSubagentService } from '@/server/lilka/messages/domain/services/persisted-subagent.service';
import { SubagentDeliveryService } from '@/server/lilka/messages/domain/services/subagent-delivery.service';
import { SubagentDialogueCoordinator } from '@/server/lilka/messages/domain/services/subagent-dialogue-coordinator.service';
import { ExecutionJournalService } from '@/server/lilka/messages/journal/application/services/execution-journal.service';
import { ExecutionTraceService } from '@/server/lilka/messages/journal/application/services/execution-trace.service';
import { JournalPartBuffer } from '@/server/lilka/messages/journal/application/services/journal-part-buffer';
import { ExecutionModelCallEntity } from '@/server/lilka/messages/journal/domain/entities/execution-model-call.entity';
import { ExecutionTraceEntity } from '@/server/lilka/messages/journal/domain/entities/execution-trace.entity';
import { ResponsePartBatchEntity } from '@/server/lilka/messages/journal/domain/entities/response-part-batch.entity';
import { TraceEventEntity } from '@/server/lilka/messages/journal/domain/entities/trace-event.entity';
import { TraceRedactionService } from '@/server/lilka/messages/journal/domain/services/trace-redaction.service';
import { MessagesRepositoryAdapter } from '@/server/lilka/messages/outbound/adapters/messages.repository.adapter';
import { SubagentExecutorAdapter } from '@/server/lilka/messages/outbound/adapters/subagent-executor.adapter';
import { AiStreamMapper } from '@/server/lilka/messages/outbound/mappers/ai-stream.mapper';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { ToolDiscoveryService } from '@/server/lilka/tools/domain/services/tool-discovery.service';
import { DiscoveryToolSetBuilder } from '@/server/lilka/tools/outbound/adapters/discovery-tool-set.builder';
import { journalStreamBudget } from '@/server/shared/helpers/http/stream-resource-budget';
import { CustomOpenAiCompatibleProviderFactory } from '@/server/shared/modules/ai/custom-openai.port';
import { LILKA_SQLITE_ENTITIES } from '../../../../shared/lilka-sqlite-test-db';
import { startModelFixture } from '../../fixtures/model-http';
import { messageText } from '../quality-smoke.mjs';

const logger: any = { info() {}, debug() {}, warn() {}, error() {}, setContext() {} };
const PREFIX = 'TEAM_CANCEL_CONFIRMED_PREFIX';
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function fixture() {
  if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw Error('H01_REQUIRED');
  const filename = path.join(process.env.LILKA_DATA_DIR, `team-cancel-${randomUUID()}.sqlite`);
  const open = () => new DataSource({ type: 'sqlite', database: filename, entities: [LILKA_SQLITE_ENTITIES], synchronize: true }).initialize();
  const db = await open(),
    account = randomUUID() as any,
    settings: any = { getOrCreateDefault: async () => ({ id: account, activeAccountId: account }) };
  const project = await db.getRepository(ProjectEntity).save({ name: 'Synthetic cancel team', ownerId: account });
  const provider = await db.getRepository(ProviderEntity).save({ name: 'fixture', baseUrl: 'http://127.0.0.1:1' });
  const model = await db.getRepository(ModelEntity).save({ name: 'fixture-worker', providerId: provider.id, supportsTools: true, supportsStreaming: true });
  const agent = await db
    .getRepository(AgentEntity)
    .save({ name: 'Fixture parent', type: 'internal', scopeType: 'project', scopeProjectId: project.id, model } as any);
  const parent = await db
    .getRepository(ConversationEntity)
    .save({ title: 'Fixture parent', kind: 'agent', surface: 'chat', projectId: project.id, targetId: agent.id } as any);
  const messages = new MessagesRepositoryAdapter(db.getRepository(MessageEntity), logger),
    deliveries = new SubagentDeliveryService(db, settings),
    persisted = new PersistedSubagentService(db, settings, messages, deliveries);
  const handle = async (title: string) =>
    persisted.beginInline({
      parentConversationId: parent.id,
      parentAgent: agent,
      model,
      prompt: title,
      systemPrompt: 'Synthetic fixture only',
      accountUserId: account,
      title,
    });
  return { db, open, parent, project, model, agent, account, settings, deliveries, persisted, handle };
}
function journalFor(db: DataSource) {
  const redaction = new TraceRedactionService(),
    absent: any = { findOne: async () => null, find: async () => [], findBy: async () => [], update: async () => undefined };
  const traces = new ExecutionTraceService(
    logger,
    db.getRepository(ExecutionTraceEntity),
    db.getRepository(TraceEventEntity),
    absent,
    absent,
    absent,
    absent,
    redaction,
    undefined,
    db,
  );
  return new ExecutionJournalService(db.getRepository(ExecutionModelCallEntity), db.getRepository(ResponsePartBatchEntity), traces, redaction, db);
}
async function run(reopen: boolean) {
  // This integration composes real seams; GenerateConversationUseCase/executeTeamStream
  // and their automatic journal/canonical handover are covered by packaged campaigns.
  const f = await fixture();
  let db = f.db;
  const controller = new AbortController(),
    coordinator = newCoordinator(db),
    admission = new ExecutionAdmission({ desktop: 2, team: 2, provider: 2, queued: 8 });
  const endpoint = await startModelFixture({
    scenario: {
      id: 'two-real-sdk-workers',
      dispatch: 'matched',
      turns: [
        ...(!reopen
          ? [
              {
                id: 'streaming-worker',
                match: { model: 'fixture-A' },
                expect: { model: 'fixture-A', lastUserMessage: 'A', stream: true },
                expectedOutcome: 'cancelled',
                chunks: [{ text: PREFIX }, { barrier: 'active-stream-held' }, { text: 'FORBIDDEN_TAIL' }],
              },
            ]
          : []),
        {
          id: 'question-worker',
          match: { model: 'fixture-B' },
          expect: { model: 'fixture-B', lastUserMessage: 'B', stream: true },
          chunks: [
            {
              toolCall: {
                index: 0,
                id: 'actual-ask',
                name: 'execute_tool',
                arguments: JSON.stringify({ name: 'ask_parent', args: { question: 'NEEDED_QUESTION', context: 'SOURCE_B' } }),
              },
            },
          ],
          finishReason: 'tool_calls',
        },
      ],
    } as any,
  });
  const works: Promise<any>[] = [];
  let pending: any;
  let buffer: JournalPartBuffer | undefined;
  try {
    const a = reopen ? null : await f.handle('A'),
      b = await f.handle('B'),
      adapter = new SubagentExecutorAdapter(logger, {} as any, {} as any, {} as any, coordinator),
      mapper = new AiStreamMapper(logger),
      factory = new CustomOpenAiCompatibleProviderFactory();
    const model = async (name: string) =>
      admittedLanguageModel(
        (await factory.create({ modelName: name, providerName: 'fixture', baseUrl: endpoint.baseUrl, apiKey: 'synthetic-only', authFields: [] })) as object,
        { team: f.parent.id, provider: 'fixture' },
        admission,
      ) as any;
    if (a) {
      const journal = journalFor(db),
        trace = await db.getRepository(ExecutionTraceEntity).save({
          generationRunId: a.generationRunId,
          conversationId: a.conversationId,
          projectId: f.project.id,
          kind: 'conversation',
          status: 'running',
          schemaVersion: 2,
        });
      const call = await journal.startModelCall({ executionId: trace.id, idempotencyKey: 'active-worker' });
      buffer = new JournalPartBuffer(journal, trace.id, call.id);
      const result = await mapper.buildStreamResult({
        model: await model('fixture-A'),
        settings: { maxRetries: 0, abortSignal: controller.signal } as any,
        tools: {},
        messages: [{ role: 'user', content: 'A' }],
        maxToolSteps: 1,
      });
      works.push(
        (async () => {
          const stream = (adapter as any).processStream(result, a.conversationId, 1, f.agent, f.model, {}, controller.signal);
          let text = '';
          try {
            for await (const event of stream)
              if (event.type === 'subagent-text-delta') {
                text += event.text;
                await buffer!.append({ type: 'text-delta', text: event.text });
                await buffer!.flush();
              }
          } catch (error) {
            if (!controller.signal.aborted) throw error;
          }
          return await f.persisted.finishInline(a, { text, cancelled: controller.signal.aborted });
        })(),
      );
    }
    const discovery = (adapter as any).buildSubagentDiscovery(f.agent, {}, {}, 1, undefined, undefined, controller.signal, {
      conversationId: b.conversationId,
      generationRunId: b.generationRunId,
      parentDialogueRunId: f.parent.id,
    });
    const tools = await new DiscoveryToolSetBuilder(logger, new ToolDiscoveryService(logger, {} as any, {} as any, {} as any), {} as any).build(
      ['ask_parent', 'submit_result'],
      [],
      { subagentDiscovery: discovery, abortSignal: controller.signal },
    );
    const result = await mapper.buildStreamResult({
      model: await model('fixture-B'),
      settings: { maxRetries: 0, abortSignal: controller.signal } as any,
      tools,
      messages: [{ role: 'user', content: 'B' }],
      maxToolSteps: 8,
    });
    works.push(
      (async () => {
        let text = '';
        try {
          const stream = (adapter as any).processStream(result, b.conversationId, 1, f.agent, f.model, {}, controller.signal);
          let item = await stream.next();
          while (!item.done) {
            if (item.value.type === 'subagent-text-delta') text += item.value.text;
            item = await stream.next();
          }
        } catch (error) {
          if (!controller.signal.aborted) throw error;
        }
        if (!reopen) return await f.persisted.finishInline(b, { text, cancelled: controller.signal.aborted });
      })(),
    );
    pending = await coordinator.waitForNext(f.parent.id, AbortSignal.timeout(5000));
    expect(pending.question).toBe('NEEDED_QUESTION');
    expect(pending.subagentId).toBe(b.conversationId);
    await coordinator.flushDialogue(f.parent.id);
    if (reopen) {
      // Actual pending record came from SDK execute_tool. Database reconnect is NOT process/UI restart.
      const original = await db.query('SELECT questionId,payload,outcome FROM subagent_dialogue_record WHERE runId=?', [f.parent.id]);
      expect(original).toHaveLength(1);
      expect(original[0].outcome).toBeNull();
      await db.destroy();
      db = await f.db.initialize();
      const recovered = newCoordinator(db),
        records = await recovered.readDurableDialogue(f.parent.id);
      expect(records).toHaveLength(1);
      expect(records[0].question.questionId).toBe(pending.questionId);
      expect(records[0].question.context).toBe('SOURCE_B');
      expect(records[0].outcome).toEqual({ status: 'cancelled', reason: 'interrupted_restart' });
      expect(recovered.peekNext(f.parent.id)).toBeNull();
      await delay(1500);
      expect(endpoint.events.filter((e) => e.type === 'accepted').map((e) => e.turnId)).toEqual(['question-worker']);
      expect(admission.snapshot().running).toBe(0);
      expect(admission.snapshot().queued).toBe(0);
      // Abort the prior test owner only after asserting recovery, for teardown.
      controller.abort();
      await Promise.all(works);
      await coordinator.flushDialogue(f.parent.id);
    } else {
      await endpoint.waitForEvent((e) => e.type === 'barrier' && e.detail === 'active-stream-held', { timeoutMs: 5000 });
      expect(admission.snapshot().running).toBe(1);
      const rows = await db.query('SELECT body,digest FROM response_part_batch_entity');
      expect(rows.length).toBeGreaterThan(0);
      const text = rows
        .flatMap((row: any) => {
          expect(createHash('sha256').update(row.body).digest('hex')).toBe(row.digest);
          return JSON.parse(row.body);
        })
        .filter((part: any) => part.type === 'text-delta')
        .map((part: any) => part.payload.text)
        .join('');
      expect(text).toBe(PREFIX);
      controller.abort(new Error('SYNTHETIC_PARENT_CANCEL'));
      await Promise.all(works);
      await coordinator.flushDialogue(f.parent.id);
      await endpoint.waitForEvent((e) => e.type === 'cancelled' && e.turnId === 'streaming-worker', { timeoutMs: 5000 });
      const assistants = await db.getRepository(MessageEntity).find({ where: { role: 'assistant' as any, conversationId: a!.conversationId } });
      expect(assistants).toHaveLength(1);
      expect(messageText(assistants[0])).toBe(text);
      expect(assistants[0].lifecycleStatus).toBe('cancelled');
      for (const handle of [a!, b]) {
        const receipt = await f.deliveries.inspect({
          callerConversationId: f.parent.id,
          subagentId: handle.conversationId,
          accountUserId: f.account,
          receiptId: handle.receipt!.receiptId,
        });
        expect(receipt.executionStatus).toBe('cancelled');
      }
      expect((await coordinator.readDurableDialogue(f.parent.id))[0].outcome?.status).toBe('cancelled');
      await delay(1500);
      expect(endpoint.events.filter((e) => e.type === 'accepted')).toHaveLength(2);
      expect(admission.snapshot().running).toBe(0);
      expect(admission.snapshot().queued).toBe(0);
      endpoint.assertComplete();
    }
    expect(endpoint.events.some((e) => e.type === 'unexpected')).toBe(false);
    expect(journalStreamBudget.snapshot().usedBytes).toBe(0);
  } finally {
    controller.abort();
    buffer?.cancel();
    await Promise.allSettled(works);
    await endpoint.close();
    if (db.isInitialized) await db.destroy();
  }
}
test(
  'SC15 active streaming worker plus waiting_parent sibling cancellation closes upstream, persists exact prefix and cancelled receipts',
  () => run(false),
  15000,
);
test('SC21 SDK-created pending dialogue survives actual SQLite close/reopen as interrupted without redispatch (not process restart)', () => run(true), 15000);

const ownedCoordinators: SubagentDialogueCoordinator[] = [];
function newCoordinator(...args: ConstructorParameters<typeof SubagentDialogueCoordinator>) {
  const coordinator = new SubagentDialogueCoordinator(...args);
  ownedCoordinators.push(coordinator);
  return coordinator;
}
afterEach(async () => {
  await Promise.all(ownedCoordinators.splice(0).map((coordinator) => coordinator.onModuleDestroy()));
});
