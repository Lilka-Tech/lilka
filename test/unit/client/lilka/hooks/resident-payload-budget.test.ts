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

test('40 KB acp-commands, non-rendered control events and wire envelopes never trigger preview deferral on normal text streams', () => {
  const state = createStreamUiState();
  const commands = Array.from({ length: 200 }, (_, index) => ({
    name: `cmd-${index}`,
    description: `Slash command description ${'d'.repeat(180)} #${index}`,
    inputHint: '<input>',
  }));
  expect(Buffer.byteLength(JSON.stringify(commands))).toBeGreaterThan(40_000);

  const nonRenderedEvents = [
    { type: 'conversation-created', conversationId: 'conv-1', occurredAt: '2026-12-16T15:00:00.000Z', eventIndex: 0 },
    { type: 'generation-progress', phase: 'waiting-provider', occurredAt: '2026-12-16T15:00:00.100Z', eventIndex: 1 },
    { type: 'acp-commands', commands, occurredAt: '2026-12-16T15:00:00.200Z', eventIndex: -1 },
    { type: 'context-usage', usedTokens: 4000, contextWindow: 200000, source: 'acp', occurredAt: '2026-12-16T15:00:00.300Z', eventIndex: 2 },
    { type: 'provider-fallback', from: 'a', to: 'b', providerType: 'model', reason: 'retry' },
    { type: 'finish-step', finishReason: 'stop' },
    { type: 'finish', finishReason: 'stop' },
  ];
  for (const event of nonRenderedEvents) {
    expect(admitStreamPresentationEvent(state, event, 'DURABLE_DETAIL_NOTICE')).toBe(true);
  }
  expect(state.presentationDeferred).toBeFalsy();

  // 400 normal tokens (~16 KB of text) carrying full server wire metadata (~650 bytes each if unstripped).
  let offset = 0;
  for (let n = 0; n < 400; n++) {
    const text = `token-${String(n).padStart(3, '0')} `;
    const event = {
      type: 'text-delta',
      text,
      occurredAt: '2026-12-16T15:00:01.000Z',
      eventIndex: n,
      runId: '00000000-0000-4000-8000-000000000099',
      conversationId: '00000000-0000-4000-8000-000000000001',
      journalSource: {
        streamKey: '00000000-0000-4000-8000-0000000000aa',
        sourceStart: n,
        sourceEnd: n + 1,
        textStart: offset,
        textEnd: offset + text.length,
      },
    };
    offset += text.length;
    expect(admitStreamPresentationEvent(state, event, 'DURABLE_DETAIL_NOTICE')).toBe(true);
    reduceStreamTextDelta(state, text);
  }

  expect(state.presentationDeferred).toBeFalsy();
  expect(state.text).toContain('token-000 ');
  expect(state.text).toContain('token-399 ');
  expect(state.text).not.toContain('DURABLE_DETAIL_NOTICE');
});
