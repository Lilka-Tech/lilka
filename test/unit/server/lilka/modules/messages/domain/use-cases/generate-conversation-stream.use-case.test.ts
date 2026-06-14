import { describe, expect, it } from 'bun:test';
import { GenerateConversationStreamUseCase } from '@/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';

function createLogger() {
  return { setContext: () => {}, info: () => {}, warn: () => {}, error: () => {} } as any;
}

describe('GenerateConversationStreamUseCase', () => {
  it('touches an existing conversation before persisting the new user message', async () => {
    const events: string[] = [];
    const conversationId = '00000000-0000-0000-0000-000000000001';
    const agentId = '00000000-0000-0000-0000-000000000002';

    const useCase = new GenerateConversationStreamUseCase(
      { parse: (prompt: string) => [{ type: 'text', text: prompt }] } as any,
      {
        generateStream: async function* () {
          yield { type: 'text-delta', text: 'ok' } as any;
          return { text: 'ok', streamParts: [] };
        },
      } as any,
      {} as any,
      { getOrCreateDefault: async () => ({ defaultMaxTokens: 1000 }) } as any,
      {
        findHistoryByConversationId: async () => [],
        findContextHistoryByConversationId: async () => [],
        createUserConversationMessage: async () => {
          events.push('user-message');
          return {};
        },
        createAssistantConversationMessage: async () => ({}),
      } as any,
      {
        queryAgentById: async () => ({ id: agentId, name: 'Agent', type: AgentType.USER, model: { name: 'test-model' } }),
      } as any,
      {
        queryById: async () => ({ id: conversationId }),
        touch: async () => {
          events.push('touch');
          return {
            id: conversationId,
            kind: ConversationKind.AGENT,
            surface: ConversationSurface.CHAT,
            projectId: null,
            updatedAt: new Date(),
          };
        },
      } as any,
      { resolve: async (prompt: string) => ({ prompt, parts: [], explicitSkills: [], fileMentions: [] }) } as any,
      { resolve: async () => [] } as any,
      {
        forward: async function* (stream: AsyncIterable<any>) {
          let text = '';
          for await (const chunk of stream) {
            if (chunk.type === 'text-delta') text += chunk.text;
            yield chunk;
          }
          return { text, streamParts: [] };
        },
      } as any,
      { bound: () => [] } as any,
      { execute: async () => ({ history: [], excluded: [] }) } as any,
      { generateAndUpdate: async () => null } as any,
      { buildContext: async () => '' } as any,
      { create: async () => ({ id: 'signal-1' }) } as any,
      { execute: async () => undefined } as any,
      { resetTimer: () => {} } as any,
      createLogger(),
    );

    for await (const _chunk of useCase.execute({ conversationId: conversationId as any, agentId: agentId as any, userPrompt: 'hello' })) {
      // Drain the stream.
    }

    expect(events.slice(0, 2)).toEqual(['touch', 'user-message']);
  });
});
