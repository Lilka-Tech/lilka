import { expect, it } from 'bun:test';
import { AiAdapter } from '@/server/lilka/messages/outbound/adapters/ai.adapter';

it('accepts tool-only acknowledged routing after a rejected tool call without erasing its trace', () => {
  const adapter = Object.create(AiAdapter.prototype) as any;
  const parts = [
    { type: 'tool-result', toolName: 'write_operational_memory', toolCallId: 'rejected', output: { success: false, error: 'Scope mismatch' } },
    { type: 'tool-call', toolName: 'send_task', toolCallId: 'route', input: {} },
    { type: 'tool-result', toolName: 'send_task', toolCallId: 'route', output: { success: true } },
  ];
  expect(() => adapter.assertMeaningfulGeneration({ taskId: 'task' }, { name: 'fixture' }, { accumulatedText: '', streamParts: parts })).not.toThrow();
  expect(parts[0].output?.error).toBe('Scope mismatch');
  expect(parts).toHaveLength(3);
});

it('does not hide rejected handoff, stream failure or explicit cancellation', () => {
  const adapter = Object.create(AiAdapter.prototype) as any;
  const parts = [
    { type: 'tool-call', toolName: 'send_task', toolCallId: 'route', input: {} },
    { type: 'tool-result', toolName: 'send_task', toolCallId: 'route', output: { success: false, error: 'Rejected route' } },
  ];
  expect(() => adapter.assertMeaningfulGeneration({ taskId: 'task' }, { name: 'fixture' }, { accumulatedText: '', streamParts: parts })).toThrow(
    'Rejected route',
  );
  parts[1].output = { success: true, error: '' };
  expect(() =>
    adapter.assertMeaningfulGeneration(
      { taskId: 'task' },
      { name: 'fixture' },
      { accumulatedText: '', streamParts: [...parts, { type: 'error', error: new Error('transport failed') }] },
    ),
  ).toThrow('transport failed');
  expect(() =>
    adapter.assertMeaningfulGeneration(
      { taskId: 'task', abortSignal: AbortSignal.abort(new Error('cancelled')) },
      { name: 'fixture' },
      { accumulatedText: '', streamParts: parts },
    ),
  ).toThrow('cancelled');
});

it('CRU-22 preserves a child control result but never hides a subsequent stream failure', () => {
  const adapter = Object.create(AiAdapter.prototype) as any;
  const params = { childExecution: { delegation: 'caller' } };
  const parts = [{ type: 'tool-call', toolName: 'submit_result', toolCallId: 'result', input: { result: 'done' } }];
  expect(() => adapter.assertMeaningfulGeneration(params, { name: 'child' }, { accumulatedText: '', streamParts: parts })).not.toThrow();
  expect(() =>
    adapter.assertMeaningfulGeneration(
      params,
      { name: 'child' },
      { accumulatedText: 'partial', streamParts: [...parts, { type: 'error', error: new Error('child failed') }] },
    ),
  ).toThrow('child failed');
});
