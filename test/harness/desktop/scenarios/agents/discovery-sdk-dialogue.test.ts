import { afterEach, expect, test } from 'bun:test';
import { DataSource } from 'typeorm';
import path from 'node:path';
import { CustomOpenAiCompatibleProviderFactory } from '@/server/shared/modules/ai/custom-openai.port';
import { ExecutionAdmission, admittedLanguageModel } from '@/server/lilka/messages/domain/services/execution-admission';
import { SubagentDialogueCoordinator } from '@/server/lilka/messages/domain/services/subagent-dialogue-coordinator.service';
import { DiscoveryToolSetBuilder } from '@/server/lilka/tools/outbound/adapters/discovery-tool-set.builder';
import { ToolDiscoveryService } from '@/server/lilka/tools/domain/services/tool-discovery.service';
import { startModelFixture } from '../../fixtures/model-http';
const logger = { info() {}, debug() {}, warn() {}, error() {} };
const leader = '10000000-0000-4000-8000-000000000001',
  child = '10000000-0000-4000-8000-000000000002';
const call = (id: string, name: string, args: unknown) => ({ toolCall: { index: 0, id, name: 'execute_tool', arguments: JSON.stringify({ name, args }) } });
async function subject() {
  const { SubagentExecutorAdapter } = await import('@/server/lilka/messages/outbound/adapters/subagent-executor.adapter');
  const { AiStreamMapper } = await import('@/server/lilka/messages/outbound/mappers/ai-stream.mapper');
  return { SubagentExecutorAdapter, AiStreamMapper };
}
async function run(cancel = false) {
  if (!process.env.LILKA_DATA_DIR) throw Error('H01_REQUIRED');
  const { SubagentExecutorAdapter, AiStreamMapper } = await subject();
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
                    const tool = request.messages.findLast((message: any) => message.role === 'tool');
                    expect(tool?.tool_call_id).toBe('sdk-ask');
                    expect(JSON.parse(tool.content)).toEqual({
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
    const adapter = new SubagentExecutorAdapter(logger as any, {} as any, {} as any, {} as any, coordinator);
    let teamSpawns = 0;
    (adapter as any).executeTeamStream = async function* () {
      teamSpawns++;
      throw Error('ASK_PARENT_MUST_NOT_SPAWN');
    };
    const discovery = (adapter as any).buildSubagentDiscovery({ id: 'agent' }, {}, {}, 1, undefined, undefined, controller.signal, {
      conversationId: child,
      generationRunId: 'worker-run',
      parentDialogueRunId: leader,
    });
    const service = new ToolDiscoveryService(logger as any, {} as any, {} as any, {} as any);
    const tools = await new DiscoveryToolSetBuilder(logger as any, service, {} as any).build(['ask_parent', 'submit_result'], [], {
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
    const mapper = new AiStreamMapper(logger as any);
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
test('actual SDK discovery ask_parent cap1 returns exact provenance tool result and submit ACK ends without another model request', () => run(), 10000);
test('actual SDK cancellation while waiting_parent settles durable question without resume, answer request or extra team', () => run(true), 10000);

test('submit stops only on exact discovery operation and correlated successful ACK', async () => {
  const { hasAcceptedDiscoverySubmission } = await import('@/server/lilka/messages/domain/services/task-control-tool-result');
  const call = { toolName: 'execute_tool', toolCallId: 'submit-1', input: { name: 'submit_result', args: { result: 'FINAL' } } };
  const valid = { toolName: 'execute_tool', toolCallId: 'submit-1', output: { accepted: true, result: 'FINAL' } };
  expect(hasAcceptedDiscoverySubmission({ steps: [{ toolCalls: [call], toolResults: [valid] }] })).toBe(true);
  for (const result of [
    { ...valid, toolCallId: 'foreign' },
    { ...valid, toolName: 'foreign' },
    { ...valid, output: { accepted: false, result: 'FINAL' } },
    { ...valid, output: { accepted: true, result: '' } },
  ])
    expect(hasAcceptedDiscoverySubmission({ steps: [{ toolCalls: [call], toolResults: [result] }] })).toBe(false);
  expect(hasAcceptedDiscoverySubmission({ steps: [{ toolCalls: [{ ...call, input: { name: 'ask_parent' } }], toolResults: [valid] }] })).toBe(false);
});

const ownedCoordinators: SubagentDialogueCoordinator[] = [];
function newCoordinator(...args: ConstructorParameters<typeof SubagentDialogueCoordinator>) {
  const coordinator = new SubagentDialogueCoordinator(...args);
  ownedCoordinators.push(coordinator);
  return coordinator;
}
afterEach(async () => {
  await Promise.all(ownedCoordinators.splice(0).map((coordinator) => coordinator.onModuleDestroy()));
});

test('actual SDK tool storage quota stops after one HTTP request and preserves the original error', async () => {
  const { jsonSchema, tool } = await import('ai');
  const { AiStreamMapper } = await subject();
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
    const mapper = new AiStreamMapper(logger as any);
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
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(fixture.events.filter((event) => event.type === 'accepted')).toHaveLength(1);
    expect(fixture.events.some((event) => event.type === 'unexpected')).toBe(false);
    fixture.assertComplete();
  } finally {
    await fixture.close();
  }
});

test('actual SDK real SQLite dialogue quota rolls back and stops without a second inference', async () => {
  if (!process.env.LILKA_DATA_DIR) throw Error('H01_REQUIRED');
  const { jsonSchema, tool } = await import('ai');
  const { AiStreamMapper } = await subject();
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
    const mapper = new AiStreamMapper(logger as any);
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
    const { dialogueResourceSnapshot } = await import('@/server/lilka/messages/domain/services/stream-resource-budget');
    expect(dialogueResourceSnapshot().usedBytes).toBe(0);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(fixture.events.filter((event) => event.type === 'accepted')).toHaveLength(1);
    expect(fixture.events.some((event) => event.type === 'unexpected')).toBe(false);
    fixture.assertComplete();
  } finally {
    await coordinator.onModuleDestroy();
    await fixture.close();
    await db.destroy();
  }
});
