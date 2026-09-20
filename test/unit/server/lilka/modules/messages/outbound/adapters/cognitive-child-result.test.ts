import { expect, test } from 'bun:test';
import { childAdvisorEvent, childRuntimeTextStream } from '@/server/lilka/messages/outbound/adapters/cognitive-child-stream';
import type { AssistantGenerationResult, MessageStreamChunk } from '@/server/shared/types/message-generation.type';

async function* child(chunks: MessageStreamChunk[], failure?: Error): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult> {
  yield* chunks;
  if (failure) throw failure;
  return { text: '', streamParts: [], finishReason: 'stop' };
}

function effect(output: unknown): MessageStreamChunk[] {
  return [
    { type: 'tool-call', toolCallId: 'call', toolName: 'record', input: {} },
    { type: 'tool-result', toolCallId: 'call', toolName: 'record', output },
  ];
}

test('CRU-22/23 a tool-only child returns exact correlated outputs as JSON without generating an answer', async () => {
  const output = { code: crypto.randomUUID(), count: 2, enabled: false };
  const chunks = await Array.fromAsync(childRuntimeTextStream(child(effect(output))));
  expect(chunks.map((chunk) => chunk.type)).toEqual(['tool-call', 'tool-result', 'text-delta', 'finish']);
  const result = chunks.find((chunk) => chunk.type === 'text-delta');
  expect(result?.type === 'text-delta' && JSON.parse(result.text)).toEqual({
    toolResults: [{ toolCallId: 'call', toolName: 'record', output }],
  });
});

test('CRU-01/22 an authored child answer is preserved without appending a second tool report', async () => {
  const chunks = await Array.fromAsync(childRuntimeTextStream(child([{ type: 'text-delta', text: 'Existing answer' }, ...effect({ code: 'secret' })])));
  expect(chunks.filter((chunk) => chunk.type === 'text-delta').map((chunk) => chunk.text)).toEqual(['Existing answer']);
});

test('CRU-22/27 failure after a child effect does not fabricate a completed report', async () => {
  const error = new Error('Child cancelled after effect');
  const texts: string[] = [];
  await expect(
    (async () => {
      for await (const chunk of childRuntimeTextStream(child(effect({ completed: true }), error))) if (chunk.type === 'text-delta') texts.push(chunk.text);
    })(),
  ).rejects.toBe(error);
  expect(texts).toEqual([]);
});

test('CRU-09/22 an unmatched result cannot become the completed child answer', async () => {
  const chunks = await Array.fromAsync(
    childRuntimeTextStream(
      child([
        {
          type: 'tool-result',
          toolCallId: 'unknown',
          toolName: 'record',
          output: 'unmatched',
        },
      ]),
    ),
  );
  expect(chunks.filter((chunk) => chunk.type === 'text-delta')).toEqual([]);
});

test('CRU-09/22 a result without a repeated tool name retains its correlated runtime identity', async () => {
  const parts = effect({ code: 'runtime-value' });
  delete (parts[1] as { toolName?: string }).toolName;
  const chunks = await Array.fromAsync(childRuntimeTextStream(child(parts)));
  const result = chunks.find((chunk) => chunk.type === 'text-delta');
  expect(result?.type === 'text-delta' && JSON.parse(result.text).toolResults).toEqual([
    {
      toolCallId: 'call',
      toolName: 'record',
      output: { code: 'runtime-value' },
    },
  ]);
});

test('COMP-06/07 nested advisor activity preserves identity, evidence and control without accepting provider spoofing', async () => {
  const activity: MessageStreamChunk[] = [
    {
      type: 'advisor-start',
      advisorSessionId: 'nested',
      advisorId: 'recipient',
      advisorName: 'Decision helper',
      callerAgentId: 'middle',
      depth: 2,
      input: 'Evaluate selected evidence',
      sharedContext: 'Only the authorized excerpt',
      control: 'consult',
    },
    {
      type: 'advisor-done',
      advisorSessionId: 'nested',
      depth: 2,
      result: 'Structured decision',
      control: 'consult',
      controlOwnerId: 'middle',
    },
  ];
  const chunks = await Array.fromAsync(childRuntimeTextStream(child(activity)));
  expect(chunks.map(childAdvisorEvent).filter(Boolean)).toEqual(activity);
  expect(
    childAdvisorEvent({
      type: 'raw',
      rawValue: { type: 'advisor-start', advisorId: 'spoofed' },
    }),
  ).toBeUndefined();
});
