import { describe, expect, it } from 'bun:test';
import { ConversationHistoryWindowService } from '@/server/lilka/messages/domain/services/conversation-history-window.service';
import { AiAdapter } from '@/server/lilka/messages/outbound/adapters/ai.adapter';
import { AiStreamMapper } from '@/server/lilka/messages/outbound/mappers/ai-stream.mapper';
import { AiStreamLogRedactorService } from '@/server/lilka/messages/outbound/services/ai-stream-log-redactor.service';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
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
      progressiveInstructions,
      overrides?.mapper ?? new AiStreamMapper(),
      historyWindow,
      new AiStreamLogRedactorService(),
      (overrides?.bindingResolver ?? defaultBindingResolver) as any,
    );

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
    expect(buildCall?.options).toMatchObject({ subagentToolNames: ['spawn_subagent', 'spawn_subagent_team', 'submit_result'] });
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
      subagentToolNames: ['spawn_subagent', 'spawn_subagent_team', 'submit_result'],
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
    expect(chunks[0]).toEqual({
      type: 'tool-call',
      toolCallId: 'call-1',
      toolName: 'read_file',
      input: { path: '/secret/file.txt', token: 'sk-live-secret' },
    });
    expect(chunks[1]).toEqual({ type: 'tool-result', toolCallId: 'call-1', toolName: 'read_file', output: 'raw file output' });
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

  it('captures the exact model envelope and incrementally reports causal stream parts', async () => {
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

    expect(context).toMatchObject({
      callSettings: { temperature: 0.25 },
      providerEnvelope: {
        providerName: 'lmstudio',
        baseUrl: 'http://127.0.0.1:1234/v1',
        sendSystemPrompt: true,
        toolChoice: 'auto',
      },
      effectivePermissions: {
        toolUseMode: AgentCapabilityMode.DIRECT,
      },
    });
    expect((context as any).tools[0]).toMatchObject({
      name: 'read_file',
      description: 'Read a file',
      parameters: { type: 'object', required: ['path'] },
    });
    expect(JSON.stringify(context)).not.toContain('secret-not-in-envelope');
    const modelCallId = (context as any).modelCallId;
    expect(modelCallId).toBe('journal-call-1');
    expect(parts).toContainEqual({ type: 'tool-call', reference: `${modelCallId}:stream:tool-call:call-1`, attempt: 1 });
    expect(parts).toContainEqual({ type: 'tool-error', reference: `${modelCallId}:stream:tool-error:call-1`, attempt: 1 });
  });

  it('includes persisted reasoning from assistant stream parts in continuation history', async () => {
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

    expect(buildInput?.messages[0]).toEqual({
      role: 'assistant',
      content: '[thinking anterior]\n\nfirst thought. second thought.\n\n[resposta anterior]\n\nfinal answer',
    });
    expect(JSON.stringify(buildInput?.messages)).not.toContain('file content');
    expect(JSON.stringify(buildInput?.messages)).not.toContain('read_file');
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

  it('does not fall back when the primary model already produced meaningful output', async () => {
    const mapper = new AiStreamMapper();
    const attempts: string[] = [];
    mapper.buildStreamResult = (input) => {
      const modelId = (input.model as { modelId?: string }).modelId ?? 'unknown';
      attempts.push(modelId);
      return {
        fullStream: (async function* () {
          yield { type: 'text-delta', text: 'partial' };
          yield { type: 'error', error: new Error('provider failed after partial output') };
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

    expect(attempts).toEqual(['primary-model']);
    expect(chunks).toContainEqual({ type: 'text-delta', text: 'partial' });
    expect(chunks).toContainEqual({ type: 'error', error: expect.any(Error) });
    expect(next.value).toMatchObject({ text: 'partial' });
  });

  it('includes attached skill instructions without duplicating native tool and MCP definitions in the system prompt', async () => {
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
    const adapter = createAdapter({
      mapper,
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
      model: { id: 'model-1', name: 'test-model' },
    } as any);

    await stream.next();

    expect(buildInput?.systemPrompt).toContain('Skills disponíveis neste agente:');
    expect(buildInput?.systemPrompt).toContain('## Repo implementation workflow');
    expect(buildInput?.systemPrompt).toContain('---\nname: repo-workflow\n---\n\nRun the scoped checks.');
    expect(buildInput?.systemPrompt).not.toContain('DO NOT INJECT THIS FILE');
    expect(buildInput?.systemPrompt).not.toContain('Ferramentas operacionais disponíveis:');
    expect(buildInput?.systemPrompt).not.toContain('### file_read');
    expect(buildInput?.systemPrompt).not.toContain('Servidores MCP disponíveis:');
    expect(buildInput?.systemPrompt).not.toContain('### MCP: server-1');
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
    expect(buildInput?.providerOptions).toEqual({
      providerOptions: {
        openai: {
          instructions: 'Act as Lilka.',
          store: false,
        },
      },
    });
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
});
