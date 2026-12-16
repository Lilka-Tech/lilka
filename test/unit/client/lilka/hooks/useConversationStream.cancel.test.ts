import { describe, expect, it } from 'bun:test';
import {
  isConversationGenerationResumable,
  isStaleConversationGenerationRunError,
  resolveConversationGenerationCancelTarget,
} from '@/client/lilka/hooks/useConversationStream';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';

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

  it('determines resumability across stopped, failed, unanswered, completed, and closed states', () => {
    const userMsg = { id: 'msg-u1' as any, role: MessageRole.USER, lifecycleStatus: 'completed' as const };
    const cancelledMsg = { id: 'msg-a1' as any, role: MessageRole.ASSISTANT, lifecycleStatus: 'cancelled' as const };
    const failedMsg = { id: 'msg-a2' as any, role: MessageRole.ASSISTANT, lifecycleStatus: 'failed' as const };
    const completedMsg = { id: 'msg-a3' as any, role: MessageRole.ASSISTANT, lifecycleStatus: 'completed' as const };

    expect(isConversationGenerationResumable({ isGenerating: false, messages: [] })).toBe(false);
    expect(isConversationGenerationResumable({ isGenerating: true, messages: [userMsg, cancelledMsg] })).toBe(false);
    expect(isConversationGenerationResumable({ isGenerating: false, messages: [userMsg, cancelledMsg] })).toBe(true);
    expect(isConversationGenerationResumable({ isGenerating: false, messages: [userMsg, failedMsg] })).toBe(true);
    expect(isConversationGenerationResumable({ isGenerating: false, messages: [userMsg] })).toBe(true);
    expect(isConversationGenerationResumable({ isGenerating: false, messages: [userMsg, completedMsg] })).toBe(false);
    expect(
      isConversationGenerationResumable({
        isGenerating: false,
        latestRun: { status: 'waiting_input', executorKind: 'closed' },
        messages: [userMsg, cancelledMsg],
      }),
    ).toBe(false);
    // Unpersisted optimistic user bubble alone is not server-resumable
    expect(
      isConversationGenerationResumable({
        isGenerating: false,
        messages: [{ id: 'pending-123' as any, role: MessageRole.USER }],
      }),
    ).toBe(false);
    // Superseded empty assistant message reveals unanswered user message underneath
    expect(
      isConversationGenerationResumable({
        isGenerating: false,
        messages: [userMsg, { ...failedMsg, contextExclusionReason: 'superseded_by_continuation' }],
      }),
    ).toBe(true);
  });
});
