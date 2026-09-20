import { describe, expect, it } from 'bun:test';
import { modelMessageSchema } from 'ai';
import { ConversationHistoryWindowService } from '@/server/lilka/messages/domain/services/conversation-history-window.service';
import { AiAdapter } from '@/server/lilka/messages/outbound/adapters/ai.adapter';
import { AiStreamMapper } from '@/server/lilka/messages/outbound/mappers/ai-stream.mapper';
import { AiStreamLogRedactorService } from '@/server/lilka/messages/outbound/services/ai-stream-log-redactor.service';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import { formattedKnowledgeFixture } from '../../../../../../../utils/knowledge-context.fixture';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('AiAdapter', () => {
  const progressiveInstructions = {
    queryToolInstructions: async () => 'progressive tool instructions',
    querySkillInstructions: async () => 'progressive skill instructions',
  } as any;
  const historyWindow = new ConversationHistoryWindowService(
    {
      lilkaAiHistoryMaxMessages: 40,
      lilkaAiHistoryContextReserveTokens: 1024,
    } as any,
    createPinoLoggerMock() as any,
  );
  const defaultBindingResolver = {
    resolve: async (_agentId: string) => ({ skills: [], mcpIds: [], toolPermissions: [] }),
  };
  const createAdapter = (overrides?: {
    logger?: ReturnType<typeof createPinoLoggerMock>;
    mapper?: AiStreamMapper;
    toolSetBuilder?: unknown;
    bindingResolver?: { resolve: (agentId: string) => Promise<{ skills: unknown[]; mcpIds: string[]; toolPermissions: unknown[] }> };
  }) =>
    new AiAdapter(
      (overrides?.logger ?? createPinoLoggerMock()) as any,
      { getModelInstance: () => ({}), getModelInstanceAsync: async () => ({}) } as any,
      (overrides?.toolSetBuilder ?? { buildToolSet: () => ({}) }) as any,
      { executeSubagentStream: () => {}, executeTeamStream: () => {} } as any,
      { consultAdvisorStream: () => {} } as any,
      progressiveInstructions,
      overrides?.mapper ?? new AiStreamMapper(),
      historyWindow,
      new AiStreamLogRedactorService(),
      (overrides?.bindingResolver ?? defaultBindingResolver) as any,
    );

  it('preserves a structured provider error message after fallback is exhausted', async () => {
    const mapper = new AiStreamMapper();
    const providerError = { message: 'System message must be at the beginning.' };
    mapper.buildStreamResult = () =>
      ({
        fullStream: (async function* () {
          yield { type: 'error', error: providerError };
        })(),
        text: Promise.resolve(''),
      }) as any;
    const adapter = createAdapter({ mapper });
    let failure: unknown;
    try {
      for await (const _chunk of adapter.generateStream({
        agent: { id: 'agent-1', name: 'Agent', systemPrompt: '' },
        userSettings: { id: 'settings-1', defaultTemperature: 0, defaultTimeout: 1000 },
        parsedPrompt: [{ type: 'text', text: 'hello' }],
        history: [],
        model: { id: 'model-1', name: 'model' },
        taskId: 'task-1',
      } as any)) {
      }
    } catch (error) {
      failure = error;
    }
    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toBe(providerError.message);
    expect((failure as Error).cause).toBe(providerError);
  });

  it('passes active execution context to direct and discovery subagents', async () => {
    const seen: any[] = [];
    const mapper = new AiStreamMapper();
    mapper.buildStreamResult = () =>
      ({
        fullStream: (async function* () {
          yield { type: 'tool-call', toolCallId: 'child-call', toolName: 'spawn_subagent', input: { prompt: 'read history', systemPrompt: 'scoped' } };
        })(),
        text: Promise.resolve(''),
      }) as any;
    let discovery: any;
    const adapter = createAdapter({
      mapper,
      toolSetBuilder: {
        buildToolSet: async (_permissions: any, options: any) => {
          discovery = options.subagentDiscovery;
          return {};
        },
      },
    });
    (adapter as any).subagentExecutor = {
      // biome-ignore lint/correctness/useYield: The stream fixture intentionally completes or fails before emitting any chunks.
      executeSubagentStream: async function* (params: any) {
        seen.push(params);
        return { text: 'child result' };
      },
    };
    for await (const _chunk of adapter.generateStream({
      agent: { id: 'global-agent', name: 'Global', scopeProjectId: null, systemPrompt: '' },
      userSettings: { id: 'settings-1', defaultTemperature: 0, defaultTimeout: 1000 },
      parsedPrompt: [{ type: 'text', text: 'delegate' }],
      history: [],
      model: { id: 'model-1', name: 'model' },
      projectId: 'active-project',
      conversationId: 'active-conversation',
      userProfileId: 'active-user',
      traceId: 'active-trace',
      generationRunId: 'active-run',
    } as any)) {
    }
    await discovery.executeSubagent('spawn_subagent', { prompt: 'read history', systemPrompt: 'scoped' });
    expect(seen).toHaveLength(2);
    for (const params of seen)
      expect(params.executionContext).toEqual({
        projectId: 'active-project',
        conversationId: 'active-conversation',
        userProfileId: 'active-user',
        traceId: 'active-trace',
        generationRunId: 'active-run',
        currentDepth: 0,
        maxDepth: 3,
        ancestorDeniedEngines: undefined,
      });
  });

  it('intercepts a per-advisor tool-call and routes it to the advisor executor with the bound id', async () => {
    const seen: any[] = [];
    const mapper = new AiStreamMapper();
    mapper.buildStreamResult = () =>
      ({
        fullStream: (async function* () {
          yield {
            type: 'tool-call',
            toolCallId: 'advisor-call',
            toolName: 'ask_advisor_researcher',
            input: { question: 'How do I fix this?', context: 'stack trace' },
          };
        })(),
        text: Promise.resolve(''),
      }) as any;
    const adapter = createAdapter({
      mapper,
      // The caller has a granted advisor permission -> the binding maps ask_advisor_researcher -> advisor-1.
      bindingResolver: {
        resolve: async () => ({
          toolPermissions: [{ kind: 'advisor', advisorAgentId: 'advisor-1', advisorAgent: { id: 'advisor-1', name: 'Researcher' } }],
          skills: [],
          mcpIds: [],
        }),
      },
      toolSetBuilder: { buildToolSet: async () => ({}) },
    });
    (adapter as any).advisorExecutor = {
      consultAdvisorStream: async function* (params: any) {
        seen.push(params);
        yield { type: 'advisor-start', advisorSessionId: 's', advisorId: params.advisorRef.id, advisorName: 'A', depth: params.depth };
        return { text: 'advisor answer', advisorId: params.advisorRef.id };
      },
    };
    for await (const _chunk of adapter.generateStream({
      agent: { id: 'caller-agent', name: 'Caller', scopeProjectId: null, systemPrompt: '' },
      userSettings: { id: 'settings-1', defaultTemperature: 0, defaultTimeout: 1000 },
      parsedPrompt: [{ type: 'text', text: 'ask' }],
      history: [],
      model: { id: 'model-1', name: 'model' },
      projectId: 'active-project',
      conversationId: 'active-conversation',
      userProfileId: 'active-user',
      traceId: 'active-trace',
      generationRunId: 'active-run',
    } as any)) {
    }

    expect(seen.length).toBeGreaterThanOrEqual(1);
    expect(seen[0].advisorRef).toEqual({ id: 'advisor-1' });
    expect(seen[0].question).toBe('How do I fix this?');
    expect(seen[0].context).toBe('stack trace');
    expect(seen[0].depth).toBe(1);
    expect(seen[0].executionContext).toEqual({
      projectId: 'active-project',
      conversationId: 'active-conversation',
      userProfileId: 'active-user',
      traceId: 'active-trace',
      generationRunId: 'active-run',
      currentDepth: 0,
      maxDepth: 3,
      ancestorDeniedEngines: undefined,
    });
  });

  it('does not expose advisor/subagent (intercepted) tools to a github-copilot caller', async () => {
    let buildOptions: any;
    const mapper = new AiStreamMapper();
    mapper.buildStreamResult = () => ({ fullStream: (async function* () {})(), text: Promise.resolve('') }) as any;
    const adapter = createAdapter({
      mapper,
      toolSetBuilder: {
        buildToolSet: async (_permissions: any, options: any) => {
          buildOptions = options;
          return {};
        },
      },
    });
    // Avoid the real Copilot stream path; we only assert the tool-set options here.
    (adapter as any).buildStreamResult = async () => ({ fullStream: (async function* () {})(), text: Promise.resolve('') });
    try {
      for await (const _chunk of adapter.generateStream({
        agent: { id: 'copilot-agent', name: 'Copilot', scopeProjectId: null, systemPrompt: '' },
        userSettings: { id: 'settings-1', defaultTimeout: 1000 },
        parsedPrompt: [{ type: 'text', text: 'hi' }],
        history: [],
        model: { id: 'model-1', name: 'gpt', provider: { name: 'github-copilot-account' } },
      } as any)) {
      }
    } catch {
      // An empty stubbed stream throws "no meaningful output"; irrelevant to this assertion.
    }
    // Declaration-only intercepted tools would crash the Copilot stream, so they are withheld.
    expect(buildOptions.subagentToolNames).toEqual([]);
  });

  it('does not execute an invalid or unadvertised subagent call', async () => {
    let delegated = 0;
    const mapper = new AiStreamMapper();
    mapper.buildStreamResult = () =>
      ({
        fullStream: (async function* () {
          yield {
            type: 'tool-call',
            toolCallId: 'invalid-child',
            toolName: 'spawn_subagent',
            input: { prompt: 'forbidden', systemPrompt: 'forbidden' },
            invalid: true,
            error: new Error('Tool not available'),
          };
        })(),
        text: Promise.resolve(''),
      }) as any;
    const adapter = createAdapter({ mapper });
    (adapter as any).subagentExecutor = {
      // biome-ignore lint/correctness/useYield: The stream fixture intentionally completes or fails before emitting any chunks.
      executeSubagentStream: async function* () {
        delegated++;
        return { text: 'must not execute' };
      },
    };
    try {
      for await (const _chunk of adapter.generateStream({
        agent: { id: 'agent', name: 'Agent', systemPrompt: '' },
        userSettings: { id: 'settings', defaultTimeout: 1000 },
        parsedPrompt: [{ type: 'text', text: 'hello' }],
        history: [],
        model: { id: 'model', name: 'model' },
      } as any)) {
      }
    } catch {}
    expect(delegated).toBe(0);
  });

  it('creates an instance with generateStream method', () => {
    const adapter = createAdapter();

    expect(typeof adapter.generateStream).toBe('function');
  });

  it('builds progressive discovery tools even when the agent has no tool permissions', async () => {
    let buildCall: { permissions: unknown[]; options?: { subagentToolNames?: string[]; mcpPermissions?: unknown[] } } | undefined;
    const adapter = new AiAdapter(
      createPinoLoggerMock() as any,
      {
        getModelInstance: () =>
          ({
            specificationVersion: 'v3',
            provider: 'test',
            modelId: 'test-model',
            supportedUrls: {},
            doGenerate: async () => {
              throw new Error('not used');
            },
            doStream: async () => {
              return {
                stream: new ReadableStream({
                  start(controller) {
                    controller.enqueue({ type: 'stream-start', warnings: [] });
                    controller.enqueue({ type: 'finish', usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 }, finishReason: 'stop' });
                    controller.close();
                  },
                }),
              };
            },
          }) as any,
        getModelInstanceAsync: async () =>
          ({
            specificationVersion: 'v3',
            provider: 'test',
            modelId: 'test-model',
            supportedUrls: {},
            doGenerate: async () => {
              throw new Error('not used');
            },
            doStream: async () => {
              return {
                stream: new ReadableStream({
                  start(controller) {
                    controller.enqueue({ type: 'stream-start', warnings: [] });
                    controller.enqueue({ type: 'finish', usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 }, finishReason: 'stop' });
                    controller.close();
                  },
                }),
              };
            },
          }) as any,
      } as any,
      {
        buildToolSet: (permissions: unknown[], options?: { subagentToolNames?: string[] }) => {
          buildCall = { permissions, options };
          return {};
        },
      } as any,
      { executeSubagentStream: () => {}, executeTeamStream: () => {} } as any,
      { consultAdvisorStream: () => {} } as any,
      progressiveInstructions,
      new AiStreamMapper(),
      historyWindow,
      new AiStreamLogRedactorService(),
      defaultBindingResolver as any,
    );

    const stream = adapter.generateStream({
      agent: { id: 'agent-1', name: 'Agent', systemPrompt: '', toolPermissions: [] },
      userSettings: { id: 'settings-1', defaultTemperature: 0.2, defaultTimeout: 1000 },
      parsedPrompt: [{ type: 'text', text: 'hello' }],
      history: [],
      model: { id: 'model-1', name: 'test-model' },
    } as any);

    await stream.next();

    expect(buildCall?.permissions).toEqual([]);
    expect(buildCall?.options).toMatchObject({ subagentToolNames: ['spawn_subagent', 'spawn_subagent_team', 'submit_result', 'ask_parent'] });
  });

  it('passes agent capability options into the executable tool set', async () => {
    let buildCall:
      | { permissions: unknown[]; options?: { subagentToolNames?: string[]; toolUseMode?: string; skillUseMode?: string; skillRefs?: string[] } }
      | undefined;
    const adapter = new AiAdapter(
      createPinoLoggerMock() as any,
      {
        getModelInstance: () =>
          ({
            specificationVersion: 'v3',
            provider: 'test',
            modelId: 'test-model',
            supportedUrls: {},
            doGenerate: async () => {
              throw new Error('not used');
            },
            doStream: async () => ({
              stream: new ReadableStream({
                start(controller) {
                  controller.enqueue({ type: 'stream-start', warnings: [] });
                  controller.enqueue({ type: 'finish', usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 }, finishReason: 'stop' });
                  controller.close();
                },
              }),
            }),
          }) as any,
        getModelInstanceAsync: async () =>
          ({
            specificationVersion: 'v3',
            provider: 'test',
            modelId: 'test-model',
            supportedUrls: {},
            doGenerate: async () => {
              throw new Error('not used');
            },
            doStream: async () => ({
              stream: new ReadableStream({
                start(controller) {
                  controller.enqueue({ type: 'stream-start', warnings: [] });
                  controller.enqueue({ type: 'finish', usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 }, finishReason: 'stop' });
                  controller.close();
                },
              }),
            }),
          }) as any,
      } as any,
      {
        buildToolSet: (
          permissions: unknown[],
          options?: { subagentToolNames?: string[]; toolUseMode?: string; skillUseMode?: string; skillRefs?: string[] },
        ) => {
          buildCall = { permissions, options };
          return {};
        },
      } as any,
      { executeSubagentStream: () => {}, executeTeamStream: () => {} } as any,
      { consultAdvisorStream: () => {} } as any,
      progressiveInstructions,
      new AiStreamMapper(),
      historyWindow,
      new AiStreamLogRedactorService(),
      {
        resolve: async () => ({
          skills: [{ id: 'skill-1', name: 'Research', description: 'Research', files: [] }],
          mcpIds: [],
          toolPermissions: [{ id: 'permission-1', tool: { name: 'search_tools' } }],
        }),
      } as any,
    );

    const stream = adapter.generateStream({
      agent: {
        id: 'agent-1',
        name: 'Agent',
        systemPrompt: '',
        toolUseMode: AgentCapabilityMode.DISCOVERY,
        skillUseMode: AgentCapabilityMode.DIRECT,
      },
      userSettings: { id: 'settings-1', defaultTemperature: 0.2, defaultTimeout: 1000 },
      parsedPrompt: [{ type: 'text', text: 'hello' }],
      history: [],
      model: { id: 'model-1', name: 'test-model' },
      taskId: 'task-1',
    } as any);

    await stream.next();

    expect(buildCall?.permissions).toEqual([{ id: 'permission-1', tool: { name: 'search_tools' } }]);
    expect(buildCall?.options).toMatchObject({
      toolUseMode: AgentCapabilityMode.DISCOVERY,
      skillUseMode: AgentCapabilityMode.DIRECT,
      skillRefs: ['skill-1', 'Research'],
      subagentToolNames: ['spawn_subagent', 'spawn_subagent_team', 'submit_result', 'ask_parent'],
    });
  });

  it('streams mapped chunks and redacts tool payloads from logs without a provider stream', async () => {
    const logger = createPinoLoggerMock();
    const mapper = new AiStreamMapper();
    mapper.buildStreamResult = () =>
      ({
        fullStream: (async function* () {
          yield { type: 'tool-call', toolCallId: 'call-1', toolName: 'read_file', input: { path: '/secret/file.txt', token: 'sk-live-secret' } };
          yield { type: 'tool-result', toolCallId: 'call-1', toolName: 'read_file', output: 'raw file output' };
          yield { type: 'tool-error', toolCallId: 'call-2', toolName: 'bash', error: new Error('raw command stderr') };
          yield { type: 'text-delta', text: 'done' };
          yield { type: 'finish', finishReason: 'stop', totalUsage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 } };
        })(),
        text: Promise.resolve(''),
      }) as any;
    const adapter = createAdapter({ logger, mapper });

    const stream = adapter.generateStream({
      agent: { id: 'agent-1', name: 'Agent', systemPrompt: '' },
      userSettings: { id: 'settings-1', defaultTemperature: 0.2, defaultTimeout: 1000 },
      parsedPrompt: [{ type: 'text', text: 'hello' }],
      history: [],
      model: { id: 'model-1', name: 'test-model' },
      taskId: 'task-1',
    } as any);

    const chunks: unknown[] = [];
    let next = await stream.next();
    while (!next.done) {
      chunks.push(next.value);
      next = await stream.next();
    }

    expect(chunks).toHaveLength(5);
    const times = chunks.slice(0, 3).map((chunk) => Date.parse((chunk as { occurredAt: string }).occurredAt));
    expect(times.every(Number.isFinite)).toBe(true);
    expect(times[1]).toBeGreaterThanOrEqual(times[0]);
    expect(times[2]).toBeGreaterThanOrEqual(times[1]);
    expect(chunks[0]).toEqual({
      type: 'tool-call',
      toolCallId: 'call-1',
      toolName: 'read_file',
      input: { path: '/secret/file.txt', token: 'sk-live-secret' },
      occurredAt: expect.any(String),
    });
    expect(chunks[1]).toEqual({ type: 'tool-result', toolCallId: 'call-1', toolName: 'read_file', output: 'raw file output', occurredAt: expect.any(String) });
    expect(chunks[2]).toMatchObject({ type: 'tool-error', toolCallId: 'call-2', toolName: 'bash' });
    expect((chunks[2] as { error: Error }).error.message).toBe('raw command stderr');
    expect(chunks[3]).toEqual({ type: 'text-delta', text: 'done' });
    expect(chunks[4]).toMatchObject({
      type: 'finish',
      finishReason: 'stop',
      totalUsage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
    });
    expect(next.value).toMatchObject({ text: 'done', usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 }, finishReason: 'stop' });

    const infoLogs = (logger.info.mock.calls as unknown[][]).map(([message]) => String(message)).join('\n');
    expect(infoLogs).toContain('[stream:tool-call] id="call-1" tool="read_file" input={"type":"object","keys":["path","token"]}');
    expect(infoLogs).toContain('[stream:tool-result] id="call-1" tool="read_file" output={"type":"string","length":15}');
    expect(infoLogs).toContain('[stream:tool-error] id="call-2" tool="bash" error={"type":"error","name":"Error"}');
    expect(infoLogs).not.toContain('/secret/file.txt');
    expect(infoLogs).not.toContain('sk-live-secret');
    expect(infoLogs).not.toContain('raw file output');
    expect(infoLogs).not.toContain('raw command stderr');
  });

  it('completes a deterministic provider tool-call, tool-result, and final-response cycle', async () => {
    const mapper = new AiStreamMapper();
    mapper.buildStreamResult = (input) => {
      const execute = (input.tools as any).custom_echo.execute as (args: unknown) => Promise<unknown>;
      return {
        fullStream: (async function* () {
          const args = { value: 'verified' };
          yield { type: 'tool-call', toolCallId: 'custom-1', toolName: 'custom_echo', input: args };
          const output = await execute(args);
          yield { type: 'tool-result', toolCallId: 'custom-1', toolName: 'custom_echo', output };
          yield { type: 'text-delta', text: `Final: ${(output as { echo: string }).echo}` };
          yield { type: 'finish', finishReason: 'stop', totalUsage: { inputTokens: 2, outputTokens: 3, totalTokens: 5 } };
        })(),
        text: Promise.resolve('Final: verified'),
      } as any;
    };
    const adapter = createAdapter({
      mapper,
      toolSetBuilder: {
        buildToolSet: () => ({
          custom_echo: {
            description: 'Echo a validated value',
            inputSchema: { type: 'object', properties: { value: { type: 'string' } }, required: ['value'] },
            execute: async ({ value }: { value: string }) => ({ echo: value }),
          },
        }),
      },
    });

    const stream = adapter.generateStream({
      agent: { id: 'agent-1', name: 'Agent', systemPrompt: '' },
      userSettings: { id: 'settings-1', defaultTemperature: 0.2, defaultTimeout: 1000 },
      parsedPrompt: [{ type: 'text', text: 'echo verified' }],
      history: [],
      model: { id: 'model-1', name: 'test-model' },
    } as any);
    const chunks: any[] = [];
    let next = await stream.next();
    while (!next.done) {
      chunks.push(next.value);
      next = await stream.next();
    }

    expect(chunks).toContainEqual({
      type: 'tool-call',
      toolCallId: 'custom-1',
      toolName: 'custom_echo',
      input: { value: 'verified' },
      occurredAt: expect.any(String),
    });
    expect(chunks).toContainEqual({
      type: 'tool-result',
      toolCallId: 'custom-1',
      toolName: 'custom_echo',
      output: { echo: 'verified' },
      occurredAt: expect.any(String),
    });
    expect(chunks).toContainEqual({ type: 'text-delta', text: 'Final: verified' });
    expect(next.value).toMatchObject({ text: 'Final: verified', finishReason: 'stop' });
  });

  it('separates model input from request metadata and incrementally reports causal stream parts', async () => {
    const mapper = new AiStreamMapper();
    mapper.buildStreamResult = () =>
      ({
        fullStream: (async function* () {
          yield { type: 'tool-call', toolCallId: 'call-1', toolName: 'read_file', input: { path: 'a.ts' } };
          yield { type: 'tool-error', toolCallId: 'call-1', toolName: 'read_file', error: new Error('not found') };
          yield { type: 'finish', finishReason: 'stop', totalUsage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 } };
        })(),
        text: Promise.resolve(''),
      }) as any;
    const adapter = createAdapter({
      mapper,
      toolSetBuilder: {
        buildToolSet: () => ({
          read_file: {
            description: 'Read a file',
            inputSchema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
          },
        }),
      },
    });
    let context: Record<string, unknown> | null = null;
    const parts: Array<{ type: string; reference: string; attempt: number }> = [];
    const stream = adapter.generateStream({
      agent: {
        id: 'agent-1',
        name: 'Agent',
        systemPrompt: 'System',
        toolUseMode: AgentCapabilityMode.DIRECT,
        skillUseMode: AgentCapabilityMode.DIRECT,
        mcpUseMode: AgentCapabilityMode.DIRECT,
        temperature: 0.25,
      },
      userSettings: { id: 'settings-1', defaultTemperature: 0.2, defaultTimeout: 1000 },
      parsedPrompt: [{ type: 'text', text: 'hello' }],
      history: [],
      model: {
        id: 'model-1',
        name: 'test-model',
        contextWindow: 16_000,
        provider: { name: 'lmstudio', baseUrl: 'http://127.0.0.1:1234/v1', apiKey: 'secret-not-in-envelope' },
      },
      taskId: 'task-1',
      modelCallId: 'journal-call-1',
      onContextReady: (snapshot) => {
        context = snapshot;
      },
      onStreamPart: (part, reference, attempt) => {
        parts.push({ type: part.type, reference, attempt: attempt.attempt });
      },
    } as any);

    try {
      let next = await stream.next();
      while (!next.done) next = await stream.next();
    } catch (error) {
      expect((error as Error).message).toContain('read_file');
    }

    expect(context).toMatchObject({ requestMetadata: { callSettings: { temperature: 0.25 } } });
    expect((context as any).modelInput.tools[0]).toMatchObject({
      name: 'read_file',
      description: 'Read a file',
      parameters: { type: 'object', required: ['path'] },
    });
    expect(JSON.stringify(context)).not.toContain('secret-not-in-envelope');
    expect((context as any).requestMetadata).toMatchObject({
      model: { id: 'model-1', name: 'test-model' },
      providerEnvelope: { providerName: 'lmstudio', toolChoice: 'auto' },
      effectivePermissions: { toolUseMode: AgentCapabilityMode.DIRECT },
      modelCallId: 'journal-call-1',
    });
    const modelCallId = 'journal-call-1';
    expect(parts).toContainEqual({ type: 'tool-call', reference: `${modelCallId}:stream:tool-call:call-1`, attempt: 1 });
    expect(parts).toContainEqual({ type: 'tool-error', reference: `${modelCallId}:stream:tool-error:call-1`, attempt: 1 });
  });

  it('replays user, assistant reasoning, tool calls, tool results, and visible response with protocol-native roles', async () => {
    let buildInput: Parameters<AiStreamMapper['buildStreamResult']>[0] | undefined;
    const mapper = new AiStreamMapper();
    mapper.buildStreamResult = (input) => {
      buildInput = input;
      return {
        fullStream: (async function* () {
          yield { type: 'text-delta', text: 'next answer' };
          yield { type: 'finish', finishReason: 'stop', totalUsage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 } };
        })(),
        text: Promise.resolve(''),
      } as any;
    };
    const adapter = createAdapter({ mapper });

    const stream = adapter.generateStream({
      agent: { id: 'agent-1', name: 'Agent', systemPrompt: '' },
      userSettings: { id: 'settings-1', defaultTemperature: 0.2, defaultTimeout: 1000 },
      parsedPrompt: [{ type: 'text', text: 'continue' }],
      history: [
        {
          id: 'm-0',
          role: MessageRole.USER,
          content: [{ type: 'text', text: 'inspect a.ts' }],
          input: 'inspect a.ts',
        },
        {
          id: 'm-1',
          role: MessageRole.ASSISTANT,
          content: 'final answer',
          output: 'final answer',
          streamParts: [
            { type: 'reasoning-delta', text: 'first thought. ' },
            { type: 'tool-call', toolCallId: 'tool-1', toolName: 'read_file', input: { path: 'a.ts' } },
            { type: 'tool-result', toolCallId: 'tool-1', toolName: 'read_file', output: 'file content' },
            { type: 'reasoning-delta', text: 'second thought.' },
            { type: 'text-delta', text: 'final answer' },
          ],
        },
      ],
      model: { id: 'model-1', name: 'test-model' },
      taskId: 'task-1',
    } as any);

    let next = await stream.next();
    while (!next.done) next = await stream.next();

    expect(buildInput?.messages).toEqual([
      { role: 'user', content: [{ type: 'text', text: 'inspect a.ts' }] },
      {
        role: 'assistant',
        content: [
          { type: 'reasoning', text: 'first thought. ' },
          { type: 'tool-call', toolCallId: 'tool-1', toolName: 'read_file', input: { path: 'a.ts' } },
        ],
      },
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'tool-1',
            toolName: 'read_file',
            output: { type: 'text', value: 'file content' },
          },
        ],
      },
      {
        role: 'assistant',
        content: [
          { type: 'reasoning', text: 'second thought.' },
          { type: 'text', text: 'final answer' },
        ],
      },
      { role: 'user', content: 'continue' },
    ]);
    for (const message of buildInput?.messages ?? []) {
      expect(modelMessageSchema.safeParse(message).success).toBe(true);
    }
  });

  it('falls back to the next model when the primary model hits a rate limit before output', async () => {
    const mapper = new AiStreamMapper();
    const attempts: string[] = [];
    mapper.buildStreamResult = (input) => {
      const modelId = (input.model as { modelId?: string }).modelId ?? 'unknown';
      attempts.push(modelId);
      return {
        fullStream:
          modelId === 'primary-model'
            ? (async function* () {
                yield { type: 'error', error: { status: 429, message: 'rate limit exceeded' } };
              })()
            : (async function* () {
                yield { type: 'text-delta', text: 'fallback response' };
                yield { type: 'finish', finishReason: 'stop', totalUsage: { inputTokens: 1, outputTokens: 2, totalTokens: 3 } };
              })(),
        text: Promise.resolve(''),
      } as any;
    };
    const adapter = new AiAdapter(
      createPinoLoggerMock() as any,
      {
        getModelInstanceAsync: async (config: { name: string }) =>
          ({
            specificationVersion: 'v3',
            provider: 'test',
            modelId: config.name,
            supportedUrls: {},
          }) as any,
      } as any,
      { buildToolSet: () => ({}) } as any,
      { executeSubagentStream: () => {}, executeTeamStream: () => {} } as any,
      { consultAdvisorStream: () => {} } as any,
      progressiveInstructions,
      mapper,
      historyWindow,
      new AiStreamLogRedactorService(),
      defaultBindingResolver as any,
    );

    const stream = adapter.generateStream({
      agent: {
        id: 'agent-1',
        name: 'Agent',
        systemPrompt: '',
        fallbackModels: [{ id: 'fallback-1', name: 'fallback-model' }],
      },
      userSettings: {
        id: 'settings-1',
        defaultTemperature: 0.2,
        defaultTimeout: 1000,
        defaultMaxTokens: null,
        defaultTopP: null,
        defaultPresencePenalty: null,
        defaultFrequencyPenalty: null,
      },
      parsedPrompt: [{ type: 'text', text: 'hello' }],
      history: [],
      model: { id: 'primary-1', name: 'primary-model' },
      taskId: 'task-1',
    } as any);

    const chunks: unknown[] = [];
    let next = await stream.next();
    while (!next.done) {
      chunks.push(next.value);
      next = await stream.next();
    }

    expect(attempts).toEqual(['primary-model', 'fallback-model']);
    expect(chunks).toContainEqual({ type: 'text-delta', text: 'fallback response' });
    expect(next.value).toMatchObject({ text: 'fallback response', usage: { inputTokens: 1, outputTokens: 2, totalTokens: 3 } });
  });

  it('falls back to the next model when the primary model fails with a provider ModelError before output', async () => {
    const mapper = new AiStreamMapper();
    const attempts: string[] = [];
    mapper.buildStreamResult = (input) => {
      const modelId = (input.model as { modelId?: string }).modelId ?? 'unknown';
      attempts.push(modelId);
      return {
        fullStream:
          modelId === 'primary-model'
            ? (async function* () {
                yield {
                  type: 'error',
                  error: new Error('Free promotion has ended for Qwen3.6 Plus Free'),
                };
              })()
            : (async function* () {
                yield { type: 'text-delta', text: 'fallback after model error' };
                yield { type: 'finish', finishReason: 'stop', totalUsage: { inputTokens: 2, outputTokens: 3, totalTokens: 5 } };
              })(),
        text: Promise.resolve(''),
      } as any;
    };
    const adapter = new AiAdapter(
      createPinoLoggerMock() as any,
      {
        getModelInstanceAsync: async (config: { name: string }) =>
          ({
            specificationVersion: 'v3',
            provider: 'test',
            modelId: config.name,
            supportedUrls: {},
          }) as any,
      } as any,
      { buildToolSet: () => ({}) } as any,
      { executeSubagentStream: () => {}, executeTeamStream: () => {} } as any,
      { consultAdvisorStream: () => {} } as any,
      progressiveInstructions,
      mapper,
      historyWindow,
      new AiStreamLogRedactorService(),
      defaultBindingResolver as any,
    );

    const stream = adapter.generateStream({
      agent: {
        id: 'agent-1',
        name: 'Agent',
        systemPrompt: '',
        fallbackModels: [{ id: 'fallback-1', name: 'fallback-model' }],
      },
      userSettings: {
        id: 'settings-1',
        defaultTemperature: 0.2,
        defaultTimeout: 1000,
        defaultMaxTokens: null,
        defaultTopP: null,
        defaultPresencePenalty: null,
        defaultFrequencyPenalty: null,
      },
      parsedPrompt: [{ type: 'text', text: 'hello' }],
      history: [],
      model: { id: 'primary-1', name: 'primary-model' },
      taskId: 'task-1',
    } as any);

    const chunks: unknown[] = [];
    let next = await stream.next();
    while (!next.done) {
      chunks.push(next.value);
      next = await stream.next();
    }

    expect(attempts).toEqual(['primary-model', 'fallback-model']);
    expect(chunks).toContainEqual({ type: 'text-delta', text: 'fallback after model error' });
    expect(next.value).toMatchObject({ text: 'fallback after model error', usage: { inputTokens: 2, outputTokens: 3, totalTokens: 5 } });
  });

  it('falls back when the primary model emits reasoning before a provider server_error', async () => {
    const mapper = new AiStreamMapper();
    const attempts: string[] = [];
    mapper.buildStreamResult = (input) => {
      const modelId = (input.model as { modelId?: string }).modelId ?? 'unknown';
      attempts.push(modelId);
      return {
        fullStream:
          modelId === 'primary-model'
            ? (async function* () {
                yield { type: 'reasoning-delta', text: 'partial reasoning' };
                yield {
                  type: 'error',
                  error: new Error('server_error: Error from provider (Console): Upstream request failed: Endpoint is unavailable.'),
                };
              })()
            : (async function* () {
                yield { type: 'text-delta', text: 'fallback completed' };
                yield { type: 'finish', finishReason: 'stop', totalUsage: { inputTokens: 2, outputTokens: 2, totalTokens: 4 } };
              })(),
        text: Promise.resolve(''),
      } as any;
    };
    const adapter = new AiAdapter(
      createPinoLoggerMock() as any,
      {
        getModelInstanceAsync: async (config: { name: string }) =>
          ({
            specificationVersion: 'v3',
            provider: 'test',
            modelId: config.name,
            supportedUrls: {},
          }) as any,
      } as any,
      { buildToolSet: () => ({}) } as any,
      { executeSubagentStream: () => {}, executeTeamStream: () => {} } as any,
      { consultAdvisorStream: () => {} } as any,
      progressiveInstructions,
      mapper,
      historyWindow,
      new AiStreamLogRedactorService(),
      defaultBindingResolver as any,
    );

    const stream = adapter.generateStream({
      agent: {
        id: 'agent-1',
        name: 'Agent',
        systemPrompt: '',
        fallbackModels: [{ id: 'fallback-1', name: 'fallback-model' }],
      },
      userSettings: {
        id: 'settings-1',
        defaultTemperature: 0.2,
        defaultTimeout: 1000,
        defaultMaxTokens: null,
        defaultTopP: null,
        defaultPresencePenalty: null,
        defaultFrequencyPenalty: null,
      },
      parsedPrompt: [{ type: 'text', text: 'hello' }],
      history: [],
      model: { id: 'primary-1', name: 'primary-model' },
      taskId: 'task-1',
    } as any);

    const chunks: unknown[] = [];
    let next = await stream.next();
    while (!next.done) {
      chunks.push(next.value);
      next = await stream.next();
    }

    expect(attempts).toEqual(['primary-model', 'fallback-model']);
    expect(chunks).toContainEqual({ type: 'reasoning-delta', text: 'partial reasoning' });
    expect(chunks).toContainEqual({ type: 'provider-fallback', from: 'primary-model', to: 'fallback-model', providerType: 'model' });
    expect(chunks).toContainEqual({ type: 'text-delta', text: 'fallback completed' });
    expect(next.value).toMatchObject({ text: 'fallback completed' });
  });

  it('injects attached SKILL.md as a dedicated instruction message instead of merging it into the agent system prompt', async () => {
    let buildInput: Parameters<AiStreamMapper['buildStreamResult']>[0] | undefined;
    let contextSnapshot: Record<string, any> | undefined;
    const mapper = new AiStreamMapper();
    mapper.buildStreamResult = (input) => {
      buildInput = input;
      return {
        fullStream: (async function* () {
          yield { type: 'finish', finishReason: 'stop', totalUsage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 } };
        })(),
        text: Promise.resolve(''),
      } as any;
    };
    const adapter = createAdapter({
      mapper,
      toolSetBuilder: {
        buildToolSet: () => ({
          read_skill: { description: 'Read an attached skill', inputSchema: { type: 'object' } },
          execute_skill_script: { description: 'Execute an attached skill script', inputSchema: { type: 'object' } },
        }),
      },
      bindingResolver: {
        resolve: async () => ({
          skills: [
            {
              id: 'skill-1',
              name: 'Repo implementation workflow',
              description: 'Use for scoped repo edits.',
              files: [
                { path: 'SKILL.md', content: '---\nname: repo-workflow\n---\n\nRun the scoped checks.' },
                { path: 'examples/unsafe.md', content: 'DO NOT INJECT THIS FILE' },
              ],
            },
            {
              id: 'skill-2',
              name: 'Verification',
              description: 'Run the focused checks.',
              files: [{ path: 'SKILL.md', content: '# Verify\nRun bounded tests.' }],
            },
          ],
          mcpIds: [],
          toolPermissions: [
            { kind: 'tool', tool: { name: 'file_read', description: 'Read files' } },
            { kind: 'mcp', mcp: { name: 'server-1', tools: [{ name: 'mcp-tool-1', description: 'MCP tool 1' }] } },
          ],
        }),
      },
    });

    const stream = adapter.generateStream({
      agent: {
        id: 'agent-1',
        name: 'Agent',
        systemPrompt: 'Act as Lilka.',
        toolUseMode: AgentCapabilityMode.DIRECT,
        skillUseMode: AgentCapabilityMode.DIRECT,
        mcpUseMode: AgentCapabilityMode.DIRECT,
        injectSkillMarkdown: true,
      },
      userSettings: {
        id: 'settings-1',
        defaultTemperature: 0.2,
        defaultTimeout: 1000,
        defaultMaxTokens: null,
        defaultTopP: null,
        defaultPresencePenalty: null,
        defaultFrequencyPenalty: null,
      },
      parsedPrompt: [{ type: 'text', text: 'hello' }],
      history: [],
      model: { id: 'model-1', name: 'test-model', provider: { name: 'openai' } },
      sessionContext: 'Run the project checks before finishing.',
      memoryContext: {
        userMemory: {
          scopeType: 'user',
          scopeId: 'user-1',
          entries: [{ id: 'user-memory', title: 'Preference', content: 'Private preference.' }],
        },
        projectMemory: {
          scopeType: 'project',
          scopeId: 'project-1',
          entries: [{ id: 'project-memory', title: 'Rule', content: 'Project rule.' }],
        },
      },
      onContextReady: (snapshot: Record<string, any>) => {
        contextSnapshot = snapshot;
      },
    } as any);

    await stream.next();

    expect(buildInput?.systemPrompt).toBe('Act as Lilka.');
    expect(buildInput?.instructionMessages).toBeUndefined();
    expect(buildInput?.instructionBlocks).toHaveLength(6);
    expect(buildInput?.instructionBlocks?.[0]?.source).toBe('lilka:execution');
    expect(buildInput?.instructionBlocks?.[1]?.content).toContain('---\nname: repo-workflow\n---\n\nRun the scoped checks.');
    expect(buildInput?.instructionBlocks?.[1]?.source).toBe('skill:skill-1');
    expect(buildInput?.instructionBlocks?.[1]?.content).toContain('## Repo implementation workflow');
    expect(buildInput?.instructionBlocks?.[1]?.content).not.toContain('DO NOT INJECT THIS FILE');
    expect(buildInput?.instructionBlocks?.[3]).toMatchObject({ source: 'memory:user', content: expect.stringContaining('Private preference.') });
    expect(buildInput?.instructionBlocks?.[4]).toMatchObject({ source: 'memory:project', content: expect.stringContaining('Project rule.') });
    expect(buildInput?.instructionBlocks?.[5]).toMatchObject({
      source: 'project-instructions',
      content: expect.stringContaining('Run the project checks before finishing.'),
    });
    expect(contextSnapshot?.modelInput.systemPrompt).toBe('Act as Lilka.');
    expect(contextSnapshot?.modelInput.instructionMessages).toBeUndefined();
    expect(contextSnapshot?.modelInput.instructionContexts.map((context: { source: string }) => context.source)).toEqual([
      'lilka:execution',
      'skill:skill-1',
      'skill:skill-2',
      'memory:user',
      'memory:project',
      'project-instructions',
    ]);
    expect(contextSnapshot?.modelInput.instructionContexts[1].content).toContain('## Repo implementation workflow');
    expect(contextSnapshot?.modelInput.instructionContexts[2].content).toContain('Run the focused checks.');
    expect(contextSnapshot?.modelInput.instructionContexts[3]).toMatchObject({
      source: 'memory:user',
      private: true,
      content: expect.stringContaining('Private preference.'),
    });
    expect(contextSnapshot?.modelInput.instructionContexts[4]).toMatchObject({
      source: 'memory:project',
      private: false,
      content: expect.stringContaining('Project rule.'),
    });
    expect(JSON.stringify(contextSnapshot?.modelInput.instructionContexts)).not.toContain('Privada · Usuário');
    expect(JSON.stringify(contextSnapshot?.modelInput.instructionContexts)).not.toContain('Compartilhada · Projeto');
    expect(JSON.stringify(contextSnapshot?.modelInput.instructionContexts)).not.toContain('user-1');
    expect(JSON.stringify(contextSnapshot?.modelInput.instructionContexts)).not.toContain('project-1');
    expect(buildInput?.systemMessageMode).toBe('multiple');
    expect(buildInput?.systemPrompt).not.toContain('Ferramentas operacionais disponíveis:');
    expect(buildInput?.systemPrompt).not.toContain('### file_read');
    expect(buildInput?.systemPrompt).not.toContain('Servidores MCP disponíveis:');
    expect(buildInput?.systemPrompt).not.toContain('### MCP: server-1');
    expect(contextSnapshot?.modelInput.tools.map((tool: { name: string }) => tool.name)).toEqual(['read_skill', 'execute_skill_script']);
    expect(contextSnapshot?.requestMetadata.skills).toEqual([
      {
        id: 'skill-1',
        name: 'Repo implementation workflow',
        description: 'Use for scoped repo edits.',
        files: [{ path: 'SKILL.md' }, { path: 'examples/unsafe.md' }],
      },
      {
        id: 'skill-2',
        name: 'Verification',
        description: 'Run the focused checks.',
        files: [{ path: 'SKILL.md' }],
      },
    ]);
  });

  it('keeps retrieved knowledge logically separate from the current user turn', async () => {
    let buildInput: Parameters<AiStreamMapper['buildStreamResult']>[0] | undefined;
    let contextSnapshot: Record<string, any> | undefined;
    const mapper = new AiStreamMapper();
    mapper.buildStreamResult = (input) => {
      buildInput = input;
      return {
        fullStream: (async function* () {
          yield { type: 'finish', finishReason: 'stop', totalUsage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 } };
        })(),
        text: Promise.resolve(''),
      } as any;
    };
    const adapter = createAdapter({ mapper });
    const knowledge = formattedKnowledgeFixture();
    expect(knowledge).not.toContain('PRIVATE SOURCE TITLE');
    expect(knowledge).toContain('sourceVersionId=version-1');
    const stream = adapter.generateStream({
      agent: { id: 'agent-1', name: 'Agent', systemPrompt: 'Act as Lilka.' },
      userSettings: { id: 'settings-1', defaultTemperature: 0.2, defaultTimeout: 1000 },
      parsedPrompt: [{ type: 'text', text: 'How do we deploy?' }],
      history: [],
      model: { id: 'model-1', name: 'test-model' },
      knowledgeContext: knowledge,
      onContextReady: (snapshot: Record<string, any>) => {
        contextSnapshot = snapshot;
      },
    } as any);

    await stream.next();

    expect(buildInput?.systemPrompt).toBe('Act as Lilka.');
    expect(buildInput?.systemPrompt).not.toContain(knowledge);
    expect(buildInput?.messages.at(-1)).toEqual({
      role: 'user',
      content: 'How do we deploy?',
    });
    expect(buildInput?.instructionBlocks?.some((block) => block.source === 'knowledge' && block.content === knowledge)).toBe(true);
    expect(contextSnapshot?.modelInput.instructionContexts?.some((block: { source: string }) => block.source === 'knowledge')).toBe(true);
    expect(contextSnapshot?.modelInput.messages.at(-1)).toEqual({ role: 'user', content: 'How do we deploy?' });
  });

  it('passes OAuth account prompts through OpenAI instructions instead of system messages', async () => {
    let buildInput: Parameters<AiStreamMapper['buildStreamResult']>[0] | undefined;
    const mapper = new AiStreamMapper();
    mapper.buildStreamResult = (input) => {
      buildInput = input;
      return {
        fullStream: (async function* () {
          yield { type: 'finish', finishReason: 'stop', totalUsage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 } };
        })(),
        text: Promise.resolve(''),
      } as any;
    };
    const adapter = createAdapter({ mapper });

    const stream = adapter.generateStream({
      agent: { id: 'agent-1', name: 'Agent', systemPrompt: 'Act as Lilka.' },
      userSettings: {
        id: 'settings-1',
        defaultTemperature: 0.2,
        defaultTimeout: 1000,
        defaultMaxTokens: null,
        defaultTopP: null,
        defaultPresencePenalty: null,
        defaultFrequencyPenalty: null,
      },
      parsedPrompt: [{ type: 'text', text: 'hello' }],
      history: [],
      model: { id: 'model-1', name: 'gpt-5.5', provider: { name: 'openai-account' } },
      taskId: 'task-1',
    } as any);

    await stream.next();

    expect(buildInput?.systemPrompt).toBe('Act as Lilka.');
    expect(buildInput?.sendSystemPrompt).toBe(false);
    expect(buildInput?.settings).toMatchObject({
      temperature: 0.2,
      topP: undefined,
      presencePenalty: undefined,
      frequencyPenalty: undefined,
    });
    expect(buildInput?.providerOptions).toEqual({});
    expect(buildInput?.systemMessageMode).toBe('provider-instructions');
  });

  it('omits unsupported sampling penalties for Apple on-device models', async () => {
    let buildInput: Parameters<AiStreamMapper['buildStreamResult']>[0] | undefined;
    const mapper = new AiStreamMapper();
    mapper.buildStreamResult = (input) => {
      buildInput = input;
      return {
        fullStream: (async function* () {
          yield { type: 'text-delta', text: 'ok' };
          yield { type: 'finish', finishReason: 'stop', totalUsage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 } };
        })(),
        text: Promise.resolve('ok'),
      } as any;
    };
    const adapter = createAdapter({ mapper });

    const stream = adapter.generateStream({
      agent: { id: 'agent-1', name: 'Apple Agent', systemPrompt: '' },
      userSettings: {
        id: 'settings-1',
        defaultTemperature: 0.7,
        defaultTopP: 0.9,
        defaultPresencePenalty: 0.1,
        defaultFrequencyPenalty: 0.2,
        defaultTimeout: 1000,
      },
      parsedPrompt: [{ type: 'text', text: 'hello' }],
      history: [],
      model: { id: 'model-1', name: 'apple-foundationmodel', provider: { name: 'apple-intelligence' } },
    } as any);

    for await (const _chunk of stream) {
      // Exhaust the generation so the mapper input is available for assertion.
    }

    expect(buildInput?.settings).toMatchObject({ temperature: 0.7 });
    expect(buildInput?.settings).not.toHaveProperty('topP');
    expect(buildInput?.settings).not.toHaveProperty('presencePenalty');
    expect(buildInput?.settings).not.toHaveProperty('frequencyPenalty');
  });

  it('does not apply OpenAI reasoning options to Apple on-device models', async () => {
    let buildInput: Parameters<AiStreamMapper['buildStreamResult']>[0] | undefined;
    const mapper = new AiStreamMapper();
    mapper.buildStreamResult = (input) => {
      buildInput = input;
      return {
        fullStream: (async function* () {
          yield { type: 'text-delta', text: 'ok' };
          yield { type: 'finish', finishReason: 'stop', totalUsage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 } };
        })(),
        text: Promise.resolve('ok'),
      } as any;
    };
    const adapter = createAdapter({ mapper });

    const stream = adapter.generateStream({
      agent: { id: 'agent-1', name: 'Apple Agent', systemPrompt: '', reasoningEffort: 0.5 },
      userSettings: { id: 'settings-1', defaultTemperature: 0.7, defaultTimeout: 1000 },
      parsedPrompt: [{ type: 'text', text: 'hello' }],
      history: [],
      model: { id: 'model-1', name: 'apple-foundationmodel', provider: { name: 'apple-intelligence' } },
    } as any);

    for await (const _chunk of stream) {
      // Exhaust the generation so the mapper input is available for assertion.
    }

    expect(buildInput?.providerOptions).toEqual({});
  });

  it('does not apply the wall-clock timeout to local model streams', async () => {
    let buildInput: Parameters<AiStreamMapper['buildStreamResult']>[0] | undefined;
    const mapper = new AiStreamMapper();
    mapper.buildStreamResult = (input) => {
      buildInput = input;
      return {
        fullStream: (async function* () {
          yield { type: 'reasoning-delta', text: 'pensando' };
          yield { type: 'text-delta', text: 'resposta' };
          yield { type: 'finish', finishReason: 'stop', totalUsage: { inputTokens: 1, outputTokens: 2, totalTokens: 3 } };
        })(),
        text: Promise.resolve('resposta'),
      } as any;
    };
    const adapter = createAdapter({ mapper });
    const externalController = new AbortController();

    const stream = adapter.generateStream({
      agent: { id: 'agent-1', name: 'Local Agent', systemPrompt: '' },
      userSettings: { id: 'settings-1', defaultTemperature: 0.2, defaultTimeout: 1 },
      parsedPrompt: [{ type: 'text', text: 'hello' }],
      history: [],
      model: { id: 'model-1', name: 'qwen/qwen3.8-27b', provider: { name: ProviderName.LMSTUDIO } },
      abortSignal: externalController.signal,
    } as any);

    for await (const _chunk of stream) {
      // Exhaust the local stream so its effective settings are captured.
    }

    expect(buildInput?.settings.abortSignal).toBe(externalController.signal);
  });

  it('throws an error if the model returns an empty text response after a tool fails', async () => {
    const mapper = new AiStreamMapper();
    mapper.buildStreamResult = () =>
      ({
        fullStream: (async function* () {
          yield { type: 'tool-call', toolCallId: 'call-1', toolName: 'read_file', input: {} };
          yield { type: 'tool-result', toolCallId: 'call-1', toolName: 'read_file', output: { success: false, error: 'File read permission denied' } };
          yield { type: 'finish', finishReason: 'stop', totalUsage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 } };
        })(),
        text: Promise.resolve(''),
      }) as any;

    const adapter = createAdapter({ mapper });
    const stream = adapter.generateStream({
      agent: { id: 'agent-1', name: 'Agent', systemPrompt: '' },
      userSettings: { id: 'settings-1', defaultTemperature: 0.2, defaultTimeout: 1000 },
      parsedPrompt: [{ type: 'text', text: 'hello' }],
      history: [],
      model: { id: 'model-1', name: 'test-model' },
    } as any);

    let errorThrown: any = null;
    try {
      let next = await stream.next();
      while (!next.done) {
        next = await stream.next();
      }
    } catch (err) {
      errorThrown = err;
    }

    expect(errorThrown).toBeInstanceOf(Error);
    expect(errorThrown.message).toContain('A ferramenta "read_file" falhou: File read permission denied');
  });

  it('accepts a successful tool-only turn as meaningful output', async () => {
    const mapper = new AiStreamMapper();
    mapper.buildStreamResult = () =>
      ({
        fullStream: (async function* () {
          yield { type: 'tool-call', toolCallId: 'call-1', toolName: 'post_task_comment', input: { body: 'Done' } };
          yield { type: 'tool-result', toolCallId: 'call-1', toolName: 'post_task_comment', output: { success: true } };
          yield { type: 'finish', finishReason: 'stop', totalUsage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 } };
        })(),
        text: Promise.resolve(''),
      }) as any;
    const adapter = createAdapter({ mapper });
    const stream = adapter.generateStream({
      agent: { id: 'agent-1', name: 'Local Agent', systemPrompt: '' },
      userSettings: { id: 'settings-1', defaultTemperature: 0.2, defaultTimeout: 1000 },
      parsedPrompt: [{ type: 'text', text: 'finish' }],
      history: [],
      model: { id: 'model-1', name: 'local-model' },
      taskId: 'task-1',
    } as any);

    let next = await stream.next();
    while (!next.done) next = await stream.next();
    expect(next.value.text).toBe('');
    expect(next.value.streamParts).toEqual(expect.arrayContaining([expect.objectContaining({ type: 'tool-result', toolName: 'post_task_comment' })]));
  });

  describe('CognitiveRuntimeTurnCoordinator integration', () => {
    const createAdapterWithCoordinator = (mapper: AiStreamMapper, cognitiveCoordinator: unknown) =>
      new AiAdapter(
        createPinoLoggerMock() as any,
        { getModelInstance: () => ({}), getModelInstanceAsync: async () => ({}) } as any,
        { buildToolSet: async () => ({}) } as any,
        { executeSubagentStream: () => {}, executeTeamStream: () => {} } as any,
        { consultAdvisorStream: () => {} } as any,
        progressiveInstructions,
        mapper,
        historyWindow,
        new AiStreamLogRedactorService(),
        defaultBindingResolver as any,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        cognitiveCoordinator as any,
      );

    const finishedStream = (mapper: AiStreamMapper) => {
      mapper.buildStreamResult = (buildInput: any) => {
        captured.buildInput = buildInput;
        return {
          fullStream: (async function* () {
            yield { type: 'finish', finishReason: 'stop', totalUsage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 } };
          })(),
          text: Promise.resolve('done'),
        } as any;
      };
    };
    let captured: { buildInput?: any } = {};

    it('forces toolChoice to the materialized tool and restricts activeTools in AUTHORITY mode', async () => {
      captured = {};
      const mapper = new AiStreamMapper();
      finishedStream(mapper);
      const coordinator = {
        shouldParticipate: () => true,
        prepareTurn: async () => ({ materializedToolRouting: { toolName: 'grep', skipLlmToolSelection: true }, shadowRecords: [] }),
        finalizeShadow: async () => {},
      };
      const adapter = createAdapterWithCoordinator(mapper, coordinator);

      const stream = adapter.generateStream({
        agent: { id: 'agent-1', name: 'Agent', systemPrompt: '', decisionMode: 'authority', decisionModelId: 'dm-1' },
        userSettings: { id: 'settings-1', defaultTemperature: 0, defaultTimeout: 1000 },
        parsedPrompt: [{ type: 'text', text: 'find the bug' }],
        history: [],
        model: { id: 'model-1', name: 'model' },
      } as any);
      let next = await stream.next();
      while (!next.done) next = await stream.next();

      expect(captured.buildInput.toolChoice).toEqual({ type: 'tool', toolName: 'grep' });
      expect(captured.buildInput.activeTools).toEqual(['grep']);
    });

    it('does not override an explicit caller-provided toolChoice even when a tool is materialized', async () => {
      captured = {};
      const mapper = new AiStreamMapper();
      finishedStream(mapper);
      const coordinator = {
        shouldParticipate: () => true,
        prepareTurn: async () => ({ materializedToolRouting: { toolName: 'grep', skipLlmToolSelection: true }, shadowRecords: [] }),
        finalizeShadow: async () => {},
      };
      const adapter = createAdapterWithCoordinator(mapper, coordinator);

      const stream = adapter.generateStream({
        agent: { id: 'agent-1', name: 'Agent', systemPrompt: '', decisionMode: 'authority', decisionModelId: 'dm-1' },
        userSettings: { id: 'settings-1', defaultTemperature: 0, defaultTimeout: 1000 },
        parsedPrompt: [{ type: 'text', text: 'find the bug' }],
        history: [],
        model: { id: 'model-1', name: 'model' },
        streamControls: { toolChoice: 'none' },
      } as any);
      let next = await stream.next();
      while (!next.done) next = await stream.next();

      expect(captured.buildInput.toolChoice).toBe('none');
      expect(captured.buildInput.activeTools).toBeUndefined();
    });

    it('does not block generation on the cognitive turn in SHADOW mode', async () => {
      captured = {};
      const mapper = new AiStreamMapper();
      finishedStream(mapper);
      let resolvePrepare: (() => void) | undefined;
      const pending = new Promise<void>((resolve) => {
        resolvePrepare = resolve;
      });
      const coordinator = {
        shouldParticipate: () => true,
        prepareTurn: async () => {
          await pending;
          return { shadowRecords: [] };
        },
        finalizeShadow: async () => {},
      };
      const adapter = createAdapterWithCoordinator(mapper, coordinator);

      const stream = adapter.generateStream({
        agent: { id: 'agent-1', name: 'Agent', systemPrompt: '', decisionMode: 'shadow', decisionModelId: 'dm-1' },
        userSettings: { id: 'settings-1', defaultTemperature: 0, defaultTimeout: 1000 },
        parsedPrompt: [{ type: 'text', text: 'find the bug' }],
        history: [],
        model: { id: 'model-1', name: 'model' },
      } as any);

      // The provider request already went out (buildInput captured) even though prepareTurn's
      // promise has not resolved yet, proving SHADOW mode does not await the cognitive turn before
      // generation starts. Finishing the generator itself still awaits finalizeShadow (it needs the
      // shadow records), so resolve `pending` before draining the rest of the stream.
      const first = await stream.next();
      expect(first.done).toBe(false);
      expect(captured.buildInput.toolChoice).toBeUndefined();

      resolvePrepare?.();
      let next = first;
      while (!next.done) next = await stream.next();
    });

    it('leaves toolChoice/activeTools untouched for legacy agents with no coordinator injected', async () => {
      captured = {};
      const mapper = new AiStreamMapper();
      finishedStream(mapper);
      const adapter = createAdapter({ mapper });

      const stream = adapter.generateStream({
        agent: { id: 'agent-1', name: 'Agent', systemPrompt: '' },
        userSettings: { id: 'settings-1', defaultTemperature: 0, defaultTimeout: 1000 },
        parsedPrompt: [{ type: 'text', text: 'find the bug' }],
        history: [],
        model: { id: 'model-1', name: 'model' },
      } as any);
      let next = await stream.next();
      while (!next.done) next = await stream.next();

      expect(captured.buildInput.toolChoice).toBeUndefined();
      expect(captured.buildInput.activeTools).toBeUndefined();
    });
  });
});
