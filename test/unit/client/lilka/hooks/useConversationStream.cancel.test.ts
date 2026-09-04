import { describe, expect, it } from 'bun:test';
import {
  isStaleConversationGenerationRunError,
  resolveConversationGenerationCancelTarget,
} from '@/client/lilka/hooks/useConversationStream';

describe('conversation generation cancel helpers', () => {
  it('prefers the server active run over a stale subscription run id', () => {
    expect(
      resolveConversationGenerationCancelTarget({
        subscriptionRunId: '76c4e079-3996-45fb-8176-092d5aeda017',
        activeRun: { runId: '019b96d2-8488-7c5f-9a91-7e39bb11d950', status: 'running' },
      }),
    ).toEqual({ runId: '019b96d2-8488-7c5f-9a91-7e39bb11d950' });
  });

  it('clears local state when the server reports no active run', () => {
    expect(
      resolveConversationGenerationCancelTarget({
        subscriptionRunId: '76c4e079-3996-45fb-8176-092d5aeda017',
        activeRun: null,
        trustServerActiveState: true,
      }),
    ).toBeNull();
  });

  it('falls back to the subscription run id when the server was not queried', () => {
    expect(
      resolveConversationGenerationCancelTarget({
        subscriptionRunId: '76c4e079-3996-45fb-8176-092d5aeda017',
        activeRun: null,
      }),
    ).toEqual({ runId: '76c4e079-3996-45fb-8176-092d5aeda017' });
  });

  it('returns null when neither server nor subscription has a run id', () => {
    expect(resolveConversationGenerationCancelTarget({ activeRun: null })).toBeNull();
  });

  it('detects stale run not found errors for local cleanup', () => {
    expect(isStaleConversationGenerationRunError('Conversation generation run not found: 76c4e079-3996-45fb-8176-092d5aeda017')).toBe(true);
    expect(isStaleConversationGenerationRunError('provider timeout')).toBe(false);
  });
});
