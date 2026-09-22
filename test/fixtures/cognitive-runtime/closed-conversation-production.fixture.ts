import { expect } from 'bun:test';
import { ClosedAgentExecutorService } from '@/server/lilka/cognitive-runtime/application/services/closed-agent-executor.service';
import type { CognitiveModelRouterService } from '@/server/lilka/cognitive-runtime/application/services/cognitive-model-router.service';
import { JevDecisionModelAdapter } from '@/server/lilka/cognitive-runtime/outbound/adapters/jev-decision-model.adapter';
import type { ConversationGenerationRunRepository } from '@/server/lilka/messages/domain/repositories/conversation-generation-run.repository';
import { ClosedConversationSessionService } from '@/server/lilka/messages/domain/services/closed-conversation-session.service';
import { ClosedExecutionCheckpointService } from '@/server/lilka/messages/domain/services/closed-execution-checkpoint.service';
import { ConversationGenerationRunService } from '@/server/lilka/messages/domain/services/conversation-generation-run.service';
import { MessageRouter } from '@/server/lilka/messages/inbound/routers/message.router';
import { resolveEffectiveCognitivePolicy } from '@/server/shared/cognitive/effective-cognitive-policy';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { isSystem2Forbidden } from '@/server/shared/modules/ai/system2-execution-policy';
import type { CognitivePolicy } from '@/server/shared/types/cognitive-policy';
import { CognitivePolicySchema } from '@/server/shared/types/cognitive-policy';

export const agentId = '11111111-1111-4111-8111-111111111111';
export const conversationId = '22222222-2222-4222-8222-222222222222';
const engineId = '33333333-3333-4333-8333-333333333333';
const logger = { debug() {}, info() {}, warn() {}, error() {} };
export const cleanup: Array<() => void> = [];

export function fixture(
  options: {
    missing?: boolean;
    revoke?: boolean;
    noTools?: boolean;
    generative?: boolean;
    helper?: boolean;
    helperViaResolver?: boolean;
    disjoint?: boolean;
    revokeFilter?: boolean;
    unavailableEngine?: boolean;
    unsupportedKind?: boolean;
    invalidSource?: boolean;
    policy?: CognitivePolicy;
    failDecisionOnce?: boolean;
    failTool?: boolean;
    allSources?: boolean;
    missingAnswerOnce?: boolean;
    generativeRouter?: CognitiveModelRouterService;
    engineCalls?: string[];
    runRepository?: ConversationGenerationRunRepository;
    advisor?: boolean;
    revokeAdvisorAfterDecision?: boolean;
  } = {},
) {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = Bun.fetch;
  cleanup.push(() => {
    globalThis.fetch = previousFetch;
  });
  let generativeCalls = 0;
  const effects: unknown[] = [];
  const requests: unknown[] = [];
  const messages: any[] = [];
  const rows = new Map<string, any>();
  const policy =
    options.policy ??
    CognitivePolicySchema.parse({
      version: 1,
      ...(options.advisor ? { preset: 'system_1_first' } : {}),
      controller: options.generative ? 'generative' : 'closed',
      routes: { loop: { engines: [{ kind: 'decision', id: engineId }] } },
    });
  const advisorAgent = {
    id: '77777777-7777-4777-8777-777777777777',
    name: 'System 2 advisor',
    type: AgentType.LLM,
    cognitivePolicy: CognitivePolicySchema.parse({
      version: 1,
      controller: 'generative',
      routes: { loop: { engines: [{ kind: 'model', id: '88888888-8888-4888-8888-888888888888' }] } },
    }),
  };
  const advisorPermission = {
    kind: 'advisor',
    advisorAgentId: advisorAgent.id,
    advisorAgent,
    advisorPolicy: { purpose: 'Answer open requests.' },
  };
  const agent = {
    id: agentId,
    type: AgentType.LLM,
    cognitivePolicy: policy,
    toolCallPermissions: options.advisor ? [advisorPermission] : [],
    toolUseMode: 'direct',
  };
  const denyAll = () =>
    resolveEffectiveCognitivePolicy({
      agent: CognitivePolicySchema.parse({
        ...policy,
        toolFilter: { allowed: ['read_status'] },
      }),
      project: CognitivePolicySchema.parse({
        version: 1,
        controller: 'closed',
        toolFilter: { allowed: ['write_status'] },
      }),
    }).toolFilter;
  if (options.disjoint) policy.toolFilter = denyAll();
  const schema = {
    type: 'object',
    properties: {
      query: { type: options.invalidSource ? 'number' : 'string' },
      ...(options.missing ? { folder: { type: 'string', minLength: 1 } } : {}),
      ...(options.helper ? { accountName: { type: 'string' } } : {}),
      ...(options.allSources
        ? {
            fixed: { type: 'integer', const: 7 },
            order: { type: 'string', default: 'newest' },
            projectId: { type: 'string' },
            cwd: { type: 'string' },
            accountUserId: { type: 'string' },
            status: {
              type: 'string',
              enum: ['open', 'closed'],
              'x-argument-source': { kind: 'finite_choice', candidateIds: ['open', 'closed'], selectedId: 'open' },
            },
          }
        : {}),
    },
    required: ['query', ...(options.missing ? ['folder'] : []), ...(options.helper ? ['accountName'] : [])],
    additionalProperties: false,
  };
  let authorized = true;
  let advisorAuthorized = true;
  const tool = {
    description: 'Read project status using the supplied query',
    inputSchema: { jsonSchema: schema },
    execute: async (args: unknown) => {
      expect(isSystem2Forbidden()).toBe(true);
      effects.push(args);
      if (options.failTool) throw new Error('status_backend_unavailable');
      return { status: 'ready', evidence: 'project:local' };
    },
  };
  const catalogItem = {
    key: 'registry:read_status',
    name: 'read_status',
    description: tool.description,
    parametersSchema: schema,
    effective: true,
    origin: 'registry',
    protocolEffect: 'native-tool',
  };
  const helperTool = {
    description: 'Read authenticated account identity',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
    execute: async (args: unknown) => {
      effects.push(args);
      return { accountName: 'caleul' };
    },
  };
  const server = Bun.serve({
    port: 0,
    fetch: async (request) => {
      const wire = (await request.json()) as any;
      requests.push(wire);
      if (options.failDecisionOnce && requests.length === 1) return new Response('temporarily unavailable', { status: 503 });
      if (options.missingAnswerOnce && requests.length === 1) return Response.json({ answers: {} });
      if (options.revokeAdvisorAfterDecision) advisorAuthorized = false;
      if (options.revoke) authorized = false;
      if (options.revokeFilter) policy.toolFilter = denyAll();
      const answers = buildAnswers(wire.questions, effects.length, options);
      return Response.json({ answers });
    },
  });
  cleanup.push(() => server.stop(true));
  const adapter = new JevDecisionModelAdapter(logger as any);
  if (options.unsupportedKind)
    adapter.capabilities = () => ({
      protocolVersion: 'score-only',
      questionKinds: ['score'],
      maxBatchSize: 1,
      confidence: { supported: true },
      speculativeFanOut: false,
    });
  const agents = { queryAgentById: async (id: string) => (id === advisorAgent.id ? advisorAgent : agent) };
  const runs = options.runRepository ?? {
    claimClosedCheckpoint: async (id: string, version: number, checkpoint: Record<string, unknown>) => {
      const row = rows.get(id);
      if (row?.status !== 'waiting_input' || row.checkpointVersion !== version) return false;
      rows.set(id, {
        ...row,
        status: 'running',
        checkpointVersion: version + 1,
        waitingRequestId: null,
        closedCheckpoint: checkpoint,
      });
      return true;
    },
    findById: async (id: string) => rows.get(id) ?? null,
    upsert: async (row: any) => {
      rows.set(row.id, { ...row });
      return row;
    },
    update: async (id: string, patch: any) => {
      const row = { ...rows.get(id), ...patch };
      rows.set(id, row);
      return row;
    },
  };
  const factory = () =>
    new ClosedConversationSessionService(
      agents as any,
      {
        buildToolSet: async () =>
          authorized && !options.noTools
            ? {
                read_status: tool,
                ...(options.helper ? { read_identity: helperTool } : {}),
              }
            : {},
      } as any,
      {
        query: async () => [
          ...(authorized && !options.noTools
            ? [
                catalogItem,
                ...(options.helper ? [{ ...catalogItem, key: 'registry:read_identity', name: 'read_identity', parametersSchema: helperTool.inputSchema }] : []),
              ]
            : []),
          ...(options.advisor
            ? [
                {
                  ...catalogItem,
                  key: `advisor:${advisorAgent.id}`,
                  name: 'ask_advisor_system_2_advisor',
                  origin: 'advisor',
                },
              ]
            : []),
        ],
      } as any,
      {
        resolveEngine: async (ref: any) =>
          options.unavailableEngine
            ? null
            : {
                ref,
                adapter: options.engineCalls
                  ? {
                      capabilities: () => adapter.capabilities(),
                      inspectRequest: (request: any) => adapter.inspectRequest(request),
                      decide: (request: any) => {
                        options.engineCalls!.push(ref.id);
                        return adapter.decide(request);
                      },
                    }
                  : adapter,
                backendConfig: {
                  backend: 'laya',
                  endpoint: `http://127.0.0.1:${server.port}/v1/systemone`,
                },
              },
      } as any,
      {
        queryById: async () => ({ id: conversationId }),
        create: async () => ({ id: conversationId }),
      } as any,
      {
        createUserConversationMessage: async (...args: unknown[]) => {
          messages.push({ role: 'user', args });
        },
        createAssistantConversationMessage: async (_id: string, result: any) => {
          messages.push({ role: 'assistant', ...result });
          return { id: 'message' };
        },
      } as any,
      { findById: async () => (options.allSources ? { localFolderPath: '/workspace' } : null) } as any,
      options.generativeRouter,
      {
        resolve: async () => ({ toolPermissions: options.advisor && advisorAuthorized ? [advisorPermission] : [], skills: [] }),
      } as any,
      {
        async *consultAdvisorStream(input: any) {
          effects.push({ advisorId: input.advisorRef.id, question: input.question });
          yield {
            type: 'advisor-start',
            advisorSessionId: input.advisorRef.id,
            advisorId: input.advisorRef.id,
            advisorName: advisorAgent.name,
            depth: input.depth,
          };
          return { text: 'B', advisorId: input.advisorRef.id, advisorName: advisorAgent.name };
        },
      } as any,
      { getOrCreateDefault: async () => ({ defaultTimeout: 120_000 }) } as any,
    );
  const createService = () =>
    new ConversationGenerationRunService(
      {
        execute: async function* () {
          generativeCalls++;
          yield { type: 'text-delta', text: 'legacy' };
          return 'legacy';
        },
      } as any,
      runs as any,
      { acquireGeneration() {}, releaseGeneration() {} } as any,
      {} as any,
      logger as any,
      undefined,
      new ClosedExecutionCheckpointService(runs as any),
      new ClosedAgentExecutorService(),
      factory(),
    );
  const service = createService();
  cleanup.push(() => service.onModuleDestroy());
  const router = new MessageRouter(logger as any, service, {} as any, {} as any, {} as any, {} as any, agents as any, {} as any, {} as any);
  return {
    sessions: factory(),
    requests,
    router,
    service,
    rows,
    effects,
    messages,
    restart: () => {
      service.onModuleDestroy();
      const restarted = createService();
      cleanup.push(() => restarted.onModuleDestroy());
      return restarted;
    },
    generativeCalls: () => generativeCalls,
  };
}

function buildAnswers(questions: Record<string, any>, effectCount: number, options: Record<string, any>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(questions).map(([id, question]) => [id, answerForQuestion(id, question, effectCount, options)]));
}

function answerForQuestion(id: string, question: any, effectCount: number, options: Record<string, any>): Record<string, unknown> {
  if (question.type === 'noul') {
    const probability = effectCount >= (options.helper ? 2 : 1) ? 1 : 0;
    return { type: 'noul', noul: probability, probabilities: { false: 1 - probability, true: probability }, confidence: 1 };
  }
  const keys = Object.keys(question.criteria);
  const chosen = chooseFixtureAnswer(id, keys, effectCount, options);
  return { choice: chosen, probabilities: Object.fromEntries(keys.map((key) => [key, key === chosen ? 1 : 0])), confidence: 1 };
}

function chooseFixtureAnswer(id: string, keys: string[], effectCount: number, options: Record<string, any>): string {
  if (options.helperViaResolver && effectCount === 0) return helperResolverAnswer(id);
  if (options.helper) return helperAnswer(effectCount);
  if (!effectCount) return keys.find((key) => key.startsWith('proposal:')) ?? keys[0] ?? 'ABSTAIN';
  return keys.includes('DONE') ? 'DONE' : (keys.at(-1) ?? 'ABSTAIN');
}

function helperResolverAnswer(questionId: string): string {
  return questionId === 'resolve_context' ? 'proposal:registry:read_identity' : 'proposal:registry:read_status';
}

function helperAnswer(effectCount: number): string {
  return ['proposal:registry:read_identity', 'proposal:registry:read_status', 'DONE'][Math.min(effectCount, 2)] ?? 'DONE';
}

export async function settle(service: ConversationGenerationRunService, runId: any) {
  for (let i = 0; i < 200; i++) {
    const run = await service.queryRunById(runId);
    if (run && !['pending', 'running'].includes(run.status)) return run;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error('run did not settle');
}
