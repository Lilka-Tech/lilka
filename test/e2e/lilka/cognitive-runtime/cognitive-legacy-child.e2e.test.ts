import { expect, test } from 'bun:test';
import { jsonSchema } from 'ai';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { CreateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/create-agent.use-case';
import { QueryAgentByIdUseCase } from '@/server/lilka/agents/domain/use-cases/query-agent-by-id.use-case';
import { DecisionModelEntity } from '@/server/lilka/cognitive-runtime/domain/entities/decision-model.entity';
import { createCognitivePreset } from '@/server/lilka/cognitive-runtime/domain/services/cognitive-policy';
import { AdvisorExecutorContract } from '@/server/lilka/messages/domain/contracts/advisor-executor.contract';
import { ToolSetBuilderContract } from '@/server/lilka/messages/domain/contracts/tool-set-builder.contract';
import { UserSettingsContract } from '@/server/lilka/messages/domain/contracts/user-settings.contract';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { ConversationHistoryWindowService } from '@/server/lilka/messages/domain/services/conversation-history-window.service';
import { GenerateConversationStreamUseCase } from '@/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { GitHubCopilotRuntimeService } from '@/server/lilka/oauth-connections/domain/services/github-copilot-runtime.service';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { DecisionMode } from '@/server/shared/enums/cognitive-runtime/decision-mode.enum';
import { ExecutionStrategy } from '@/server/shared/enums/cognitive-runtime/execution-strategy.enum';
import { assertConfiguredInvocation, bindCognitivePolicy } from '@/server/shared/modules/ai/cognitive-execution-policy';
import { withCognitiveOperationEvents } from '@/server/shared/modules/ai/cognitive-operation-events';
import type { CognitiveOperationChunk } from '@/server/shared/types/cognitive-operation-event';
import type { AdvisorStreamEvent, MessageStreamChunk } from '@/server/shared/types/message-generation.type';
import { createPersistedRuntimeHarness } from '../../../fixtures/cognitive-runtime/persisted-runtime-harness';

type Harness = Awaited<ReturnType<typeof createPersistedRuntimeHarness>>;

function ownPolicy(model: ModelEntity) {
  const policy = createCognitivePreset(ExecutionStrategy.SYSTEM_2_ONLY, { generationEngines: [{ kind: 'model', id: model.id }] });
  policy.memory.retrieval = false;
  policy.knowledge.retrieval = false;
  return policy;
}

async function addModel(harness: Harness, name: string, provider = harness.model.provider) {
  return harness.db.getRepository(ModelEntity).save({ name, provider, supportsTools: true, supportsStreaming: true, contextWindow: 8192 });
}

async function consult(harness: Harness, parent: AgentEntity, child: AgentEntity, audit: CognitiveOperationChunk[] = []) {
  const stream = bindCognitivePolicy(
    parent.cognitivePolicy,
    harness.app.get(AdvisorExecutorContract).consultAdvisorStream({
      callerAgent: parent,
      advisorRef: { id: child.id },
      question: 'Record status.',
      depth: 1,
      userSettings: await harness.app.get(UserSettingsContract).getOrCreateDefault(),
    }),
  );
  const events: AdvisorStreamEvent[] = [];
  return withCognitiveOperationEvents(
    { agentId: parent.id },
    (event) => audit.push(event),
    async () => {
      let next = await stream.next();
      while (!next.done) {
        events.push(next.value);
        next = await stream.next();
      }
      return { result: next.value, events, audit };
    },
  );
}

async function createAgent(harness: Harness, input: Parameters<CreateAgentUseCase['execute']>[0]) {
  const saved = await harness.app.get(CreateAgentUseCase).execute(input);
  return harness.app.get(QueryAgentByIdUseCase).execute(saved.id);
}

test('CRU-01/22 persisted legacy and explicit siblings use their own distinct models under an explicit parent', async () => {
  const harness = await createPersistedRuntimeHarness();
  try {
    const legacyModel = await addModel(harness, 'own-legacy-child');
    const siblingModel = await addModel(harness, 'own-explicit-sibling');
    const parent = await createAgent(harness, { name: 'Parent', modelId: harness.model.id, cognitivePolicy: ownPolicy(harness.model) });
    const legacy = await createAgent(harness, { name: 'Legacy child', modelId: legacyModel.id });
    const sibling = await createAgent(harness, { name: 'Explicit sibling', modelId: siblingModel.id, cognitivePolicy: ownPolicy(siblingModel) });
    expect(legacy.cognitivePolicy).toBeNull();
    const results = await Promise.all([consult(harness, parent, legacy), consult(harness, parent, sibling)]);
    for (const { result, events } of results) {
      expect(result.text).toBe('Local model completed the task.');
      expect(events.some((event) => event.type === 'advisor-tool-call')).toBe(true);
      expect(events.at(-1)?.type).toBe('advisor-done');
    }
    expect(harness.stub.modelRequests).toHaveLength(4);
    expect(harness.stub.modelRequests.filter((request) => request.model === legacyModel.name)).toHaveLength(2);
    expect(harness.stub.modelRequests.filter((request) => request.model === siblingModel.name)).toHaveLength(2);
    expect((await harness.app.get(QueryAgentByIdUseCase).execute(legacy.id)).cognitivePolicy).toBeNull();
  } finally {
    await harness.close();
  }
}, 20000);

test('CRU-01/22 a legacy child retains its configured fallback after the own primary model fails', async () => {
  const failedRequests: string[] = [];
  const failedProvider = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: async (request) => {
      failedRequests.push((await request.json()).model);
      return Response.json({ error: { message: 'Fixture primary rejected the request' } }, { status: 400 });
    },
  });
  const harness = await createPersistedRuntimeHarness();
  try {
    const provider = await harness.db.getRepository(ProviderEntity).save({ name: 'lmstudio', baseUrl: `${failedProvider.url.origin}/v1` });
    const primary = await addModel(harness, 'own-primary', provider);
    const fallback = await addModel(harness, 'own-fallback');
    const parent = await createAgent(harness, { name: 'Parent', modelId: harness.model.id, cognitivePolicy: ownPolicy(harness.model) });
    const child = await createAgent(harness, { name: 'Legacy fallback child', modelId: primary.id, fallbackModelIds: [fallback.id] });
    const { result, events, audit } = await consult(harness, parent, child);
    expect(result.text).toBe('Local model completed the task.');
    expect(events.at(-1)?.type).toBe('advisor-done');
    expect(failedRequests).toEqual([primary.name]);
    expect(harness.stub.modelRequests.map((request) => request.model)).toEqual([fallback.name, fallback.name]);
    expect(audit.map((event) => event.payload.outcome)).toEqual(['requested', 'rejected', 'fallback', 'requested', 'completed']);
    expect(audit.find((event) => event.payload.outcome === 'fallback')?.payload).toMatchObject({
      source: 'legacy',
      agentId: child.id,
      engine: { kind: 'model', id: primary.id },
      destination: { kind: 'model', id: fallback.id },
    });
    expect((await harness.app.get(QueryAgentByIdUseCase).execute(child.id)).cognitivePolicy).toBeNull();
  } finally {
    failedProvider.stop(true);
    await harness.close();
  }
}, 20000);

test('CRU-05/22 an ancestor denied legacy child engine never reaches the actual provider', async () => {
  const harness = await createPersistedRuntimeHarness();
  try {
    const model = await addModel(harness, 'denied-child');
    const policy = ownPolicy(harness.model);
    policy.deniedEngines = [{ kind: 'model', id: model.id }];
    const parent = await createAgent(harness, { name: 'Parent', modelId: harness.model.id, cognitivePolicy: policy });
    const child = await createAgent(harness, { name: 'Denied child', modelId: model.id });
    await expect(consult(harness, parent, child)).rejects.toThrow('ancestor_engine_denied');
    expect(harness.stub.modelRequests).toHaveLength(0);
  } finally {
    await harness.close();
  }
}, 20000);

test('CRU-26 a free parent conversation streams and reloads the participating legacy child engine identity', async () => {
  const harness = await createPersistedRuntimeHarness({ withProject: false });
  try {
    const own = await addModel(harness, 'visible-legacy-child');
    const parent = await createAgent(harness, { name: 'Free parent', modelId: harness.model.id, cognitivePolicy: ownPolicy(harness.model) });
    const child = await createAgent(harness, { name: 'Visible legacy child', modelId: own.id });
    const tools = harness.app.get(ToolSetBuilderContract);
    const build = tools.buildToolSet.bind(tools);
    tools.buildToolSet = async (permissions, options) => {
      const offered = await build(permissions, options);
      if (options?.agentId !== parent.id) return offered;
      return { ...offered, record_status: { ...offered.record_status, execute: async () => (await consult(harness, parent, child)).result } };
    };
    const chunks: MessageStreamChunk[] = [];
    for await (const chunk of harness.app.get(GenerateConversationStreamUseCase).execute({ agentId: parent.id, userPrompt: 'Record status.' })) {
      chunks.push(chunk);
    }
    const created = chunks.find((chunk) => chunk.type === 'conversation-created');
    if (!created || created.type !== 'conversation-created') throw new Error('Expected a persisted parent conversation');
    const message = await harness.db.getRepository(MessageEntity).findOneByOrFail({ conversationId: created.conversationId, role: 'assistant' as never });
    expect(message.lifecycleStatus).toBe('completed');
    const childEvents = chunks.filter((chunk): chunk is CognitiveOperationChunk => chunk.type === 'cognitive-operation' && chunk.payload.agentId === child.id);
    expect(childEvents.map((event) => event.payload.outcome)).toEqual(['requested', 'completed']);
    expect(
      childEvents.every((event) => event.payload.source === 'legacy' && event.payload.engine?.id === own.id && event.payload.engineName === own.name),
    ).toBe(true);
    const stored = message.streamParts?.filter((part) => part.type === 'cognitive-operation' && part.payload.agentId === child.id);
    expect(stored).toEqual(childEvents);
  } finally {
    await harness.close();
  }
}, 20000);

test.each(['closed', 'fallback', 'mixed', 'only'] as const)('CRU-01/22 a legacy closed child preserves its own generation boundary (%s)', async (mode) => {
  const harness = await createPersistedRuntimeHarness();
  try {
    const model = await addModel(harness, 'legacy-system-one-first');
    const decision = await harness.db.getRepository(DecisionModelEntity).findOneByOrFail({ name: 'Local Jev protocol fixture' });
    const parent = await createAgent(harness, { name: 'Parent', modelId: harness.model.id, cognitivePolicy: ownPolicy(harness.model) });
    const child = await createAgent(harness, {
      name: 'Legacy System 1 First child',
      ...(mode === 'only' ? {} : { modelId: model.id }),
      executionStrategy: mode === 'only' ? ExecutionStrategy.SYSTEM_1_ONLY : ExecutionStrategy.SYSTEM_1_FIRST,
      decisionModelId: decision.id,
      decisionMode: DecisionMode.AUTHORITY,
      decisionPolicy: { enabledDomains: ['tool_routing', 'tool_args_closed'], maxStaleRetries: 0, inlineTimeoutMs: 1000 },
    });
    if (mode === 'fallback') harness.stub.options.status = 503;
    const authored: Record<string, unknown>[] = [];
    if (mode === 'mixed') {
      harness.app.get(ToolSetBuilderContract).buildToolSet = async () => ({
        record_status: {
          inputSchema: jsonSchema<Record<string, unknown>>({
            type: 'object',
            additionalProperties: false,
            properties: { enabled: { type: 'boolean' }, count: { type: 'integer', enum: [2, 3] }, note: { type: 'string' } },
            required: ['enabled', 'count', 'note'],
          }),
          execute: async (input) => {
            authored.push(input as Record<string, unknown>);
            return { status: 'fixture-effect-recorded', ...input };
          },
        },
      });
    }
    const { result, events, audit } = await consult(harness, parent, child);
    expect(result.error).toBeUndefined();
    expect(events.at(-1)?.type).toBe('advisor-done');
    expect(events.some((event) => event.type === 'advisor-tool-call')).toBe(true);
    expect(harness.stub.requests.length).toBeGreaterThan(0);
    expect(harness.stub.modelRequests).toHaveLength(mode === 'fallback' ? 2 : mode === 'mixed' ? 1 : 0);
    if (mode === 'fallback') expect(result.text).toBe('Local model completed the task.');
    if (mode === 'mixed') expect(authored).toEqual([{ enabled: true, count: 2, note: 'Local model wrote this report.' }]);
    expect(audit.filter((event) => event.payload.source === 'legacy').map((event) => [event.payload.operation, event.payload.outcome])).toEqual(
      mode === 'fallback' || mode === 'mixed'
        ? [
            ['generation', 'requested'],
            ['generation', 'completed'],
          ]
        : [],
    );
  } finally {
    await harness.close();
  }
}, 20000);

test('CRU-26 a legacy child failure before inference cannot report model participation', async () => {
  const harness = await createPersistedRuntimeHarness();
  try {
    const primary = await addModel(harness, 'unused-primary');
    const fallback = await addModel(harness, 'unused-fallback');
    const decision = await harness.db.getRepository(DecisionModelEntity).findOneByOrFail({ name: 'Local Jev protocol fixture' });
    const parent = await createAgent(harness, { name: 'Parent', modelId: harness.model.id, cognitivePolicy: ownPolicy(harness.model) });
    const child = await createAgent(harness, {
      name: 'Legacy closed child',
      modelId: primary.id,
      fallbackModelIds: [fallback.id],
      executionStrategy: ExecutionStrategy.SYSTEM_1_FIRST,
      decisionModelId: decision.id,
      decisionMode: DecisionMode.AUTHORITY,
    });
    harness.app.get(ConversationHistoryWindowService).bound = () => {
      throw new Error('429 rate limit before inference');
    };
    const audit: CognitiveOperationChunk[] = [];
    await expect(consult(harness, parent, child, audit)).rejects.toThrow('429 rate limit before inference');
    expect(harness.stub.modelRequests).toHaveLength(0);
    expect(audit.filter((event) => event.payload.engine?.kind === 'model')).toEqual([]);
  } finally {
    await harness.close();
  }
}, 20000);

test('CRU-01/22/26 the legacy Copilot child reports its exact engine without lending authority to tools', async () => {
  const harness = await createPersistedRuntimeHarness();
  try {
    const provider = await harness.db.getRepository(ProviderEntity).save({ name: 'github-copilot-account', baseUrl: 'http://unused.invalid' });
    const own = await addModel(harness, 'legacy-copilot', provider);
    const parent = await createAgent(harness, { name: 'Parent', modelId: harness.model.id, cognitivePolicy: ownPolicy(harness.model) });
    const child = await createAgent(harness, { name: 'Legacy Copilot child', modelId: own.id });
    let listener: (event: unknown) => void = () => {};
    let sends = 0;
    const runtime = harness.app.get(GitHubCopilotRuntimeService);
    runtime.createClient = (() => ({
      start: async () => {},
      getAuthStatus: async () => ({ isAuthenticated: true }),
      createSession: async () => ({
        on: (handler: typeof listener) => {
          listener = handler;
          return () => {};
        },
        send: async () => {
          sends++;
          expect(() => assertConfiguredInvocation()).toThrow('unconfigured_invocation');
          listener({ type: 'assistant.message_delta', data: { messageId: 'copilot-message', deltaContent: 'Own Copilot result' } });
          listener({ type: 'session.idle', data: {} });
        },
        disconnect: async () => {},
      }),
    })) as never;
    runtime.stopClient = async () => {};
    const { result, audit } = await consult(harness, parent, child);
    expect(result.error).toBeUndefined();
    expect(result.text).toBe('Own Copilot result');
    expect(sends).toBe(1);
    expect(audit.map((event) => [event.payload.source, event.payload.engine?.id, event.payload.outcome])).toEqual([
      ['legacy', own.id, 'requested'],
      ['legacy', own.id, 'completed'],
    ]);
    const deniedParent = { ...parent, cognitivePolicy: { ...parent.cognitivePolicy!, deniedEngines: [{ kind: 'model' as const, id: own.id }] } } as AgentEntity;
    await expect(consult(harness, deniedParent, child)).rejects.toThrow('ancestor_engine_denied');
    expect(sends).toBe(1);
  } finally {
    await harness.close();
  }
}, 20000);
