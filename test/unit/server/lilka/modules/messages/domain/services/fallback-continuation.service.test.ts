import { describe, expect, it } from 'bun:test';
import { FallbackContinuationService } from '@/server/lilka/messages/domain/services/fallback-continuation.service';

describe('FallbackContinuationService', () => {
  const service = new FallbackContinuationService();

  it('truncates oversized execution parts in handoff context', () => {
    const largeArgs = 'x'.repeat(20_000);
    const handoff = service.toHandoff({
      partialText: 'partial',
      partialStreamParts: Array.from({ length: 6 }, (_, index) => ({
        type: 'tool-call' as const,
        toolCallId: `call-${index}`,
        toolName: 'read_file',
        input: { path: largeArgs },
      })),
      failedBackends: [{ name: 'acp', type: 'acp', reason: 'timeout' }],
    });
    expect(handoff).toBeDefined();
    const context = service.appendToConversationContext(undefined, handoff);
    expect(context).toBeDefined();
    expect(context!.length).toBeLessThan(25_000);
    expect(context).toContain('[truncated');
  });
});
