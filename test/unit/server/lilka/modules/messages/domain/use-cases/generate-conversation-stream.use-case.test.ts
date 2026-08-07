import { describe, expect, it } from 'bun:test';
import { GenerateConversationStreamUseCase } from '@/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';

function createLogger() {
  return { setContext: () => {}, info: () => {}, warn: () => {}, error: () => {}, debug: () => {}, trace: () => {} } as any;
}

function createModuleRef() {
  return { get: () => null, resolve: async () => null } as any;
}

function createAcpWarmSession() {
  return { ensure: async () => null, release: async () => {}, heartbeat: async () => {} } as any;
}

describe('GenerateConversationStreamUseCase', () => {
  it('touches an existing conversation before persisting the new user message', async () => {
    const events: string[] = [];
    const conversationId = '00000000-0000-0000-0000-000000000001';
    const agentId = '00000000-0000-0000-0000-000000000002';

    const useCase = new GenerateConversationStreamUseCase(
      /* userPromptParser */ { parse: (prompt: string) => [{ type: 'text', text: prompt }] } as any,
      /* aiContract */ {
        generateStream: async function* () {
          yield { type: 'text-delta', text: 'ok' } as any;
          return { text: 'ok', streamParts: [] };
        },
      } as any,
      /* acpStream */ {} as any,
      /* userSettingsService */ { getOrCreateDefault: async () => ({ defaultMaxTokens: 1000 }) } as any,
      /* messagesRepository */ {
        findHistoryByConversationId: async () => [],
        findContextHistoryByConversationId: async () => [],
        createUserConversationMessage: async () => {
          events.push('user-message');
          return {};
        },
        createAssistantConversationMessage: async () => ({}),
      } as any,
      /* agentService */ {
        queryAgentById: async () => ({ id: agentId, name: 'Agent', type: AgentType.USER, model: { name: 'test-model' } }),
      } as any,
      /* conversationService */ {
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
      /* promptDirectiveResolver */ { resolve: async (prompt: string) => ({ prompt, parts: [], explicitSkills: [], fileMentions: [] }) } as any,
      /* localAttachmentResolver */ { resolve: async () => [] } as any,
      /* streamCollector */ {
        forward: async function* (stream: AsyncIterable<any>) {
          let text = '';
          for await (const chunk of stream) {
            if (chunk.type === 'text-delta') text += chunk.text;
            yield chunk;
          }
          return { text, streamParts: [] };
        },
      } as any,
      /* historyWindow */ { bound: () => [] } as any,
      /* prepareConversationContext */ { execute: async () => ({ history: [], excluded: [] }) } as any,
      /* conversationTitleService */ { generateAndUpdate: async () => null } as any,
      /* memoryContext */ { buildContext: async () => '' } as any,
      /* moduleRef */ createModuleRef(),
      /* capabilityResolver */ { resolve: async () => ({ toolPermissions: [], skills: [] }) } as any,
      /* acpWarmSession */ createAcpWarmSession(),
      /* logger */ createLogger(),
    );

    for await (const _chunk of useCase.execute({ conversationId: conversationId as any, agentId: agentId as any, userPrompt: 'hello' })) {
      // Drain the stream.
    }

    expect(events.slice(0, 2)).toEqual(['touch', 'user-message']);
  });

  it('builds memory context and forwards it to the ACP execution branch (ACP is an execution backend, not a memory boundary)', async () => {
    const conversationId = '00000000-0000-0000-0000-000000000003';
    const agentId = '00000000-0000-0000-0000-000000000004';
    let capturedAcpStreamParams: any;
    let memoryContextBuildCalls = 0;

    const useCase = new GenerateConversationStreamUseCase(
      /* userPromptParser */ { parse: (prompt: string) => [{ type: 'text', text: prompt }] } as any,
      /* aiContract */ { generateStream: async function* () {} } as any,
      /* acpStream */ {
        generateStream: async function* (params: any) {
          capturedAcpStreamParams = params;
          yield { type: 'text-delta', text: 'acp-ok' } as any;
          return { text: 'acp-ok', streamParts: [] };
        },
      } as any,
      /* userSettingsService */ { getOrCreateDefault: async () => ({ defaultMaxTokens: 1000 }) } as any,
      /* messagesRepository */ {
        findHistoryByConversationId: async () => [],
        findContextHistoryByConversationId: async () => [],
        createUserConversationMessage: async () => ({}),
        createAssistantConversationMessage: async () => ({}),
      } as any,
      /* agentService */ {
        queryAgentById: async () => ({ id: agentId, name: 'ACP Agent', type: AgentType.ACP, acpCommand: 'codex-acp', model: null }),
      } as any,
      /* conversationService */ {
        queryById: async () => ({ id: conversationId }),
        touch: async () => ({
          id: conversationId,
          kind: ConversationKind.AGENT,
          surface: ConversationSurface.CHAT,
          projectId: null,
          updatedAt: new Date(),
        }),
      } as any,
      /* promptDirectiveResolver */ { resolve: async (prompt: string) => ({ prompt, parts: [], explicitSkills: [], fileMentions: [] }) } as any,
      /* localAttachmentResolver */ { resolve: async () => [] } as any,
      /* streamCollector */ {
        forward: async function* (stream: AsyncIterable<any>) {
          let text = '';
          for await (const chunk of stream) {
            if (chunk.type === 'text-delta') text += chunk.text;
            yield chunk;
          }
          return { text, streamParts: [] };
        },
      } as any,
      /* historyWindow */ { bound: () => [] } as any,
      /* prepareConversationContext */ { execute: async () => ({ history: [], excluded: [] }) } as any,
      /* conversationTitleService */ { generateAndUpdate: async () => null } as any,
      /* memoryContext */ {
        buildContext: async () => {
          memoryContextBuildCalls++;
          return 'remembered: user likes concise answers';
        },
      } as any,
      /* moduleRef */ createModuleRef(),
      /* capabilityResolver */ { resolve: async () => ({ toolPermissions: [], skills: [] }) } as any,
      /* acpWarmSession */ createAcpWarmSession(),
      /* logger */ createLogger(),
    );

    for await (const _chunk of useCase.execute({ conversationId: conversationId as any, agentId: agentId as any, userPrompt: 'hello' })) {
      // Drain the stream.
    }

    expect(memoryContextBuildCalls).toBe(1);
    expect(capturedAcpStreamParams.memoryContext).toBe('remembered: user likes concise answers');
  });

  it('creates a conversation when no conversation id is provided', async () => {
    const agentId = '00000000-0000-0000-0000-000000000010';
    const newConversationId = '00000000-0000-0000-0000-000000000011';
    let conversationCreated = false;

    const conversationObject = {
      id: newConversationId,
      kind: ConversationKind.AGENT,
      surface: ConversationSurface.CHAT,
      projectId: null,
      updatedAt: new Date(),
    };

    const useCase = new GenerateConversationStreamUseCase(
      /* userPromptParser */ { parse: (prompt: string) => [{ type: 'text', text: prompt }] } as any,
      /* aiContract */ {
        generateStream: async function* () {
          yield { type: 'text-delta', text: 'ok' } as any;
          return { text: 'ok', streamParts: [] };
        },
      } as any,
      /* acpStream */ {} as any,
      /* userSettingsService */ { getOrCreateDefault: async () => ({ defaultMaxTokens: 1000 }) } as any,
      /* messagesRepository */ {
        findHistoryByConversationId: async () => [],
        findContextHistoryByConversationId: async () => [],
        createUserConversationMessage: async () => ({}),
        createAssistantConversationMessage: async () => ({}),
      } as any,
      /* agentService */ {
        queryAgentById: async () => ({ id: agentId, name: 'Agent', type: AgentType.USER, model: { name: 'test-model' } }),
      } as any,
      /* conversationService */ {
        queryById: async () => null,
        touch: async () => conversationObject,
        create: async () => {
          conversationCreated = true;
          return conversationObject;
        },
      } as any,
      /* promptDirectiveResolver */ { resolve: async (prompt: string) => ({ prompt, parts: [], explicitSkills: [], fileMentions: [] }) } as any,
      /* localAttachmentResolver */ { resolve: async () => [] } as any,
      /* streamCollector */ {
        forward: async function* (stream: AsyncIterable<any>) {
          let text = '';
          for await (const chunk of stream) {
            if (chunk.type === 'text-delta') text += chunk.text;
            yield chunk;
          }
          return { text, streamParts: [] };
        },
      } as any,
      /* historyWindow */ { bound: () => [] } as any,
      /* prepareConversationContext */ { execute: async () => ({ history: [], excluded: [] }) } as any,
      /* conversationTitleService */ { generateAndUpdate: async () => null } as any,
      /* memoryContext */ { buildContext: async () => '' } as any,
      /* moduleRef */ createModuleRef(),
      /* capabilityResolver */ { resolve: async () => ({ toolPermissions: [], skills: [] }) } as any,
      /* acpWarmSession */ createAcpWarmSession(),
      /* logger */ createLogger(),
    );

    for await (const _chunk of useCase.execute({ agentId: agentId as any, userPrompt: 'hello' })) {
      // Drain the stream.
    }

    expect(conversationCreated).toBe(true);
  });

  it('sends conversation history and persists user and assistant messages', async () => {
    const conversationId = '00000000-0000-0000-0000-000000000020';
    const agentId = '00000000-0000-0000-0000-000000000021';
    const messages: string[] = [];

    const useCase = new GenerateConversationStreamUseCase(
      /* userPromptParser */ { parse: (prompt: string) => [{ type: 'text', text: prompt }] } as any,
      /* aiContract */ {
        generateStream: async function* () {
          yield { type: 'text-delta', text: 'response' } as any;
          return { text: 'response', streamParts: [] };
        },
      } as any,
      /* acpStream */ {} as any,
      /* userSettingsService */ { getOrCreateDefault: async () => ({ defaultMaxTokens: 1000 }) } as any,
      /* messagesRepository */ {
        findHistoryByConversationId: async () => [],
        findContextHistoryByConversationId: async () => [],
        createUserConversationMessage: async () => {
          messages.push('user');
          return {};
        },
        createAssistantConversationMessage: async () => {
          messages.push('assistant');
          return {};
        },
      } as any,
      /* agentService */ {
        queryAgentById: async () => ({ id: agentId, name: 'Agent', type: AgentType.USER, model: { name: 'test-model' } }),
      } as any,
      /* conversationService */ {
        queryById: async () => ({ id: conversationId }),
        touch: async () => ({
          id: conversationId,
          kind: ConversationKind.AGENT,
          surface: ConversationSurface.CHAT,
          projectId: null,
          updatedAt: new Date(),
        }),
      } as any,
      /* promptDirectiveResolver */ { resolve: async (prompt: string) => ({ prompt, parts: [], explicitSkills: [], fileMentions: [] }) } as any,
      /* localAttachmentResolver */ { resolve: async () => [] } as any,
      /* streamCollector */ {
        forward: async function* (stream: AsyncIterable<any>) {
          let text = '';
          for await (const chunk of stream) {
            if (chunk.type === 'text-delta') text += chunk.text;
            yield chunk;
          }
          return { text, streamParts: [] };
        },
      } as any,
      /* historyWindow */ { bound: () => [] } as any,
      /* prepareConversationContext */ { execute: async () => ({ history: [], excluded: [] }) } as any,
      /* conversationTitleService */ { generateAndUpdate: async () => null } as any,
      /* memoryContext */ { buildContext: async () => '' } as any,
      /* moduleRef */ createModuleRef(),
      /* capabilityResolver */ { resolve: async () => ({ toolPermissions: [], skills: [] }) } as any,
      /* acpWarmSession */ createAcpWarmSession(),
      /* logger */ createLogger(),
    );

    for await (const _chunk of useCase.execute({ conversationId: conversationId as any, agentId: agentId as any, userPrompt: 'hello' })) {
      // Drain the stream.
    }

    expect(messages).toContain('user');
    expect(messages).toContain('assistant');
  });

  it('persists partial assistant text when the stream fails after deltas', async () => {
    const conversationId = '00000000-0000-0000-0000-000000000030';
    const agentId = '00000000-0000-0000-0000-000000000031';
    let assistantText = '';

    const useCase = new GenerateConversationStreamUseCase(
      /* userPromptParser */ { parse: (prompt: string) => [{ type: 'text', text: prompt }] } as any,
      /* aiContract */ {
        generateStream: async function* () {
          yield { type: 'text-delta', text: 'partial' } as any;
          throw new Error('Stream interrupted');
        },
      } as any,
      /* acpStream */ {} as any,
      /* userSettingsService */ { getOrCreateDefault: async () => ({ defaultMaxTokens: 1000 }) } as any,
      /* messagesRepository */ {
        findHistoryByConversationId: async () => [],
        findContextHistoryByConversationId: async () => [],
        createUserConversationMessage: async () => ({}),
        createAssistantConversationMessage: async (_convId: any, params: any) => {
          assistantText = params?.text ?? '';
          return {};
        },
      } as any,
      /* agentService */ {
        queryAgentById: async () => ({ id: agentId, name: 'Agent', type: AgentType.USER, model: { name: 'test-model' } }),
      } as any,
      /* conversationService */ {
        queryById: async () => ({ id: conversationId }),
        touch: async () => ({
          id: conversationId,
          kind: ConversationKind.AGENT,
          surface: ConversationSurface.CHAT,
          projectId: null,
          updatedAt: new Date(),
        }),
      } as any,
      /* promptDirectiveResolver */ { resolve: async (prompt: string) => ({ prompt, parts: [], explicitSkills: [], fileMentions: [] }) } as any,
      /* localAttachmentResolver */ { resolve: async () => [] } as any,
      /* streamCollector */ {
        forward: async function* (stream: AsyncIterable<any>, _onChunk?: any, onText?: (text: string) => void) {
          let text = '';
          for await (const chunk of stream) {
            if (chunk.type === 'text-delta') {
              text += chunk.text;
              if (onText) onText(chunk.text);
            }
            yield chunk;
          }
          return { text, streamParts: [] };
        },
      } as any,
      /* historyWindow */ { bound: () => [] } as any,
      /* prepareConversationContext */ { execute: async () => ({ history: [], excluded: [] }) } as any,
      /* conversationTitleService */ { generateAndUpdate: async () => null } as any,
      /* memoryContext */ { buildContext: async () => '' } as any,
      /* moduleRef */ createModuleRef(),
      /* capabilityResolver */ { resolve: async () => ({ toolPermissions: [], skills: [] }) } as any,
      /* acpWarmSession */ createAcpWarmSession(),
      /* logger */ createLogger(),
    );

    try {
      for await (const _chunk of useCase.execute({ conversationId: conversationId as any, agentId: agentId as any, userPrompt: 'hello' })) {
        // Drain the stream until it errors.
      }
    } catch {
      // Expected error from stream interruption.
    }

    // The use-case should still persist whatever text was generated before the failure.
    expect(assistantText).toContain('partial');
  });
});
