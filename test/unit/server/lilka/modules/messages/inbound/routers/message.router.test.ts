import { describe, expect, it } from 'bun:test';
import { MessageRouter } from '@/server/lilka/messages/inbound/routers/message.router';

function createLogger() {
  return { info: () => {}, error: () => {} } as any;
}

describe('MessageRouter', () => {
  it('passes the tRPC procedure signal to the conversation stream use case', async () => {
    const abortController = new AbortController();
    let capturedInput: any = null;
    const router = new MessageRouter(
      createLogger(),
      {
        execute: async function* (input: any) {
          capturedInput = input;
          yield { type: 'text-delta', text: 'ok' };
          return 'ok';
        },
      } as any,
      {} as any,
      {} as any,
    );

    const stream = router.generateConversationStream(
      {
        agentId: 'agent-1',
        userPrompt: 'hello',
      } as any,
      { signal: abortController.signal } as any,
    );

    await stream.next();

    expect(capturedInput.abortSignal).toBe(abortController.signal);
  });
});
