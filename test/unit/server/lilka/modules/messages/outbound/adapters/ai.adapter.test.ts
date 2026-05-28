import { describe, expect, it } from 'bun:test';
import { AiAdapter } from '@/server/lilka/messages/outbound/adapters/ai.adapter';
import { AiStreamMapper } from '@/server/lilka/messages/outbound/mappers/ai-stream.mapper';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('AiAdapter', () => {
  const progressiveInstructions = {
    queryToolInstructions: async () => 'progressive tool instructions',
    querySkillInstructions: async () => 'progressive skill instructions',
  } as any;

  it('creates an instance with generateStream method', () => {
    const adapter = new AiAdapter(
      createPinoLoggerMock() as any,
      { getModelInstance: () => ({}) } as any,
      { buildToolSet: () => ({}) } as any,
      { executeSubagentStream: () => {}, executeTeamStream: () => {} } as any,
      progressiveInstructions,
      new AiStreamMapper(),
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
        buildToolSet: (permissions: unknown[], options?: { subagentToolNames?: string[] }) => {
          buildCall = { permissions, options };
          return {};
        },
      } as any,
      { executeSubagentStream: () => {}, executeTeamStream: () => {} } as any,
      progressiveInstructions,
      new AiStreamMapper(),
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
    );

    const stream = adapter.generateStream({
      agent: {
        id: 'agent-1',
        name: 'Agent',
        systemPrompt: '',
        toolCallPermissions: [{ id: 'permission-1', tool: { name: 'search_tools' } }],
        toolUseMode: 'progressive',
        skillUseMode: 'direct',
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
      toolUseMode: 'progressive',
      skillUseMode: 'direct',
      skillRefs: ['skill-1', 'Research'],
      subagentToolNames: ['spawn_subagent', 'spawn_subagent_team'],
    });
  });
});
