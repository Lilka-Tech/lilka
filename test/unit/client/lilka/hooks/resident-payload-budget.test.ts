import { expect, test } from 'bun:test';
import { ResidentPayloadBudget, UI_GLOBAL_BYTES } from '@/client/lilka/hooks/resident-payload-budget';
import { createStreamUiState, reduceStreamTextDelta } from '@/client/lilka/utils/stream-event-state';
import { admitStreamPresentationEvent, logicalPayloadUpperBytes } from '@/client/lilka/utils/stream-presentation-budget';

test('SC13/SC38 per-conversation and global reservation count all observers and release ownership', () => {
  const budget = new ResidentPayloadBudget();
  const mib = 1024 * 1024;
  expect(budget.acquire('history', 'a', 2 * mib)).toBe(true);
  expect(budget.acquire('live', 'a', 4 * mib)).toBe(true);
  expect(budget.acquire('more', 'a', 3 * mib)).toBe(false);
  for (let n = 0; n < 13; n++) expect(budget.acquire(`other${n}`, `c${n}`, 2 * mib)).toBe(true);
  expect(budget.inspect().reservedBytes).toBe(UI_GLOBAL_BYTES);
  expect(budget.acquire('overflow', 'new', 1)).toBe(false);
  budget.release('live');
  expect(budget.acquire('overflow', 'new', mib)).toBe(true);
  expect(budget.inspect().byConversation.a).toBe(2 * mib);
});
test('SC17/SC38 long preview releases parser transcript/tool/child representations rather than parsing an unsafe tail', () => {
  const state = createStreamUiState();
  let admitted = 0;
  for (let n = 0; n < 10000; n++) {
    const event = { type: 'text-delta', text: '<think>private</think>visible-😀\n' };
    if (admitStreamPresentationEvent(state, event, 'DURABLE_DETAIL_NOTICE')) {
      reduceStreamTextDelta(state, event.text);
      admitted++;
    }
  }
  expect(admitted).toBeLessThan(10000);
  expect(state.presentationDeferred).toBe(true);
  expect(state.text).toBe('DURABLE_DETAIL_NOTICE');
  expect(state.rawText).toBe('');
  expect(state.reasoning).toBe('');
  expect(state.parts).toEqual([{ type: 'text', text: 'DURABLE_DETAIL_NOTICE' }]);
  expect(state.subagents.size).toBe(0);
  expect(logicalPayloadUpperBytes(state)).toBeLessThan(4096);
});
