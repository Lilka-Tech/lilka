import { describe, expect, it } from 'bun:test';
import { AiAdapter } from '@/server/lilka/messages/outbound/adapters/ai.adapter';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('AiAdapter', () => {
  it('creates an instance with generateStream method', () => {
    const adapter = new AiAdapter(
      createPinoLoggerMock() as any,
      { getModelInstance: () => ({}) } as any,
      { buildToolSet: () => ({}) } as any,
      { executeSubagentStream: () => {}, executeTeamStream: () => {} } as any,
      { createMap: () => new Map() } as any,
      { toCallSettings: () => ({}), toModelMessages: () => [] } as any,
    );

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
      } as any,
      {
        buildToolSet: (permissions: unknown[], options?: { subagentToolNames?: string[]; mcpPermissions?: unknown[] }) => {
          buildCall = { permissions, options };
          return {};
        },
      } as any,
      { executeSubagentStream: () => {}, executeTeamStream: () => {} } as any,
      { createMap: () => new Map() } as any,
      { toCallSettings: () => ({}), toModelMessages: () => [{ role: 'user', content: 'hello' }] } as any,
    );

    const stream = adapter.generateStream({
      agent: { id: 'agent-1', name: 'Agent', systemPrompt: '', toolPermissions: [] },
      userSettings: { id: 'settings-1', defaultTemperature: 0.2, defaultTimeout: 1000 },
      parsedPrompt: [{ type: 'text', text: 'hello' }],
      history: [],
      model: { id: 'model-1', name: 'test-model' },
      taskId: 'task-1',
    });

    await stream.next();

    expect(buildCall?.permissions).toEqual([]);
    expect(buildCall?.options).toEqual({ subagentToolNames: ['spawn_subagent', 'spawn_subagent_team'], mcpPermissions: [] });
  });

  it('passes agent MCP permissions into the executable tool set', async () => {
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
        buildToolSet: (permissions: unknown[], options?: { subagentToolNames?: string[]; mcpPermissions?: unknown[] }) => {
          buildCall = { permissions, options };
          return {};
        },
      } as any,
      { executeSubagentStream: () => {}, executeTeamStream: () => {} } as any,
      { createMap: () => new Map() } as any,
      { toCallSettings: () => ({}), toModelMessages: () => [{ role: 'user', content: 'hello' }] } as any,
    );

    const stream = adapter.generateStream({
      agent: {
        id: 'agent-1',
        name: 'Agent',
        systemPrompt: '',
        toolPermissions: [],
        mcpPermissions: [{ mcp: { name: 'filesystem-mcp' } }],
      },
      userSettings: { id: 'settings-1', defaultTemperature: 0.2, defaultTimeout: 1000 },
      parsedPrompt: [{ type: 'text', text: 'hello' }],
      history: [],
      model: { id: 'model-1', name: 'test-model' },
      taskId: 'task-1',
    });

    await stream.next();

    expect(buildCall?.options?.mcpPermissions).toEqual([{ mcp: { name: 'filesystem-mcp' } }]);
  });
});
