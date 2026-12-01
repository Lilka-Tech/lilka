import { expect, test } from 'bun:test';
import { StreamSourceReconciler } from '@/client/lilka/utils/stream-source-reconciliation';

const source = (sourceStart: number, sourceEnd: number, textStart: number, textEnd: number) => ({
  streamKey: 'synthetic-model-call',
  sourceStart,
  sourceEnd,
  textStart,
  textEnd,
});
test('SC17/SC38 provisional A to committed AB applies suffix only across global reasoning/text offsets', () => {
  const reconcile = new StreamSourceReconciler();
  const apply = (event: any) => {
    const decision = reconcile.prepare(event);
    decision.commit();
    return decision;
  };
  expect(apply({ type: 'reasoning-delta', text: '🧠', journalSource: source(0, 1, 0, 2) }).gap).toBe(false);
  expect(apply({ type: 'text-delta', text: 'A', journalSource: source(1, 2, 2, 3) }).event.text).toBe('A');
  expect(apply({ type: 'text-delta', text: 'AB', journalSource: source(1, 3, 2, 4) }).event.text).toBe('B');
  expect(apply({ type: 'text-delta', text: 'AB', journalSource: source(1, 3, 2, 4) }).duplicate).toBe(true);
  expect(apply({ type: 'tool-call', journalSource: { streamKey: 'synthetic-model-call', sourceStart: 3, sourceEnd: 4 } }).gap).toBe(false);
  expect(apply({ type: 'text-delta', text: 'C', journalSource: source(4, 5, 4, 5) }).event.text).toBe('C');
});
test('SC17 source cursor advances only after successful application and unknown/malformed tails signal defer', () => {
  const reconcile = new StreamSourceReconciler();
  const event = { type: 'text-delta', text: 'A', journalSource: source(0, 1, 0, 1) };
  const rejected = reconcile.prepare(event);
  expect(reconcile.inspect()).toBe(0);
  expect(reconcile.prepare(event).duplicate).toBe(false);
  rejected.commit();
  expect(reconcile.inspect()).toBe(1);
  expect(reconcile.prepare({ type: 'text-delta', text: 'tail', journalSource: source(3, 4, 10, 14) }).gap).toBe(true);
  expect(new StreamSourceReconciler().prepare({ type: 'text-delta', text: 'private tail', journalSource: source(2, 3, 1, 13) }).gap).toBe(true);
  expect(new StreamSourceReconciler().prepare({ type: 'text-delta', text: '😀', journalSource: source(0, 1, 0, 4) }).gap).toBe(true);
});
