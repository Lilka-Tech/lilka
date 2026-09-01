import { describe, expect, it, mock } from 'bun:test';

const streamTextMock = mock((input: { model: { id: string } }) => ({
  text: input.model.id === 'primary-model' ? Promise.reject({ status: 429, message: 'rate limit exceeded' }) : Promise.resolve('ok'),
}));
const generateTextMock = mock(async (input: { model: { id: string }; system?: string }) => {
  if (input.model.id === 'primary-model') throw { status: 429, message: 'rate limit exceeded' };
  return { text: 'fallback text' };
});

mock.module('ai', () => ({
  generateText: generateTextMock,
  stepCountIs: (count: number) => count,
  streamText: streamTextMock,
}));

describe('MemoryManagementAiAdapter', () => {
  it('falls back to the next configured model when memory extraction hits rate limits', async () => {
    const { MemoryManagementAiAdapter } = await import('@/server/lilka/memories/outbound/adapters/memory-management-ai.adapter');
    const requestedModels: string[] = [];
    const adapter = new MemoryManagementAiAdapter({
      getModelInstanceAsync: mock(async (config: { name: string }) => {
        requestedModels.push(config.name);
        return { id: config.name };
      }),
    } as any);

    await adapter.run({
      config: {
        agentId: '00000000-0000-0000-0000-000000000001',
        model: { name: 'primary-model', provider: { name: 'test' } },
        fallbackModels: [{ name: 'fallback-model', provider: { name: 'test' } }],
        systemPrompt: 'Manage memories.',
      },
      userPrompt: 'Extract durable memories.',
      tools: {},
      maxSteps: 3,
    });

    expect(requestedModels).toEqual(['primary-model', 'fallback-model']);
  });

  it('falls back for memory consolidation text generation rate limits', async () => {
    const { MemoryManagementAiAdapter } = await import('@/server/lilka/memories/outbound/adapters/memory-management-ai.adapter');
    const adapter = new MemoryManagementAiAdapter({
      getModelInstanceAsync: mock(async (config: { name: string }) => ({ id: config.name })),
    } as any);

    const text = await adapter.generateText({
      config: {
        agentId: '00000000-0000-0000-0000-000000000001',
        model: { name: 'primary-model', provider: { name: 'test' } },
        fallbackModels: [{ name: 'fallback-model', provider: { name: 'test' } }],
        systemPrompt: 'Consolidate memories.',
      },
      userPrompt: 'Consolidate.',
    });

    expect(text).toBe('fallback text');
  });

  it('omits the system message when the caller requests an isolated generation', async () => {
    generateTextMock.mockClear();
    const { MemoryManagementAiAdapter } = await import('@/server/lilka/memories/outbound/adapters/memory-management-ai.adapter');
    const adapter = new MemoryManagementAiAdapter({
      getModelInstanceAsync: mock(async () => ({ id: 'fallback-model' })),
    } as any);

    await adapter.generateText({
      config: {
        agentId: '00000000-0000-0000-0000-000000000001',
        model: { name: 'fallback-model', provider: { name: 'test' } },
        systemPrompt: '',
      },
      userPrompt: 'Compaction prompt and chat history.',
    });

    expect(generateTextMock).toHaveBeenCalledTimes(1);
    expect(generateTextMock.mock.calls[0]?.[0]).not.toHaveProperty('system');
  });
});
