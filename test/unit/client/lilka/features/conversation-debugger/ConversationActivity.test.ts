import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { activityRunsRefetchInterval, messagesForExecution } from '@/client/lilka/features/conversation-debugger/ConversationActivity';

describe('ConversationActivity', () => {
  it('removes the legacy Details & metrics / Traces / Debug header tab switcher and uses DshExecutionInspector directly', () => {
    const source = readFileSync(join(process.cwd(), 'src/client/lilka/features/conversation-debugger/ConversationActivity.tsx'), 'utf-8');
    expect(source).not.toContain('conversation-debugger.tab.details');
    expect(source).not.toContain('conversation-debugger.tab.traces');
    expect(source).not.toContain('PersistedMessagesTelemetryFallback');
    expect(source).toContain('<DshExecutionInspector');
  });

  it('polls immediately while a conversation is generating, including before its first trace appears', () => {
    expect(activityRunsRefetchInterval(true, false)).toBe(1_000);
    expect(activityRunsRefetchInterval(false, true)).toBe(5_000);
    expect(activityRunsRefetchInterval(false, false)).toBe(false);
  });
  it('keeps only messages belonging to the selected execution window', () => {
    const messages = [
      { id: 'before', createdAt: '2026-08-21T12:59:50.000Z' },
      { id: 'user', createdAt: '2026-08-21T12:59:59.000Z' },
      { id: 'assistant', createdAt: '2026-08-21T13:00:08.000Z' },
      { id: 'after', createdAt: '2026-08-21T13:00:20.000Z' },
    ];

    expect(
      messagesForExecution(messages, {
        createdAt: '2026-08-21T13:00:00.000Z',
        completedAt: '2026-08-21T13:00:10.000Z',
        updatedAt: '2026-08-21T13:00:10.000Z',
      }).map((message) => message.id),
    ).toEqual(['user', 'assistant']);
  });
});
