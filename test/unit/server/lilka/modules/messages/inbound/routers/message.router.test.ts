import { describe, expect, it } from 'bun:test';
import { MessageRouter } from '@/server/lilka/messages/inbound/routers/message.router';

function createLogger() {
  return { info: () => {}, error: () => {} } as any;
}

describe('MessageRouter', () => {
  it('starts a detached conversation generation without the tRPC procedure signal', async () => {
    const abortController = new AbortController();
    let capturedInput: any = null;
    const router = new MessageRouter(
      createLogger(),
      {
        start: async (input: any) => {
          capturedInput = input;
          return {
            runId: '019b96d2-8488-7c5f-9a91-7e39bb11d950',
            conversationId: input.conversationId,
            agentId: input.agentId,
            status: 'running',
            startedAt: new Date().toISOString(),
          };
        },
      } as any,
      { prepare: async () => ({ continueLive: true, replay: [] }) } as any,
      {} as any,
      {} as any,
    );

    await router.startConversationGeneration({
      conversationId: '019b96d2-8488-7c5f-9a91-7e39bb11d951',
      agentId: '019b96d2-8488-7c5f-9a91-7e39bb11d952',
      userPrompt: 'hello',
    } as any);

    expect(capturedInput.abortSignal).toBeUndefined();
    expect(abortController.signal.aborted).toBe(false);
  });

  it('uses the tRPC procedure signal only for observer subscription cleanup', async () => {
    const abortController = new AbortController();
    let capturedSignal: AbortSignal | undefined;
    const router = new MessageRouter(
      createLogger(),
      {
        subscribe: async function* (_runId: string, signal?: AbortSignal) {
          capturedSignal = signal;
          yield { type: 'text-delta', text: 'ok' };
        },
      } as any,
      { prepare: async () => ({ continueLive: true, replay: [] }) } as any,
      {} as any,
      {} as any,
    );

    const stream = router.subscribeConversationGeneration({ runId: '019b96d2-8488-7c5f-9a91-7e39bb11d950' } as any, { signal: abortController.signal } as any);
    await (stream as AsyncIterator<unknown>).next();

    expect(capturedSignal).toBe(abortController.signal);
  });

  it('delegates queryHasGithubPrCapability to the AgentCapabilityResolverService', async () => {
    let capturedAgentId: string | null = null;
    const router = new MessageRouter(
      createLogger(),
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {
        hasGithubPrCapableMcp: async (agentId: string) => {
          capturedAgentId = agentId;
          return true;
        },
      } as any,
    );

    const result = await router.queryHasGithubPrCapability({ agentId: '019b96d2-8488-7c5f-9a91-7e39bb11d952' } as any);

    expect(capturedAgentId).toBe('019b96d2-8488-7c5f-9a91-7e39bb11d952');
    expect(result).toEqual({ hasGithubMcp: true });
  });
});
