import { describe, expect, it, mock } from 'bun:test';
import { HookContentStore } from '@/server/lilka/messages/domain/services/hook-content-store';
import { PrepareConversationContextUseCase } from '@/server/lilka/messages/domain/use-cases/prepare-conversation-context.use-case';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const history = [
  { id: 'old-1', role: 'user', content: 'verified source with enough characters to summarize '.repeat(4) },
  { id: 'old-2', role: 'assistant', output: 'assistant answer with enough characters to summarize '.repeat(4) },
  { id: 'latest-user' },
  { id: 'latest-assistant' },
];

function fixture(options: { envelope?: Record<string, unknown>; hook?: () => Promise<void>; identity?: () => string | null } = {}) {
  const content = new HookContentStore();
  let activeId: string | null = null;
  const identity = options.identity ?? (() => activeId);
  const compact = mock(async (input: any) => {
    activeId = `checkpoint-${compact.mock.calls.length}`;
    return { id: activeId, summary: input.compressionSummary };
  });
  const service = new PrepareConversationContextUseCase(
    { estimateMessagesTokens: () => 100 } as any,
    { findHistoryByConversationId: async () => history, markMessagesExcludedFromContext: async () => undefined } as any,
    { findActiveBounded: async () => null, findActiveIdentity: async () => (identity() ? { id: identity() } : null) } as any,
    { compact } as any,
    { getModelInstanceAsync: async () => ({}) } as any,
    createPinoLoggerMock() as any,
    {
      execute: async (event: any, state: Record<string, any>) => {
        if (event.boundary !== 'context' || event.phase !== 'before') return state;
        await options.hook?.();
        const envelope = options.envelope ?? { kind: 'compression-result', summary: 'agent handoff summary' };
        return { context: { messages: content.put(JSON.stringify(envelope)) } };
      },
    } as any,
    content,
  );
  const input = {
    conversationId: 'conversation-id' as any,
    projectId: 'project-id' as any,
    backend: 'model' as const,
    model: { id: 'model', name: 'Model' } as any,
  };
  return { service, input, compact };
}

describe('compaction result application guards', () => {
  it('passes validated v1 metadata from the compression agent to the checkpoint writer', async () => {
    const { service, input, compact } = fixture({
      envelope: { kind: 'context-compression/v1', summary: 'v1 handoff summary', meta: { outputChars: 18, providerHint: 'agent' } },
    });
    await service.compactNow(input);
    expect(compact).toHaveBeenCalledTimes(1);
    expect(compact.mock.calls[0]![0]).toMatchObject({ compressionSummary: 'v1 handoff summary', compressionMeta: { outputChars: 18, providerHint: 'agent' } });
  });

  it('does not send metadata for legacy results without it', async () => {
    const { service, input, compact } = fixture();
    await service.compactNow(input);
    expect(compact.mock.calls[0]![0].compressionMeta).toBeUndefined();
  });

  it('rejects truncated v1 output and applies nothing', async () => {
    const { service, input, compact } = fixture({
      envelope: { kind: 'context-compression/v1', summary: 'v1 handoff summary', meta: { truncated: true } },
    });
    expect(await service.compactNow(input)).toBeNull();
    expect(compact).not.toHaveBeenCalled();
  });

  it('discards a result when the active checkpoint changed while the hook ran', async () => {
    let active: string | null = null;
    const { service, input, compact } = fixture({
      identity: () => active,
      hook: async () => {
        active = 'checkpoint-from-another-run';
      },
    });
    expect(await service.compactNow(input)).toBeNull();
    expect(compact).not.toHaveBeenCalled();
  });

  it('applies exactly one compaction when two runs compact the same conversation concurrently', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let hookCalls = 0;
    const { service, input, compact } = fixture({
      hook: async () => {
        hookCalls += 1;
        if (hookCalls === 1) await gate;
      },
    });
    const first = service.compactNow(input);
    const second = service.compactNow(input);
    await new Promise((resolve) => setTimeout(resolve, 10));
    // The second run is queued behind the first and has not asked the hook yet.
    expect(hookCalls).toBe(1);
    release();
    const [firstResult, secondResult] = await Promise.all([first, second]);
    expect(compact).toHaveBeenCalledTimes(1);
    expect(firstResult).toMatchObject({ id: 'checkpoint-1' });
    expect(secondResult).toBeNull();
  });

  it('releases the queue after a failure so the next run can compact', async () => {
    let fail = true;
    const { service, input, compact } = fixture({
      hook: async () => {
        if (fail) throw new Error('hook failed');
      },
    });
    await expect(service.compactNow(input)).rejects.toThrow('hook failed');
    fail = false;
    expect(await service.compactNow(input)).toMatchObject({ id: 'checkpoint-1' });
    expect(compact).toHaveBeenCalledTimes(1);
  });
});
