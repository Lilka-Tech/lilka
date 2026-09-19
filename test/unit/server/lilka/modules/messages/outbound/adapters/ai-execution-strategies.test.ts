import { describe, expect, test } from 'bun:test';
import type { LanguageModelV3, LanguageModelV3StreamPart } from '@ai-sdk/provider';
import { jsonSchema } from 'ai';
import { z } from 'zod';
import { CognitiveRuntimeTurnCoordinator } from '@/server/lilka/cognitive-runtime/application/services/cognitive-runtime-turn-coordinator.service';
import { DecisionTelemetryService } from '@/server/lilka/cognitive-runtime/application/services/decision-telemetry.service';
import { DecisionCandidateBuilderService } from '@/server/lilka/cognitive-runtime/domain/services/decision-candidate-builder.service';
import { DecisionOrchestratorService } from '@/server/lilka/cognitive-runtime/domain/services/decision-orchestrator.service';
import { RuntimeStateBuilderService } from '@/server/lilka/cognitive-runtime/domain/services/runtime-state-builder.service';
import type { DecisionRequest } from '@/server/lilka/cognitive-runtime/domain/types/decision.types';
import { ConversationHistoryWindowService } from '@/server/lilka/messages/domain/services/conversation-history-window.service';
import { AiAdapter } from '@/server/lilka/messages/outbound/adapters/ai.adapter';
import { AiStreamMapper } from '@/server/lilka/messages/outbound/mappers/ai-stream.mapper';
import { AiStreamLogRedactorService } from '@/server/lilka/messages/outbound/services/ai-stream-log-redactor.service';
import { ExecutionStrategy } from '@/server/shared/enums/cognitive-runtime/execution-strategy.enum';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

function routeAfterResult(summary: string, strategy: ExecutionStrategy): string {
  if (summary?.includes('delegated result')) return 'DONE';
  if (summary?.includes('finished')) return 'DONE';
  if (!summary?.includes('checked')) return 'INVOKE_TOOL';
  return strategy === ExecutionStrategy.SYSTEM_1_ONLY ? 'DONE' : 'SYSTEM_2';
}

function fixture(
  strategy: ExecutionStrategy,
  options: {
    revoke?: boolean;
    failDecision?: boolean;
    failPrimary?: boolean;
    changeSchema?: boolean;
    copilot?: boolean;
    delegateTool?: string;
    blockRefresh?: boolean;
    memoryDisabled?: boolean;
    memoryAction?: boolean;
    revokeMemory?: boolean;
    decisionMode?: string;
    noDecisionModel?: boolean;
  } = {},
) {
  const actions: string[] = [];
  const projectId = options.memoryDisabled || options.revokeMemory || options.memoryAction ? 'project' : undefined;
  const memoryScopes: string[][] = [];
  let injectMemoryContext = !options.memoryDisabled;
  let executed = false;
  let providerCalls = 0;
  let providerRequests = 0;
  let revoked = false;
  let modelInstances = 0;
  let schemaChanged = false;
  let capabilityReads = 0;
  let notifyRefresh!: () => void;
  const refreshStarted = new Promise<void>((resolve) => {
    notifyRefresh = resolve;
  });
  const delegateInput = options.delegateTool?.startsWith('ask_advisor') ? { question: 'Review this' } : { prompt: 'Check this' };
  const inputSchema = jsonSchema<{ enabled: boolean }>({
    type: 'object',
    properties: { enabled: { type: 'boolean' } },
    required: ['enabled'],
    additionalProperties: false,
  });
  const tools = {
    check: {
      description: 'Read current status',
      inputSchema,
      execute: async (input: { enabled: boolean }) => {
        actions.push(`tool:${input.enabled}`);
        executed = true;
        return { status: 'checked', enabled: input.enabled };
      },
    },
  };
  const logger = createPinoLoggerMock();
  const telemetry = new DecisionTelemetryService();
  const coordinator = new CognitiveRuntimeTurnCoordinator(
    new DecisionOrchestratorService(
      new RuntimeStateBuilderService(),
      new DecisionCandidateBuilderService(),
      {
        resolve: async () => ({
          entity: { backendKind: 'fake', externalModelId: 'fake' },
          adapter: {
            supportsSpeculativeFanOut: () => true,
            decide: async (request: DecisionRequest) => {
              memoryScopes.push((request.state.memoryCandidates ?? []).map((item) => item.scope));
              if (options.revokeMemory) injectMemoryContext = false;
              if (options.failDecision) throw new Error('fake unavailable');
              if (options.revoke) revoked = true;
              if (options.changeSchema) schemaChanged = true;
              const summary = JSON.stringify(request.state.artifacts);
              const route = routeAfterResult(summary, strategy);
              actions.push(request.domain === 'tool_routing' ? `s1:${route}` : 's1:args');
              const selections =
                request.domain === 'memory_routing'
                  ? [
                      ['memory_action', 'SEARCH'],
                      ['memory_scope', 'scope:PROJECT'],
                    ]
                  : request.domain === 'tool_args_closed'
                    ? [['arg:enabled', 'value:true']]
                    : [['routing_action', route], ...(route === 'INVOKE_TOOL' ? [['tool_choice', `tool:${options.delegateTool ?? 'check'}`]] : [])];
              return {
                domain: request.domain,
                selections: selections.map(([questionId, candidateId]) => ({ questionId, candidateId, label: candidateId })),
                confidence: 1,
                backend: 'fake',
                durationMs: 0,
              };
            },
          },
        }),
      } as never,
      telemetry,
      logger as never,
    ),
    telemetry,
  );
  const model: LanguageModelV3 = {
    specificationVersion: 'v3',
    provider: 'local-fake',
    modelId: 'configured-model',
    supportedUrls: {},
    doGenerate: async () => {
      throw new Error('stream expected');
    },
    doStream: async () => {
      providerCalls++;
      actions.push('s2');
      const parts: LanguageModelV3StreamPart[] = [
        { type: 'stream-start', warnings: [] },
        { type: 'text-start', id: 'answer' },
        { type: 'text-delta', id: 'answer', delta: 'finished' },
        { type: 'text-end', id: 'answer' },
        {
          type: 'finish',
          finishReason: { unified: 'stop', raw: undefined },
          usage: { inputTokens: { total: 2, noCache: 2, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } },
        },
      ];
      if (options.delegateTool) {
        parts.splice(1, 3, { type: 'tool-call', toolCallId: 'child-call', toolName: options.delegateTool, input: JSON.stringify(delegateInput) });
        const finish = parts.at(-1);
        if (finish?.type === 'finish') finish.finishReason = { unified: 'tool-calls', raw: undefined };
      }
      return {
        stream: new ReadableStream({
          start(controller) {
            for (const part of parts) controller.enqueue(part);
            controller.close();
          },
        }),
      };
    },
  };
  async function* childStream() {
    actions.push('child');
    yield { type: 'subagent-text-delta', subagentId: 'child', depth: 1, text: 'progress' };
    return { text: 'delegated result' };
  }
  const adapter = new AiAdapter(
    logger as never,
    {
      getModelInstanceAsync: async () => {
        modelInstances++;
        return options.failPrimary && modelInstances === 1
          ? {
              ...model,
              doStream: async () => ({
                stream: new ReadableStream<LanguageModelV3StreamPart>({
                  start(controller) {
                    controller.enqueue({ type: 'error', error: new Error('primary unavailable') });
                    controller.close();
                  },
                }),
              }),
            }
          : model;
      },
    } as never,
    {
      buildToolSet: async () =>
        options.delegateTool
          ? { [options.delegateTool]: { inputSchema: z.object(Object.fromEntries(Object.keys(delegateInput).map((key) => [key, z.string()]))) } }
          : revoked
            ? {}
            : { check: { ...tools.check, inputSchema: schemaChanged ? z.object({ enabled: z.literal(false) }) : tools.check.inputSchema } },
    } as never,
    { executeSubagentStream: childStream } as never,
    { consultAdvisorStream: childStream } as never,
    {} as never,
    new AiStreamMapper(logger as never),
    new ConversationHistoryWindowService({ lilkaAiHistoryMaxMessages: 40, lilkaAiHistoryContextReserveTokens: 1024 } as never, logger as never),
    new AiStreamLogRedactorService(),
    {
      resolve: async () => {
        if (options.blockRefresh && ++capabilityReads > 1) {
          notifyRefresh();
          await new Promise(() => {});
        }
        return {
          skills: [],
          mcpIds: [],
          toolPermissions: options.delegateTool?.startsWith('ask_advisor')
            ? [{ kind: 'advisor', advisorAgentId: 'advisor', advisorAgent: { name: 'reviewer' } }]
            : [],
        };
      },
    } as never,
    undefined as never,
    {
      stream: async function* () {
        actions.push('copilot');
        yield { type: 'text-delta', id: 'copilot', text: 'finished' };
      },
    } as never,
    { get: () => ({ findById: async () => ({ name: 'Project', injectMemoryContext }) }) } as never,
    undefined,
    undefined,
    undefined,
    coordinator,
  );
  const snapshots: any[] = [];
  return {
    actions,
    memoryScopes,
    snapshots,
    refreshStarted,
    inspect: () => ({ providerCalls, providerRequests, modelInstances, executed }),
    run: async (abortSignal?: AbortSignal) => {
      const stream = adapter.generateStream({
        abortSignal,
        projectId,
        agent: {
          id: 'a',
          name: 'Agent',
          systemPrompt: '',
          toolUseMode: 'direct',
          executionStrategy: strategy,
          fallbackModels: options.failPrimary ? [{ id: 'fallback', name: 'fallback-model' }] : [],
          decisionModelId: options.noDecisionModel ? undefined : 'fake',
          decisionMode: options.decisionMode ?? 'authority',
          decisionPolicy: { enabledDomains: ['tool_routing', 'tool_args_closed', ...(options.memoryAction ? ['memory_routing'] : [])], maxStaleRetries: 0 },
        },
        model: { id: 'm', name: 'configured-model', ...(options.copilot ? { provider: { name: 'github-copilot-account' } } : {}) },
        userSettings: { defaultTemperature: 0, defaultTimeout: 1000 },
        parsedPrompt: [{ type: 'text', text: 'check status and summarize' }],
        history: [],
        onProviderRequest: () => {
          providerRequests++;
        },
        onContextReady: (snapshot: any) => {
          snapshots.push(snapshot);
        },
      } as never);
      const events = [];
      let next = await stream.next();
      while (!next.done) {
        events.push(next.value);
        next = await stream.next();
      }
      return { result: next.value, providerCalls, providerRequests, executed, events };
    },
  };
}

describe('real adapter execution strategies, fake backends (CRP-01/03/06/07/08/09/14)', () => {
  test('System 1 drives closed tool, escalates to configured S2, then receives the answer before DONE', async () => {
    const f = fixture(ExecutionStrategy.SYSTEM_1_FIRST);
    const output = await f.run();
    expect(output.result.text).toBe('finished');
    expect(output.providerCalls).toBe(1);
    expect(output.providerRequests).toBe(1);
    expect(f.actions.filter((action) => action !== 's1:args')).toEqual(['s1:INVOKE_TOOL', 'tool:true', 's1:SYSTEM_2', 's2', 's1:DONE']);
    expect(
      output.result.streamParts.some((part) => part.type === 'tool-result' && part.toolName === 'check' && JSON.stringify(part.output).includes('checked')),
    ).toBe(true);
    expect(f.snapshots[0].requestMetadata.executionStrategy).toEqual({ requested: 'system_1_first', effective: 'system_1_first' });
  });

  test('System 2 Only never invokes configured System 1', async () => {
    const f = fixture(ExecutionStrategy.SYSTEM_2_ONLY);
    const output = await f.run();
    expect(f.actions).toEqual(['s2']);
    expect(output.result.text).toBe('finished');
    expect(output.executed).toBe(false);
  });

  test('System 2 First still calls the model after coprocessor selection', async () => {
    const f = fixture(ExecutionStrategy.SYSTEM_2_FIRST);
    const output = await f.run();
    expect(f.actions[0]).toBe('s1:INVOKE_TOOL');
    expect(f.actions.at(-1)).toBe('s2');
    expect(output.result.text).toBe('finished');
    expect(output.providerCalls).toBe(1);
  });

  test('a model fallback receives completed tools and does not repeat their effects', async () => {
    const f = fixture(ExecutionStrategy.SYSTEM_1_FIRST, { failPrimary: true });
    const output = await f.run();
    expect(output.result.text).toBe('finished');
    expect(f.actions.filter((action) => action.startsWith('tool:'))).toEqual(['tool:true']);
    expect(output.result.streamParts.filter((part) => part.type === 'tool-result' && part.toolName === 'check')).toHaveLength(1);
    expect(f.snapshots).toHaveLength(2);
    expect(JSON.stringify(f.snapshots[1].modelInput.messages)).toContain('checked');
  });

  test('permission revocation during System 1 inference prevents a tool effect', async () => {
    const f = fixture(ExecutionStrategy.SYSTEM_1_FIRST, { revoke: true });
    const output = await f.run();
    expect(output.executed).toBe(false);
    expect(output.result.text).toBe('finished');
    expect(output.providerCalls).toBe(1);
  });

  test('schema changes during inference reject stale arguments using the refreshed Zod schema', async () => {
    const f = fixture(ExecutionStrategy.SYSTEM_1_FIRST, { changeSchema: true });
    const output = await f.run();
    expect(output.executed).toBe(false);
    expect(output.result.text).toBe('finished');
    expect(output.providerCalls).toBe(1);
  });

  test('Copilot keeps its external loop and reports the effective System 2 First fallback', async () => {
    const f = fixture(ExecutionStrategy.SYSTEM_1_FIRST, { copilot: true });
    const output = await f.run();
    expect(output.result.text).toBe('finished');
    expect(f.actions.at(-1)).toBe('copilot');
    expect(f.snapshots[0].requestMetadata.executionStrategy).toEqual({
      requested: 'system_1_first',
      effective: 'system_2_first',
      fallbackReason: 'transport_owns_loop',
    });
  });

  test('unavailable System 1 falls back and preserves the generated final answer', async () => {
    const f = fixture(ExecutionStrategy.SYSTEM_1_FIRST, { failDecision: true });
    const output = await f.run();
    expect(output.result.text).toBe('finished');
    expect(output.providerCalls).toBe(1);
    expect(output.executed).toBe(false);
  });
});

describe('System 1 Only shares the adapter loop without resolving System 2 (CRP-29/30/32/33/37)', () => {
  test.each([false, true])('closed action works even with Copilot configuration=%s', async (copilot) => {
    const f = fixture(ExecutionStrategy.SYSTEM_1_ONLY, { copilot });
    const output = await f.run();
    expect(f.inspect()).toEqual({ providerCalls: 0, providerRequests: 0, modelInstances: 0, executed: true });
    expect(f.actions.filter((action) => action !== 's1:args')).toEqual(['s1:INVOKE_TOOL', 'tool:true', 's1:DONE']);
    expect(output.result.streamParts.filter((part) => part.type === 'tool-result')).toMatchObject([
      { toolName: 'check', output: { status: 'checked', enabled: true } },
    ]);
    expect(f.snapshots[0].requestMetadata.executionStrategy).toEqual({ requested: 'system_1_only', effective: 'system_1_only' });
  });

  test.each([
    { failDecision: true },
    { revoke: true },
    { changeSchema: true },
    { delegateTool: 'spawn_subagent' },
    { delegateTool: 'ask_advisor_reviewer' },
    { decisionMode: 'shadow' },
    { decisionMode: 'none' },
    { noDecisionModel: true },
  ])('fails closed without provider fallback or child effects: %j', async (options) => {
    const f = fixture(ExecutionStrategy.SYSTEM_1_ONLY, { ...options, failPrimary: true });
    await expect(f.run()).rejects.toThrow('SYSTEM_1_ONLY_UNSUPPORTED');
    expect(f.inspect()).toEqual({ providerCalls: 0, providerRequests: 0, modelInstances: 0, executed: false });
    expect(f.actions.some((action) => ['s2', 'child', 'copilot'].includes(action))).toBe(false);
  });

  test('cancellation interrupts closed execution before a blocked refresh can act', async () => {
    const f = fixture(ExecutionStrategy.SYSTEM_1_ONLY, { blockRefresh: true });
    const controller = new AbortController();
    const pending = f.run(controller.signal);
    await f.refreshStarted;
    controller.abort(new Error('cancel closed refresh'));
    await expect(pending).rejects.toThrow('cancel closed refresh');
    expect(f.inspect()).toEqual({ providerCalls: 0, providerRequests: 0, modelInstances: 0, executed: false });
  });
});

for (const delegateTool of ['spawn_subagent', 'ask_advisor_reviewer']) {
  test(`System 1 regains control after ${delegateTool}, preserving child progress and correlated result`, async () => {
    const f = fixture(ExecutionStrategy.SYSTEM_1_FIRST, { delegateTool });
    const output = await f.run();
    expect(f.actions.filter((action) => action !== 's1:args')).toEqual(['s1:INVOKE_TOOL', 's2', 'child', 's1:DONE']);
    expect(output.providerCalls).toBe(1);
    expect(output.events.filter((part) => part.type === 'subagent-text-delta')).toEqual([
      { type: 'subagent-text-delta', subagentId: 'child', depth: 1, text: 'progress' },
    ]);
    expect(output.result.streamParts.filter((part) => part.type === 'tool-result')).toEqual([
      expect.objectContaining({ toolCallId: 'child-call', toolName: delegateTool, output: 'delegated result' }),
    ]);
  });
}

test('cancel interrupts the initial capability refresh before any backend or tool call', async () => {
  const f = fixture(ExecutionStrategy.SYSTEM_1_FIRST, { blockRefresh: true });
  const controller = new AbortController();
  const pending = f.run(controller.signal);
  await f.refreshStarted;
  controller.abort(new Error('cancel pending refresh'));
  await expect(Promise.race([pending, new Promise((_, reject) => setTimeout(() => reject(new Error('refresh remained blocked')), 100))])).rejects.toThrow(
    'cancel pending refresh',
  );
  expect(f.actions).toEqual([]);
});

for (const strategy of [ExecutionStrategy.SYSTEM_1_FIRST, ExecutionStrategy.SYSTEM_2_FIRST]) {
  test(`${strategy} omits project memory when injection is disabled`, async () => {
    const f = fixture(strategy, { memoryDisabled: true });
    await f.run();
    expect(f.memoryScopes.length).toBeGreaterThan(0);
    expect(f.memoryScopes.every((scopes) => scopes.length === 0)).toBe(true);
  });
}
test('System 1 rejects an action if the project disables memory during inference', async () => {
  const f = fixture(ExecutionStrategy.SYSTEM_1_FIRST, { revokeMemory: true });
  const output = await f.run();
  expect(f.memoryScopes[0]).toEqual(['PROJECT']);
  expect(output.executed).toBe(false);
  expect(output.result.text).toBe('finished');
});

// A domain plan is not an executed memory action, even if another tool is executable.
test('System 1 Only rejects a memory plan lacking a closed executor instead of silently executing another action', async () => {
  const f = fixture(ExecutionStrategy.SYSTEM_1_ONLY, { memoryAction: true });
  await expect(f.run()).rejects.toMatchObject({ code: 'SYSTEM_1_ONLY_UNSUPPORTED', reason: 'unsupported_executor' });
  expect(f.inspect()).toEqual({ providerCalls: 0, providerRequests: 0, modelInstances: 0, executed: false });
});
