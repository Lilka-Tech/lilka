import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { assertPressureTerminal } from './storage-pressure.mjs';

function snapshot(text: string, status = 'completed', lifecycleStatus = 'completed') {
  const body = JSON.stringify([{ partIndex: 0, type: 'text-delta', payload: { text } }]);
  return {
    runs: [{ id: 'run', status }],
    messages: [{ id: 'assistant', role: 'assistant', content: JSON.stringify(text), lifecycleStatus }],
    batches: [{ id: 'batch', modelCallId: 'model', partIndexStart: 0, partIndexEnd: 0, body, digest: createHash('sha256').update(body).digest('hex') }],
  };
}
test('writer/consumer pressure oracle requires canonical exact durable prefix and explicit cancellation', () => {
  const after = snapshot('PREFIX', 'cancelled', 'cancelled');
  expect(assertPressureTerminal(after, after, { cancel: true, prefix: 'PREFIX', final: 'FORBIDDEN' }).confirmedUtf8Bytes).toBe(6);
  for (const mutate of [
    (x: any) => (x.messages[0].content = '"other"'),
    (x: any) => (x.messages[0].lifecycleStatus = 'failed'),
    (x: any) => (x.runs[0].status = 'running'),
    (x: any) => (x.batches[0].digest = 'mutated'),
  ]) {
    const changed = structuredClone(after);
    mutate(changed);
    expect(() => assertPressureTerminal(after, changed, { cancel: true, prefix: 'PREFIX', final: 'FORBIDDEN' })).toThrow();
  }
  const complete = snapshot('PREFIX_FINAL');
  expect(assertPressureTerminal(complete, complete, { cancel: false, prefix: 'PREFIX', final: '_FINAL' }).committedBatches).toBe(1);
});
