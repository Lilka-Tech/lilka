import { afterEach, describe, expect, it } from 'bun:test';
import { ClosedAgentExecutorService } from '@/server/lilka/cognitive-runtime/application/services/closed-agent-executor.service';
import { JevDecisionModelAdapter } from '@/server/lilka/cognitive-runtime/outbound/adapters/jev-decision-model.adapter';
import { ClosedConversationSessionService } from '@/server/lilka/messages/domain/services/closed-conversation-session.service';
import { ClosedExecutionCheckpointService } from '@/server/lilka/messages/domain/services/closed-execution-checkpoint.service';
import { ConversationGenerationRunService } from '@/server/lilka/messages/domain/services/conversation-generation-run.service';
import { MessageRouter } from '@/server/lilka/messages/inbound/routers/message.router';
import { CognitivePolicySchema } from '@/server/shared/types/cognitive-policy';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { isSystem2Forbidden } from '@/server/shared/modules/ai/system2-execution-policy';
import { resolveEffectiveCognitivePolicy } from '@/server/shared/cognitive/effective-cognitive-policy';

const agentId = '11111111-1111-4111-8111-111111111111';
const conversationId = '22222222-2222-4222-8222-222222222222';
const engineId = '33333333-3333-4333-8333-333333333333';
const logger = { debug() {}, info() {}, warn() {}, error() {} };
const cleanup: Array<() => void> = [];
afterEach(() => {
  for (const close of cleanup.splice(0)) close();
});

function fixture(
  options: { missing?: boolean; revoke?: boolean; noTools?: boolean; generative?: boolean; helper?: boolean; disjoint?: boolean; revokeFilter?: boolean } = {},
) {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = Bun.fetch;
  cleanup.push(() => {
    globalThis.fetch = previousFetch;
  });
  let generativeCalls = 0;
  const effects: unknown[] = [];
  const messages: any[] = [];
  const rows = new Map<string, any>();
  const policy = CognitivePolicySchema.parse({
    version: 1,
    controller: options.generative ? 'generative' : 'closed',
    routes: { loop: { engines: [{ kind: 'decision', id: engineId }] } },
  });
  const agent = {
    id: agentId,
    type: AgentType.LLM,
    cognitivePolicy: policy,
    toolCallPermissions: [],
    toolUseMode: 'direct',
  };
  const denyAll = () =>
    resolveEffectiveCognitivePolicy({
      agent: CognitivePolicySchema.parse({ ...policy, toolFilter: { allowed: ['read_status'] } }),
      project: CognitivePolicySchema.parse({ version: 1, controller: 'closed', toolFilter: { allowed: ['write_status'] } }),
    }).toolFilter;
  if (options.disjoint) policy.toolFilter = denyAll();
  const schema = {
    type: 'object',
    properties: {
      query: { type: 'string' },
      ...(options.missing ? { folder: { type: 'string', minLength: 1 } } : {}),
      ...(options.helper ? { accountName: { type: 'string' } } : {}),
    },
    required: ['query', ...(options.missing ? ['folder'] : []), ...(options.helper ? ['accountName'] : [])],
    additionalProperties: false,
  };
  let authorized = true;
  const tool = {
    description: 'Read project status using the supplied query',
    inputSchema: { jsonSchema: schema },
    execute: async (args: unknown) => {
      expect(isSystem2Forbidden()).toBe(true);
      effects.push(args);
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
      if (options.revoke) authorized = false;
      if (options.revokeFilter) policy.toolFilter = denyAll();
      const answers = Object.fromEntries(
        Object.entries(wire.questions).map(([id, question]: [string, any]) => {
          const keys = Object.keys(question.criteria);
          const chosen = options.helper
            ? effects.length === 0
              ? 'proposal:registry:read_identity'
              : effects.length === 1
                ? 'proposal:registry:read_status'
                : 'DONE'
            : effects.length
              ? 'DONE'
              : (keys.find((key) => key.startsWith('proposal:')) ?? 'ABSTAIN');
          return [
            id,
            {
              choice: chosen,
              probabilities: Object.fromEntries(keys.map((key) => [key, key === chosen ? 1 : 0])),
              confidence: 1,
            },
          ];
        }),
      );
      return Response.json({ answers });
    },
  });
  cleanup.push(() => server.stop(true));
  const adapter = new JevDecisionModelAdapter(logger as any);
  const agents = { queryAgentById: async () => agent };
  const runs = {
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
  const factory = new ClosedConversationSessionService(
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
      query: async () =>
        authorized && !options.noTools
          ? [
              catalogItem,
              ...(options.helper
                ? [
                    {
                      ...catalogItem,
                      key: 'registry:read_identity',
                      name: 'read_identity',
                      parametersSchema: helperTool.inputSchema,
                    },
                  ]
                : []),
            ]
          : [],
    } as any,
    {
      resolveEngine: async () => ({
        ref: { kind: 'decision', id: engineId },
        adapter,
        backendConfig: {
          backend: 'laya',
          endpoint: `http://127.0.0.1:${server.port}/v1/systemone`,
        },
      }),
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
    { findOne: async () => null } as any,
  );
  const service = new ConversationGenerationRunService(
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
    factory,
  );
  cleanup.push(() => service.onModuleDestroy());
  const router = new MessageRouter(logger as any, service, {} as any, {} as any, {} as any, {} as any, agents as any, {} as any, {} as any);
  return {
    router,
    service,
    rows,
    effects,
    messages,
    generativeCalls: () => generativeCalls,
  };
}

async function settle(service: ConversationGenerationRunService, runId: any) {
  for (let i = 0; i < 200; i++) {
    const run = await service.queryRunById(runId);
    if (run && !['pending', 'running'].includes(run.status)) return run;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error('run did not settle');
}

describe('production closed conversation entry', () => {
  it('disjoint policy restrictions empty the production proposal catalog and block live execution', async () => {
    for (const option of [{ disjoint: true }, { revokeFilter: true }]) {
      const f = fixture(option);
      const started = await f.router.startConversationGeneration({ agentId, userPrompt: 'read status' } as any);
      await settle(f.service, started.runId);
      expect(f.effects).toEqual([]);
      expect(f.generativeCalls()).toBe(0);
      expect(JSON.parse(f.messages.at(-1).text).outcomes.at(-1).stopReason).toBe(option.disjoint ? 'abstained' : 'capability_missing');
    }
  });
  it('uses an authorized helper observation as an argument of the next selected effect', async () => {
    const f = fixture({ helper: true });
    const started = await f.router.startConversationGeneration({
      agentId,
      userPrompt: 'read my project status',
    } as any);
    const run = await settle(f.service, started.runId);
    expect(run.status).toBe('completed');
    expect(f.effects).toEqual([{}, { query: 'read my project status', accountName: 'caleul' }]);
    expect(run.closedTrace?.filter((entry) => entry.kind === 'effect').at(-1)?.argumentProvenance).toEqual({
      query: 'message_slot',
      accountName: 'prior_result',
    });
    expect(f.generativeCalls()).toBe(0);
  });
  it('public router constructs a real typed session, executes permitted tool and persists native output', async () => {
    const f = fixture();
    const started = await f.router.startConversationGeneration({
      agentId,
      userPrompt: 'read project status',
    } as any);
    const run = await settle(f.service, started.runId);
    expect(run.status).toBe('completed');
    expect(run.executorKind).toBe('closed');
    expect(f.effects).toEqual([{ query: 'read project status' }]);
    expect(f.generativeCalls()).toBe(0);
    expect(JSON.parse(f.messages[1].text).outcomes).toContainEqual(
      expect.objectContaining({
        kind: 'observation',
        result: { status: 'ready', evidence: 'project:local' },
      }),
    );
    expect(f.rows.get(started.runId).capabilitySetHash).toMatch(/^[a-f0-9]+$/);
    const events = [];
    for await (const event of f.service.subscribe(started.runId)) events.push(event);
    expect(events).toContainEqual(
      expect.objectContaining({
        type: 'closed-execution-result',
        result: expect.objectContaining({ status: 'completed', effects: 1 }),
      }),
    );
  });
  it('rechecks live permission after provider selection', async () => {
    const f = fixture({ revoke: true });
    const run = await f.router.startConversationGeneration({
      conversationId,
      agentId,
      userPrompt: 'read status',
    } as any);
    await settle(f.service, run.runId);
    expect(f.effects).toEqual([]);
    expect(f.generativeCalls()).toBe(0);
    expect(JSON.parse(f.messages.at(-1).text).outcomes.at(-1).stopReason).toBe('capability_missing');
  });
  it('persists schema-derived missing input without generating arguments', async () => {
    const f = fixture({ missing: true });
    const run = await f.router.startConversationGeneration({
      conversationId,
      agentId,
      userPrompt: 'read status',
    } as any);
    const waiting = await settle(f.service, run.runId);
    expect(waiting.status).toBe('waiting_input');
    expect(waiting.waitingInput?.schema).toEqual({
      type: 'object',
      properties: { folder: { type: 'string', minLength: 1 } },
      required: ['folder'],
      additionalProperties: false,
    });
    expect(f.effects).toEqual([]);
    expect(f.generativeCalls()).toBe(0);
  });
  it('returns missing-capability abstention and preserves the generative dispatcher', async () => {
    const closed = fixture({ noTools: true });
    const a = await closed.router.startConversationGeneration({
      conversationId,
      agentId,
      userPrompt: 'read status',
    } as any);
    await settle(closed.service, a.runId);
    expect(closed.effects).toEqual([]);
    expect(JSON.parse(closed.messages.at(-1).text).outcomes.at(-1).stopReason).toBe('abstained');
    const open = fixture({ generative: true });
    const b = await open.router.startConversationGeneration({
      conversationId,
      agentId,
      userPrompt: 'hello',
    } as any);
    expect((await settle(open.service, b.runId)).executorKind).toBe('generative');
    expect(open.generativeCalls()).toBe(1);
  });
});
