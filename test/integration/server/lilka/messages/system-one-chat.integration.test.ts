import { afterEach, describe, expect, it } from 'bun:test';
import { AssistantStreamCollectorService } from '@/server/lilka/messages/domain/services/assistant-stream-collector.service';
import { FallbackContinuationService } from '@/server/lilka/messages/domain/services/fallback-continuation.service';
import { GenerateConversationStreamUseCase } from '@/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case';
import { SystemOneChatAdapter } from '@/server/lilka/messages/outbound/adapters/system-one-chat.adapter';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('System One normal chat adapter', () => {
  it('selects choice from the ordinary model sequence and persists the selected answer', async () => {
    const model = { id: 'choice-1', name: 'jev-latest', interactionKind: 'choice', provider: { name: 'typesafe' } };
    const calls: string[] = [];
    let saved: any;
    const useCase = new GenerateConversationStreamUseCase(
      { parse: (text: string) => [{ type: 'text', text }] } as any,
      {
        generateStream: () => {
          throw new Error('generative adapter must not run');
        },
      } as any,
      {} as any,
      { getOrCreateDefault: async () => ({ defaultMaxTokens: 1000 }) } as any,
      {
        findHistoryByConversationId: async () => [],
        findContextHistoryByConversationId: async () => [],
        createUserConversationMessage: async () => ({ id: 'user-1' }),
        createAssistantConversationMessage: async (_id: string, generation: any) => {
          saved = generation;
          return { id: 'assistant-1' };
        },
      } as any,
      {
        queryAgentById: async () => ({
          id: 'agent-1',
          name: 'Agent',
          systemPrompt: 'Answer from tools',
          model,
          resolvedExecutionSequence: [{ type: 'model', entity: model }],
        }),
      } as any,
      {
        queryById: async () => ({ id: 'conversation-1' }),
        touch: async () => ({ id: 'conversation-1', kind: ConversationKind.AGENT, surface: ConversationSurface.CHAT, projectId: null }),
      } as any,
      { resolve: async (prompt: string) => ({ prompt, parts: [], explicitSkills: [], fileMentions: [] }) } as any,
      { resolve: async () => [] } as any,
      new AssistantStreamCollectorService(),
      { execute: async () => ({ history: [], excluded: [] }) } as any,
      { buildContext: async () => ({}) } as any,
      { get: () => null } as any,
      { resolve: async () => ({ toolPermissions: [], skills: [] }) } as any,
      {} as any,
      { hasPending: () => false, cancelPending: () => undefined } as any,
      { isPaused: () => false, clear: () => undefined } as any,
      new FallbackContinuationService(),
      { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} } as any,
    );
    (useCase as any).systemOneChat = {
      run: (input: any) => {
        calls.push(input.model.interactionKind, input.userPrompt, input.systemPrompt);
        return (async function* () {
          yield { type: 'text-delta', text: '11.0.0' } as any;
          yield { type: 'finish', finishReason: 'stop' } as any;
          return { text: '11.0.0', streamParts: [], finishReason: 'stop', providerMetadata: { engine: 'system-one' } };
        })();
      },
    };
    const chunks: any[] = [];
    for await (const chunk of useCase.execute({ conversationId: 'conversation-1' as any, agentId: 'agent-1' as any, userPrompt: 'Qual versão?' }))
      chunks.push(chunk);
    expect(calls).toEqual(['choice', 'Qual versão?', 'Answer from tools']);
    expect(saved.text).toBe('11.0.0');
    expect(saved.providerMetadata.engine).toBe('system-one');
    expect(chunks).toContainEqual({ type: 'text-delta', text: '11.0.0' });
  });

  it('sends the ordinary text to TypeSafe choice, invokes an authorized Tool, then returns its result', async () => {
    const requests: Array<{ state: any; questions: any }> = [];
    let toolEffects = 0;
    let catalogReads = 0;
    globalThis.fetch = (async (_url: string | URL | Request, options?: RequestInit) => {
      const request = JSON.parse(String(options?.body));
      requests.push(request);
      const id =
        requests.length === 1
          ? 'tool:package_version'
          : Object.keys(request.questions.next_action.criteria).find((candidate) => candidate.startsWith('result:'));
      return Response.json({ answers: { next_action: { type: 'choice', choice: id } } });
    }) as typeof fetch;
    const adapter = new SystemOneChatAdapter(
      {
        resolve: async () => {
          catalogReads += 1;
          return { toolPermissions: [], skills: [] };
        },
      } as any,
      {
        buildToolSet: async () => ({
          package_version: {
            description: 'Read package version',
            inputSchema: {},
            execute: async () => {
              toolEffects += 1;
              return '@nestjs/core 11.0.0';
            },
          },
        }),
      } as any,
      {} as any,
      {} as any,
    );
    const stream = adapter.run({
      agent: { id: 'agent-1', defaultResponses: [], systemPrompt: 'Use evidence' } as any,
      model: { name: 'jev-latest', provider: { name: 'typesafe', apiKey: 'test-key', baseUrl: 'https://api.typesafe.ai' } } as any,
      userSettings: {} as any,
      userPrompt: 'Qual versão do NestJS?',
      systemPrompt: 'Use evidence',
      conversationId: 'conversation-1' as any,
      generationRunId: 'run-1' as any,
    });
    const chunks: any[] = [];
    let next = await stream.next();
    while (!next.done) {
      chunks.push(next.value);
      next = await stream.next();
    }
    expect(next.value.text).toBe('@nestjs/core 11.0.0');
    expect(chunks.map((chunk) => chunk.type)).toEqual(['tool-call', 'tool-result', 'text-delta', 'finish']);
    expect(toolEffects).toBe(1);
    expect(catalogReads).toBeGreaterThanOrEqual(2);
    expect(requests[0].state).toMatchObject({ instructions: { agent: 'Use evidence' }, userMessages: ['Qual versão do NestJS?'] });
    expect(requests[1].state.instructions.agent).toBe('Use evidence');
    expect(requests[1].state.observations[0].result).toBe('@nestjs/core 11.0.0');
  });
});
