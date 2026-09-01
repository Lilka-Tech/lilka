import { describe, expect, it } from 'bun:test';
import {
  prioritizeQueuedConversationMessage,
  removeQueuedConversationMessage,
  type QueuedConversationMessage,
  updateQueuedConversationMessage,
} from '@/client/lilka/hooks/useConversationStream';

const queue: QueuedConversationMessage[] = [
  { id: 'first', userPrompt: 'Primeira' },
  { id: 'second', userPrompt: 'Segunda', attachments: [{ id: 'attachment', name: 'file.txt', mimeType: 'text/plain', size: 1 }] },
];

describe('conversation message queue', () => {
  it('edits queued text without losing uploaded attachments', () => {
    const updated = updateQueuedConversationMessage(queue, 'second', 'Segunda editada');
    expect(updated[1]).toEqual({ ...queue[1], userPrompt: 'Segunda editada' });
    expect(queue[1]?.userPrompt).toBe('Segunda');
  });

  it('removes a selected queued message', () => {
    expect(removeQueuedConversationMessage(queue, 'first')).toEqual([queue[1]]);
  });

  it('only directs an existing queued message and preserves the others', () => {
    expect(prioritizeQueuedConversationMessage(queue, 'second').map((message) => message.id)).toEqual(['second', 'first']);
    expect(prioritizeQueuedConversationMessage(queue, 'missing')).toBe(queue);
  });
});
