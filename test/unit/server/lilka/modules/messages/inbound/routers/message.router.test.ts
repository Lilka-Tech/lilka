import { describe, expect, it } from 'bun:test';
import { MessageRouter } from '@/server/lilka/messages/inbound/routers/message.router';

function createLogger() {
  return { info: () => {}, error: () => {}, debug: () => {}, warn: () => {}, trace: () => {}, setContext: () => {} } as any;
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

  it('keeps review comments structured and validates their diff version before starting', async () => {
    let capturedInput: any;
    const router = new MessageRouter(
      createLogger(),
      { start: async (input: any) => (capturedInput = input) } as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      { execute: async () => ({ revisionId: 'revision-1', diffVersion: 'diff-1' }) } as any,
      { findConversationById: async () => ({ projectId: '019b96d2-8488-7c5f-9a91-7e39bb11d953' }) } as any,
    );
    const review = {
      kind: 'review-comment' as const,
      id: 'review-1',
      filePath: 'src/app.ts',
      line: 12,
      side: 'added' as const,
      comment: 'Trate o erro.',
      hunk: '+ riskyCall()',
      revisionId: 'revision-1',
      diffVersion: 'diff-1',
    };

    await router.startConversationGeneration({
      conversationId: '019b96d2-8488-7c5f-9a91-7e39bb11d951' as any,
      agentId: '019b96d2-8488-7c5f-9a91-7e39bb11d952' as any,
      userPrompt: '',
      attachments: [review],
    });

    const { kind: _kind, ...persistedReview } = review;
    expect(capturedInput.uploadedAttachmentParts).toEqual([{ type: 'review-comment', ...persistedReview }]);
  });

  it('rejects a review comment when the server diff changed', async () => {
    const router = new MessageRouter(
      createLogger(),
      { start: async () => ({}) } as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      { execute: async () => ({ revisionId: 'revision-1', diffVersion: 'new-diff' }) } as any,
      { findConversationById: async () => ({ projectId: '019b96d2-8488-7c5f-9a91-7e39bb11d953' }) } as any,
    );

    await expect(
      router.startConversationGeneration({
        conversationId: '019b96d2-8488-7c5f-9a91-7e39bb11d951' as any,
        agentId: '019b96d2-8488-7c5f-9a91-7e39bb11d952' as any,
        userPrompt: '',
        attachments: [
          {
            kind: 'review-comment',
            id: 'review-1',
            filePath: 'src/app.ts',
            line: 12,
            side: 'added',
            comment: 'Corrija.',
            hunk: '+ x',
            revisionId: 'revision-1',
            diffVersion: 'old-diff',
          },
        ],
      }),
    ).rejects.toThrow('As alterações mudaram');
  });

  it('validates a review comment against its immutable change-scope snapshot', async () => {
    let capturedInput: any;
    const projectId = '019b96d2-8488-7c5f-9a91-7e39bb11d953';
    const router = new MessageRouter(
      createLogger(),
      { start: async (input: any) => (capturedInput = input) } as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      { findConversationById: async () => ({ projectId }) } as any,
      { queryScopeDiff: async () => ({ snapshotId: 'snapshot-1', changeVersion: 4 }) } as any,
      { requireScope: async () => ({ id: 'scope-1', projectId }) } as any,
    );

    await router.startConversationGeneration({
      conversationId: '019b96d2-8488-7c5f-9a91-7e39bb11d951' as any,
      agentId: '019b96d2-8488-7c5f-9a91-7e39bb11d952' as any,
      userPrompt: '',
      attachments: [
        {
          kind: 'review-comment',
          id: 'review-1',
          filePath: 'src/app.ts',
          line: 12,
          side: 'added',
          comment: 'Corrija.',
          hunk: '+ x',
          revisionId: 'legacy-revision',
          diffVersion: 'legacy-diff',
          scopeId: 'scope-1',
          snapshotId: 'snapshot-1',
          changeVersion: 4,
        },
      ],
    });

    expect(capturedInput.uploadedAttachmentParts[0]).toMatchObject({ type: 'review-comment', scopeId: 'scope-1', snapshotId: 'snapshot-1', changeVersion: 4 });
  });
});
