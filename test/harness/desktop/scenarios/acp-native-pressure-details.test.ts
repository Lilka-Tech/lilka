import { expect, test } from 'bun:test';
import { assertNativePressureDetailPage } from './acp-native-pressure.mjs';

test('native packaged detail oracle pins identity/representation, exact cursor and bounded page', () => {
  const reference = { type: 'journal-transcript-reference', version: 1, executionId: 'execution', throughSequence: 20, ownerKind: 'conversation' },
    scope = { messageId: 'message', conversationId: 'conversation', reference, cursor: { afterSequence: 2, afterPartIndex: 1 } },
    page = {
      messageId: 'message',
      ownerId: 'conversation',
      source: reference,
      representation: 'journal-redacted',
      parts: [{ sequence: 2, partIndex: 2, payload: { type: 'tool-result', output: 'safe' } }],
      nextCursor: { afterSequence: 2, afterPartIndex: 2 },
      done: false,
    };
  expect(assertNativePressureDetailPage(page, scope)).toBe(page);
  for (const mutate of [
    (value: any) => (value.ownerId = 'foreign'),
    (value: any) => (value.source.throughSequence = 21),
    (value: any) => (value.representation = 'canonical-raw'),
    (value: any) => value.parts.push(value.parts[0]),
    (value: any) => (value.nextCursor.afterPartIndex = 3),
    (value: any) => (value.parts[0].payload.output = 'x'.repeat(20000)),
  ]) {
    const value = structuredClone(page);
    mutate(value);
    expect(() => assertNativePressureDetailPage(value, scope)).toThrow();
  }
});
