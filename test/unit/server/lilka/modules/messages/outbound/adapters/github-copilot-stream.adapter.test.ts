import { describe, expect, it, mock } from 'bun:test';
import { GitHubCopilotStreamAdapter } from '@/server/lilka/messages/outbound/adapters/github-copilot-stream.adapter';
import { withCognitivePolicy } from '@/server/shared/modules/ai/cognitive-execution-policy';
import { CognitivePolicySchema } from '@/server/shared/types/cognitive-policy';

describe('GitHubCopilotStreamAdapter', () => {
  it('streams through the official runtime with Lilka-only tools and no Copilot memory', async () => {
    let sessionConfig: any;
    let eventHandler: ((event: any) => void) | undefined;
    const session = {
      on: mock((handler: (event: any) => void) => {
        eventHandler = handler;
        return () => undefined;
      }),
      send: mock(async () => {
        eventHandler?.({ type: 'assistant.message_delta', data: { messageId: 'm1', deltaContent: 'Olá' } });
        eventHandler?.({ type: 'session.usage_info', data: { currentTokens: 12, tokenLimit: 1_000 } });
        eventHandler?.({ type: 'session.idle', data: { aborted: false } });
      }),
      abort: mock(async () => undefined),
      disconnect: mock(async () => undefined),
    };
    const client = {
      start: mock(async () => undefined),
      getAuthStatus: mock(async () => ({ isAuthenticated: true, login: 'octocat' })),
      createSession: mock(async (config: any) => {
        sessionConfig = config;
        return session;
      }),
    };
    const runtime = {
      createClient: mock(() => client),
      stopClient: mock(async () => undefined),
    };
    const adapter = new GitHubCopilotStreamAdapter(runtime as any, {} as any);

    const chunks = [];
    for await (const chunk of adapter.stream({
      model: 'gpt-5',
      messages: [{ role: 'user', content: 'Oi' }],
      systemPrompt: 'Agente Lilka',
      instructionBlocks: [{ source: 'memory:user', content: 'Memória privada' } as any],
      tools: {},
    })) {
      chunks.push(chunk);
    }

    expect(chunks[0]).toMatchObject({ type: 'text-delta', text: 'Olá' });
    expect(chunks.at(-1)).toMatchObject({ type: 'finish', finishReason: 'stop' });
    expect(sessionConfig.memory).toEqual({ enabled: false });
    expect(sessionConfig.enableSessionStore).toBe(false);
    expect(sessionConfig.availableTools).toEqual([]);
    expect(sessionConfig.systemMessage.content).toContain('Memória privada');
    expect(runtime.stopClient).toHaveBeenCalledWith(client);
  });

  it('aborts the Copilot session when Lilka cancels the generation', async () => {
    const controller = new AbortController();
    let eventHandler: ((event: any) => void) | undefined;
    const session = {
      on: (handler: (event: any) => void) => {
        eventHandler = handler;
        return () => undefined;
      },
      send: async () => {
        controller.abort();
        eventHandler?.({ type: 'session.idle', data: { aborted: true } });
      },
      abort: mock(async () => undefined),
      disconnect: async () => undefined,
    };
    const client = {
      start: async () => undefined,
      getAuthStatus: async () => ({ isAuthenticated: true }),
      createSession: async () => session,
    };
    const adapter = new GitHubCopilotStreamAdapter({ createClient: () => client, stopClient: async () => undefined } as any, {} as any);

    for await (const _chunk of adapter.stream({
      model: 'gpt-5',
      messages: [{ role: 'user', content: 'Pare' }],
      systemPrompt: '',
      instructionBlocks: [],
      tools: {},
      abortSignal: controller.signal,
    })) {
      // Drain the bounded fake stream.
    }
    expect(session.abort).toHaveBeenCalledTimes(1);
  });
});

it('CRU-05/22 Copilot verifies exact configured identity before creating an external runtime', async () => {
  const own = { kind: 'model' as const, id: '11111111-1111-4111-8111-111111111111' };
  const other = { kind: 'model' as const, id: '22222222-2222-4222-8222-222222222222' };
  const createClient = mock(() => {
    throw new Error('Must not create a client');
  });
  const adapter = new GitHubCopilotStreamAdapter({ createClient } as never, {} as never);
  const policy = CognitivePolicySchema.parse({ version: 1, controller: 'generative', routes: { loop: { engines: [own] } }, deniedEngines: [other] });
  const input = { model: 'same-name', messages: [], systemPrompt: '', instructionBlocks: [], tools: {} };
  await withCognitivePolicy(policy, async () => {
    await expect(Array.fromAsync(adapter.stream(input))).rejects.toThrow('unconfigured_invocation');
    await expect(Array.fromAsync(adapter.stream({ ...input, configuredInvocation: { engine: other, operation: 'loop' } }))).rejects.toThrow('engine_denied');
    await expect(Array.fromAsync(adapter.stream({ ...input, configuredInvocation: { engine: own, operation: 'generation' } }))).rejects.toThrow(
      'engine_not_configured',
    );
  });
  expect(createClient).not.toHaveBeenCalled();
});
