import { expect, test } from 'bun:test';
import { AiAdapter } from '@/server/lilka/messages/outbound/adapters/ai.adapter';

// Assert durable/output values, independent of the writer's implementation.
test('CRU-18/26 authored memory arguments replace the draft in history and streaming provenance', async () => {
  const adapter = Object.create(AiAdapter.prototype) as any;
  const state = { streamParts: [{ type: 'tool-call', toolCallId: 'write', toolName: 'write_operational_memory', input: { body: 'draft' } }] };
  const input = { body: 'approved' };
  const pending = new Map([['write', { toolName: 'write_operational_memory', input }]]);
  const journal: unknown[] = [];
  const emitted: unknown[] = [];
  for await (const part of adapter.drainAuthoredArguments(pending, state, (event: unknown) => journal.push(event))) emitted.push(part);
  expect(state.streamParts[0].input).toEqual(input);
  expect(emitted).toEqual([{ type: 'tool-call', toolCallId: 'write', toolName: 'write_operational_memory', input, inputReplaced: true }]);
  expect(journal).toEqual(emitted);
  expect(pending.size).toBe(0);
});

test('CRU-26 a fast writer waits for its original call before replacing arguments, while failure still flushes audit', async () => {
  const adapter = Object.create(AiAdapter.prototype) as any;
  const pending = new Map([['write', { toolName: 'write_operational_memory', input: { body: 'approved' } }]]);
  const state = { streamParts: [] };
  const normal: unknown[] = [];
  for await (const part of adapter.drainAuthoredArguments(pending, state)) normal.push(part);
  expect(normal).toEqual([]);
  expect(pending.size).toBe(1);
  const failed: unknown[] = [];
  for await (const part of adapter.drainAuthoredArguments(pending, state, undefined, true)) failed.push(part);
  expect(failed).toHaveLength(1);
  expect(pending.size).toBe(0);
});
