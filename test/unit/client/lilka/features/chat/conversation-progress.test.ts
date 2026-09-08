import { expect, it } from 'bun:test';
import { advanceConversationProgress, type ConversationProgress } from '@/client/lilka/utils/conversation-progress';

it('follows real events, keeps parallel tools active and never treats provider finish as execution completion', () => {
  let progress: ConversationProgress = { phase: 'preparing', startedAt: '2026-09-05T00:00:00Z' };
  progress = advanceConversationProgress(progress, { type: 'generation-progress', phase: 'waiting-provider', occurredAt: '2026-09-05T00:00:01Z' }, []);
  expect(progress.phase).toBe('waiting-provider');
  const active = [{ id: 'second', name: 'second_tool', input: '{}', status: 'running' as const }];
  progress = advanceConversationProgress(progress, { type: 'tool-result', toolCallId: 'first', occurredAt: '2026-09-05T00:00:04Z' }, active);
  expect(progress).toMatchObject({ phase: 'tool-calling', toolName: 'second_tool', lastEventAt: '2026-09-05T00:00:04Z' });
  progress = advanceConversationProgress(progress, { type: 'acp-user-prompt' }, active);
  expect(progress.phase).toBe('awaiting-user');
  progress = advanceConversationProgress(progress, { type: 'acp-user-prompt-resolved' }, active);
  expect(progress.phase).toBe('tool-calling');
  progress = advanceConversationProgress(progress, { type: 'tool-result' }, []);
  expect(progress.phase).toBe('waiting-provider');
  progress = advanceConversationProgress(progress, { type: 'finish', occurredAt: '2026-09-05T00:00:05Z' }, []);
  expect(progress.phase).toBe('finalizing');
  progress = advanceConversationProgress(progress, { type: 'unknown', occurredAt: '2026-09-05T00:00:02Z' }, []);
  expect(progress.lastEventAt).toBe('2026-09-05T00:00:05Z');
  expect(progress.phase).toBe('finalizing');
});
