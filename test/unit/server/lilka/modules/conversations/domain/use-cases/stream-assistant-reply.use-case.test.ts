import { describe, expect, it } from 'bun:test';
import { StreamAssistantReplyUseCase } from '@/server/lilka/conversations/domain/use-cases/stream-assistant-reply.use-case';
import { collectGeneratorResult } from '../../../../../../../utils/collect-generator-result';

function createLogger() {
  return { setContext: () => {}, info: () => {}, warn: () => {}, error: () => {} } as any;
}

describe('StreamAssistantReplyUseCase', () => {
  it('keeps reasoning and tool activity ordered without duplicating cumulative chunks', async () => {
    const persistedMessages: any[] = [];

    const useCase = new StreamAssistantReplyUseCase(
      createLogger(),
      {
        findById: async () => ({
          id: 'conversation-1',
          kind: 'agent',
          targetId: 'agent-1',
        }),
      } as any,
      {
        execute: async ({ message }: any) => {
          persistedMessages.push(message);
        },
      } as any,
      {
        queryAgentById: async () => ({
          id: 'agent-1',
          model: null,
        }),
      } as any,
      {
        generateStream: async function* () {
          yield { type: 'reasoning-start' } as any;
          yield { type: 'reasoning-delta', text: 'first thought' } as any;
          yield { type: 'tool-call', toolCallId: 'call-1', toolName: 'find_mcp', input: { query: 'free-web-search' } } as any;
          yield { type: 'tool-result', toolCallId: 'call-1', toolName: 'find_mcp', output: [{ name: 'free_web_search_search' }] } as any;
          yield { type: 'reasoning-start' } as any;
          yield { type: 'reasoning-delta', text: 'first thoughtsecond thought' } as any;
          yield { type: 'tool-call', toolCallId: 'call-2', toolName: 'execute_mcp', input: { query: 'OpenAI official website' } } as any;
          yield { type: 'tool-output-available', toolCallId: 'call-2', output: [{ type: 'text', text: '{"results":[{"title":"OpenAI | OpenAI"}]}' }] } as any;
          yield { type: 'text-delta', textDelta: 'done' } as any;
          return 'done';
        },
      } as any,
      {
        createRawTask: async () => ({ id: 'task-1' }),
        updateTaskExecutionState: async () => {},
        updateTaskMetrics: async () => {},
      } as any,
      {
        getOrCreate: async () => ({ id: 'user-1' }),
      } as any,
      {
        hydrateContentParts: async (text: string) => [{ type: 'text', text }],
      } as any,
    );

    await collectGeneratorResult(useCase.execute({ conversationId: 'conversation-1', userPrompt: 'test' }));

    const assistantMessage = persistedMessages.find((message) => message.role === 'assistant');
    expect(assistantMessage).toBeTruthy();
    expect(assistantMessage.toolCalls).toHaveLength(2);
    expect(assistantMessage.toolCalls.map((toolCall: any) => toolCall.name)).toEqual(['find_mcp', 'execute_mcp']);
    expect(assistantMessage.toolCalls[1].input).toContain('OpenAI official website');
    expect(assistantMessage.toolCalls[1].output).toContain('OpenAI | OpenAI');

    expect(assistantMessage.parts.map((part: any) => part.type)).toEqual(['reasoning', 'tool-call', 'reasoning', 'tool-call', 'text']);
    expect(assistantMessage.parts[0]).toMatchObject({ type: 'reasoning', text: 'first thought', isActive: false });
    expect(assistantMessage.parts[2]).toMatchObject({ type: 'reasoning', text: 'second thought', isActive: false });
    expect(assistantMessage.parts.filter((part: any) => part.type === 'tool-call' && part.name === 'execute_mcp')).toHaveLength(1);
    expect(assistantMessage.parts[3].input).toContain('OpenAI official website');
    expect(assistantMessage.parts[3].output).toContain('OpenAI | OpenAI');
  });
});
