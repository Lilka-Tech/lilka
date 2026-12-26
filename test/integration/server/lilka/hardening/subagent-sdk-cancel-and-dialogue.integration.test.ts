import 'reflect-metadata';
import { afterEach, describe, expect, test } from 'bun:test';
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { jsonSchema, tool } from 'ai';
import { DataSource } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { admittedLanguageModel, ExecutionAdmission } from '@/server/lilka/messages/domain/services/execution-admission';
import { PersistedSubagentService } from '@/server/lilka/messages/domain/services/persisted-subagent.service';
import { SubagentDeliveryService } from '@/server/lilka/messages/domain/services/subagent-delivery.service';
import { SubagentDialogueCoordinator } from '@/server/lilka/messages/domain/services/subagent-dialogue-coordinator.service';
import { hasAcceptedDiscoverySubmission } from '@/server/lilka/messages/domain/services/task-control-tool-result';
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
import { dialogueResourceSnapshot, journalStreamBudget } from '@/server/shared/helpers/http/stream-resource-budget';
import { CustomOpenAiCompatibleProviderFactory } from '@/server/shared/modules/ai/custom-openai.port';
import { startModelFixture } from '../../../../fixtures/model-http';
import { LILKA_SQLITE_ENTITIES } from '../../../../shared/lilka-sqlite-test-db';

const logger: any = { info() {}, debug() {}, warn() {}, error() {}, setContext() {} };
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function messageText(message: { content: unknown }): string {
  let content = message.content;
  if (typeof content === 'string') {
    try {
      content = JSON.parse(content);
    } catch {
      return content;
    }
  }
  if (Array.isArray(content))
    return content
      .filter((part: any) => part.type === 'text')
      .map((part: any) => part.text ?? '')
      .join('');
  return typeof content === 'string' ? content : '';
}

const ownedCoordinators: SubagentDialogueCoordinator[] = [];
function newCoordinator(...args: ConstructorParameters<typeof SubagentDialogueCoordinator>) {
  const coordinator = new SubagentDialogueCoordinator(...args);
  ownedCoordinators.push(coordinator);
  return coordinator;
}
afterEach(async () => {
  await Promise.all(ownedCoordinators.splice(0).map((coordinator) => coordinator.onModuleDestroy()));
});

describe('Real SDK subagent team cancellation and reopen dialogue recovery', () => {
  const PREFIX = 'TEAM_CANCEL_CONFIRMED_PREFIX';

  async function teamFixture() {
    if (!process.env.LILKA_DATA_DIR) throw Error('LILKA_DATA_DIR_REQUIRED');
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

  async function runTeam(reopen: boolean) {
    const f = await teamFixture();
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
                  name: 'execute_tools',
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
      const tools = await new DiscoveryToolSetBuilder(
        logger,
        new ToolDiscoveryService(logger, { get: () => undefined } as any, { has: () => false } as any, {} as any),
        {} as any,
      ).build(['ask_parent', 'submit_result'], [], { subagentDiscovery: discovery, abortSignal: controller.signal });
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
        await delay(300);
        expect(endpoint.events.filter((e) => e.type === 'accepted').map((e) => e.turnId)).toEqual(['question-worker']);
        expect(admission.snapshot().running).toBe(0);
        expect(admission.snapshot().queued).toBe(0);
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
        await delay(300);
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
    'active streaming worker plus waiting_parent sibling cancellation closes upstream, persists exact prefix and cancelled receipts',
    () => runTeam(false),
    15000,
  );
  test('SDK-created pending dialogue survives actual SQLite close/reopen as interrupted without redispatch', () => runTeam(true), 15000);
});

describe('Real SDK discovery ask_parent, submit_result and storage quota fencing', () => {
  const leader = '10000000-0000-4000-8000-000000000001',
    child = '10000000-0000-4000-8000-000000000002';
  const call = (id: string, name: string, args: unknown) => ({ toolCall: { index: 0, id, name: 'execute_tools', arguments: JSON.stringify({ name, args }) } });

  async function runDialogue(cancel = false) {
    if (!process.env.LILKA_DATA_DIR) throw Error('LILKA_DATA_DIR_REQUIRED');
    const db = await new DataSource({
      type: 'sqlite',
      database: path.join(process.env.LILKA_DATA_DIR, `dialogue-sdk-${crypto.randomUUID()}.sqlite`),
      entities: [],
    }).initialize();
    const coordinator = newCoordinator(db),
      controller = new AbortController();
    let pending: any;
    const fixture = await startModelFixture({
      scenario: {
        id: 'actual-sdk-discovery-dialogue',
        dispatch: 'matched',
        turns: [
          {
            id: 'worker-asks',
            match: { model: 'fixture-child', lastUserMessage: 'SDK_TASK' },
            expect: { model: 'fixture-child', lastUserMessage: 'SDK_TASK', stream: true },
            chunks: [call('sdk-ask', 'ask_parent', { question: 'SDK_QUESTION', context: 'SDK_CONTEXT' })],
            finishReason: 'tool_calls',
          },
          ...(!cancel
            ? [
                {
                  id: 'parent-answer',
                  match: { model: 'fixture-parent', after: ['worker-asks'] },
                  expect: {
                    model: 'fixture-parent',
                    stream: true,
                    validate(request: any) {
                      if (request.messages.at(-1)?.content !== `SDK_PARENT_QUESTION:${pending.questionId}`) throw Error('SDK_PARENT_PROMPT_MISMATCH');
                    },
                  },
                  chunks: [{ text: 'SDK_ANSWER' }],
                },
                {
                  id: 'worker-submits',
                  match: { model: 'fixture-child', lastUserMessage: 'SDK_TASK', after: ['parent-answer'] },
                  expect: {
                    model: 'fixture-child',
                    lastUserMessage: 'SDK_TASK',
                    stream: true,
                    validate(request: any) {
                      const toolMsg = request.messages.findLast((message: any) => message.role === 'tool');
                      expect(toolMsg?.tool_call_id).toBe('sdk-ask');
                      expect(JSON.parse(toolMsg.content)).toEqual({
                        text: 'SDK_ANSWER',
                        dialogue: { questionId: pending.questionId, runId: leader, subagentId: child, status: 'answered' },
                      });
                    },
                  },
                  chunks: [call('sdk-submit', 'submit_result', { result: 'SDK_FINAL' })],
                  finishReason: 'tool_calls',
                },
              ]
            : []),
        ],
      } as any,
    });
    try {
      const adapter = new SubagentExecutorAdapter(logger, {} as any, {} as any, {} as any, coordinator);
      let teamSpawns = 0;
      (adapter as any).executeTeamStream = () => {
        teamSpawns++;
        throw Error('ASK_PARENT_MUST_NOT_SPAWN');
      };
      const discovery = (adapter as any).buildSubagentDiscovery({ id: 'agent' }, {}, {}, 1, undefined, undefined, controller.signal, {
        conversationId: child,
        generationRunId: 'worker-run',
        parentDialogueRunId: leader,
      });
      const service = new ToolDiscoveryService(logger, { get: () => undefined } as any, { has: () => false } as any, {} as any);
      const tools = await new DiscoveryToolSetBuilder(logger, service, {} as any).build(['ask_parent', 'submit_result'], [], {
        subagentDiscovery: discovery,
        abortSignal: controller.signal,
      });
      const admission = new ExecutionAdmission({ desktop: 1, team: 1, provider: 1, queued: 8 });
      const provider = new CustomOpenAiCompatibleProviderFactory();
      const model = async (name: string) =>
        admittedLanguageModel(
          (await provider.create({ modelName: name, providerName: 'fixture', baseUrl: fixture.baseUrl, apiKey: 'fixture-only', authFields: [] })) as object,
          { team: leader, provider: 'fixture' },
          admission,
        ) as any;
      const mapper = new AiStreamMapper(logger);
      const result = await mapper.buildStreamResult({
        model: await model('fixture-child'),
        settings: { maxRetries: 0, abortSignal: controller.signal } as any,
        tools,
        messages: [{ role: 'user', content: 'SDK_TASK' }],
        maxToolSteps: 8,
      });
      const work = (async () => {
        const stream = (adapter as any).processStream(result, child, 1, {}, {}, {});
        let next = await stream.next();
        while (!next.done) next = await stream.next();
        return next.value;
      })();
      pending = await coordinator.waitForNext(leader as any, AbortSignal.timeout(3000));
      expect(pending?.question).toBe('SDK_QUESTION');
      expect(pending.subagentId).toBe(child);
      const [stored] = await db.query('SELECT state,payload FROM subagent_dialogue_record WHERE questionId=?', [pending.questionId]);
      expect(stored.state).toBe('pending');
      expect(JSON.parse(stored.payload).runId).toBe(leader);
      if (cancel) {
        controller.abort(new Error('SDK_ABORT_WAITING_PARENT'));
        await work.catch(() => undefined);
        await coordinator.flushDialogue(leader as any);
        expect((await db.query('SELECT state FROM subagent_dialogue_record WHERE questionId=?', [pending.questionId]))[0].state).toBe('cancelled');
      } else {
        const answerStream = await mapper.buildStreamResult({
          model: await model('fixture-parent'),
          settings: { maxRetries: 0 },
          tools: {},
          messages: [{ role: 'user', content: `SDK_PARENT_QUESTION:${pending.questionId}` }],
          maxToolSteps: 1,
        });
        let answer = '';
        for await (const chunk of answerStream.fullStream) if (chunk.type === 'text-delta') answer += chunk.text;
        expect(answer).toBe('SDK_ANSWER');
        coordinator.submitAnswer(pending.questionId, answer);
        expect((await work).text).toBe('SDK_FINAL');
        await coordinator.flushDialogue(leader as any);
        expect((await db.query('SELECT state FROM subagent_dialogue_record WHERE questionId=?', [pending.questionId]))[0].state).toBe('answered');
      }
      expect(teamSpawns).toBe(0);
      fixture.assertComplete();
      expect(fixture.events.filter((event) => event.type === 'accepted').map((event) => event.turnId)).toEqual(
        cancel ? ['worker-asks'] : ['worker-asks', 'parent-answer', 'worker-submits'],
      );
      expect(admission.snapshot().running).toBe(0);
      expect(admission.snapshot().queued).toBe(0);
    } finally {
      controller.abort();
      await fixture.close();
      await db.destroy();
    }
  }

  test(
    'actual SDK discovery ask_parent cap1 returns exact provenance tool result and submit ACK ends without another model request',
    () => runDialogue(false),
    10000,
  );
  test('actual SDK cancellation while waiting_parent settles durable question without resume, answer request or extra team', () => runDialogue(true), 10000);

  test('submit stops only on exact discovery operation and correlated successful ACK', () => {
    const submitCall = { toolName: 'execute_tools', toolCallId: 'submit-1', input: { name: 'submit_result', args: { result: 'FINAL' } } };
    const valid = { toolName: 'execute_tools', toolCallId: 'submit-1', output: { accepted: true, result: 'FINAL' } };
    expect(hasAcceptedDiscoverySubmission({ steps: [{ toolCalls: [submitCall], toolResults: [valid] }] })).toBe(true);
    for (const result of [
      { ...valid, toolCallId: 'foreign' },
      { ...valid, toolName: 'foreign' },
      { ...valid, output: { accepted: false, result: 'FINAL' } },
      { ...valid, output: { accepted: true, result: '' } },
    ])
      expect(hasAcceptedDiscoverySubmission({ steps: [{ toolCalls: [submitCall], toolResults: [result] }] })).toBe(false);
    expect(hasAcceptedDiscoverySubmission({ steps: [{ toolCalls: [{ ...submitCall, input: { name: 'ask_parent' } }], toolResults: [valid] }] })).toBe(false);
  });

  test('actual SDK tool storage quota stops after one HTTP request and preserves the original error', async () => {
    const failure = new Error('SUBAGENT_DIALOGUE_STORAGE_QUOTA_EXCEEDED');
    const fixture = await startModelFixture({
      scenario: {
        id: 'sdk-quota-no-next-request',
        turns: [
          {
            id: 'quota-tool',
            expect: { model: 'fixture-quota', lastUserMessage: 'QUOTA_TASK', stream: true },
            chunks: [{ toolCall: { index: 0, id: 'quota-call', name: 'quota_tool', arguments: '{}' } }],
            finishReason: 'tool_calls',
          },
        ],
      },
    });
    try {
      const provider = new CustomOpenAiCompatibleProviderFactory();
      const mapper = new AiStreamMapper(logger);
      const result = await mapper.buildStreamResult({
        model: (await provider.create({
          modelName: 'fixture-quota',
          providerName: 'fixture',
          baseUrl: fixture.baseUrl,
          apiKey: 'fixture-only',
          authFields: [],
        })) as any,
        settings: { maxRetries: 0 },
        messages: [{ role: 'user', content: 'QUOTA_TASK' }],
        maxToolSteps: 8,
        tools: {
          quota_tool: tool({
            inputSchema: jsonSchema({ type: 'object', properties: {} }),
            execute: async () => {
              throw failure;
            },
          }),
        },
      });
      let observed: unknown;
      try {
        for await (const part of result.fullStream) if (part.type === 'error') observed = part.error;
      } catch (error) {
        observed = error;
      }
      expect(observed).toBe(failure);
      await delay(100);
      expect(fixture.events.filter((event) => event.type === 'accepted')).toHaveLength(1);
      expect(fixture.events.some((event) => event.type === 'unexpected')).toBe(false);
      fixture.assertComplete();
    } finally {
      await fixture.close();
    }
  });

  test('actual SDK real SQLite dialogue quota rolls back and stops without a second inference', async () => {
    if (!process.env.LILKA_DATA_DIR) throw Error('LILKA_DATA_DIR_REQUIRED');
    const db = await new DataSource({
      type: 'sqlite',
      database: path.join(process.env.LILKA_DATA_DIR, `sdk-real-quota-${crypto.randomUUID()}.sqlite`),
      entities: [],
    }).initialize();
    const coordinator = newCoordinator(db);
    const runId = crypto.randomUUID() as any;
    const fixture = await startModelFixture({
      scenario: {
        id: 'real-sql-quota-one-inference',
        turns: [
          {
            id: 'quota',
            expect: { model: 'fixture-quota', lastUserMessage: 'REAL_QUOTA_TASK', stream: true },
            chunks: [{ toolCall: { index: 0, id: 'real-quota-call', name: 'quota_tool', arguments: '{}' } }],
            finishReason: 'tool_calls',
          },
        ],
      },
    });
    try {
      await coordinator.onModuleInit();
      await db.query('UPDATE subagent_dialogue_storage_budget SET maxRows=1');
      await coordinator.consumeContext(runId, ['retained valid context']);
      const provider = new CustomOpenAiCompatibleProviderFactory();
      const mapper = new AiStreamMapper(logger);
      const result = await mapper.buildStreamResult({
        model: (await provider.create({
          modelName: 'fixture-quota',
          providerName: 'fixture',
          baseUrl: fixture.baseUrl,
          apiKey: 'fixture-only',
          authFields: [],
        })) as any,
        settings: { maxRetries: 0 },
        messages: [{ role: 'user', content: 'REAL_QUOTA_TASK' }],
        maxToolSteps: 8,
        tools: {
          quota_tool: tool({
            inputSchema: jsonSchema({ type: 'object', properties: {} }),
            execute: async () => {
              const pending = coordinator.enqueueQuestion({ runId, subagentId: 'worker', depth: 1, question: 'quota must reject' });
              const outcome = await pending.promise;
              if (outcome.status === 'error') throw new Error(outcome.error);
              throw new Error('UNEXPECTED_QUOTA_ACCEPTANCE');
            },
          }),
        },
      });
      let failure: unknown;
      try {
        for await (const part of result.fullStream) if (part.type === 'error') failure = part.error;
      } catch (error) {
        failure = error;
      }
      expect(String(failure)).toContain('SUBAGENT_DIALOGUE_STORAGE_QUOTA_EXCEEDED');
      expect(await db.query('SELECT questionId FROM subagent_dialogue_record')).toEqual([]);
      expect((await db.query('SELECT usedRows FROM subagent_dialogue_storage_budget'))[0].usedRows).toBe(1);
      coordinator.cancelAll(runId);
      await coordinator.onModuleDestroy();
      expect(dialogueResourceSnapshot().usedBytes).toBe(0);
      await delay(100);
      expect(fixture.events.filter((event) => event.type === 'accepted')).toHaveLength(1);
      expect(fixture.events.some((event) => event.type === 'unexpected')).toBe(false);
      fixture.assertComplete();
    } finally {
      await coordinator.onModuleDestroy();
      await fixture.close();
      await db.destroy();
    }
  });
});
