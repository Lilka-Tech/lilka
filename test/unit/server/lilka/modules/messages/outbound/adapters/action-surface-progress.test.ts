import { expect, it } from 'bun:test';
import { ActionProgressChannel, streamActionProgress } from '@/server/lilka/messages/outbound/adapters/action-surface-progress';
import type { AssistantGenerationResult, MessageStreamChunk } from '@/server/shared/types/message-generation.type';

it('streams child progress before the selected action finishes and preserves the final result', async () => {
  const channel = new ActionProgressChannel();
  let release: () => void = () => {};
  const effect = new Promise<void>((resolve) => {
    release = resolve;
  });
  const source = async function* (): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown> {
    channel.push({ type: 'subagent-start', subagentId: 'worker', depth: 1, role: 'worker' });
    await effect;
    yield { type: 'tool-result', toolCallId: 'call', toolName: 'spawn_subagent', output: 'done' };
    return { text: 'done', streamParts: [] };
  };
  const stream = streamActionProgress(source(), channel);
  expect((await stream.next()).value).toEqual({ type: 'subagent-start', subagentId: 'worker', depth: 1, role: 'worker' });
  release();
  expect((await stream.next()).value?.type).toBe('tool-result');
  const end = await stream.next();
  expect(end.done).toBe(true);
  expect(end.value.text).toBe('done');
});
