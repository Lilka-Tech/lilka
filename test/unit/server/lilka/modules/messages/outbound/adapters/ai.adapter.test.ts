import { describe, expect, it } from 'bun:test';
import { ConversationHistoryWindowService } from '@/server/lilka/messages/domain/services/conversation-history-window.service';
import { AiAdapter } from '@/server/lilka/messages/outbound/adapters/ai.adapter';
import { AiStreamMapper } from '@/server/lilka/messages/outbound/mappers/ai-stream.mapper';
import { AiStreamLogRedactorService } from '@/server/lilka/messages/outbound/services/ai-stream-log-redactor.service';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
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
  const createAdapter = (overrides?: { logger?: ReturnType<typeof createPinoLoggerMock>; mapper?: AiStreamMapper; toolSetBuilder?: unknown }) =>
    new AiAdapter(
      (overrides?.logger ?? createPinoLoggerMock()) as any,
      { getModelInstance: () => ({}), getModelInstanceAsync: async () => ({}) } as any,
      (overrides?.toolSetBuilder ?? { buildToolSet: () => ({}) }) as any,
      { executeSubagentStream: () => {}, executeTeamStream: () => {} } as any,
      progressiveInstructions,
      overrides?.mapper ?? new AiStreamMapper(),
      historyWindow,
      new AiStreamLogRedactorService(),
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
    );

    const stream = adapter.generateStream({
      agent: { id: 'agent-1', name: 'Agent', systemPrompt: '', toolPermissions: [] },
      userSettings: { id: 'settings-1', defaultTemperature: 0.2, defaultTimeout: 1000 },
      parsedPrompt: [{ type: 'text', text: 'hello' }],
      history: [],
      model: { id: 'model-1', name: 'test-model' },
      taskId: 'task-1',
    } as any);

    await stream.next();

    expect(buildCall?.permissions).toEqual([]);
    expect(buildCall?.options).toMatchObject({ subagentToolNames: ['spawn_subagent', 'spawn_subagent_team'] });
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
    );

    const stream = adapter.generateStream({
      agent: {
        id: 'agent-1',
        name: 'Agent',
        systemPrompt: '',
        toolCallPermissions: [{ id: 'permission-1', tool: { name: 'search_tools' } }],
        toolUseMode: AgentCapabilityMode.DISCOVERY,
        skillUseMode: AgentCapabilityMode.DIRECT,
        skills: [{ id: 'skill-1', name: 'Research' }],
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
      subagentToolNames: ['spawn_subagent', 'spawn_subagent_team'],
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
      maxOutputTokens: undefined,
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
});
