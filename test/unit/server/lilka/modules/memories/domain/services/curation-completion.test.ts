import { expect, it } from 'bun:test';
import { curationCompletionState } from '@/server/lilka/memories/domain/services/curation-completion';

it('requires every observed day to be published and never hides partial provider failure', () => {
  const batch = { purpose: 'chronicle' as const, sources: [{ localDate: '2026-09-06' }, { localDate: '2026-09-07' }] } as any;
  expect(curationCompletionState(batch, true, [], [])).toBe('partial');
  expect(curationCompletionState(batch, true, [], [{ localDate: '2026-09-06' }])).toBe('partial');
  expect(curationCompletionState(batch, true, [], batch.sources)).toBe('completed');
  const memory = { ...batch, purpose: 'memory' as const };
  expect(curationCompletionState(memory, true, [], [])).toBe('completed');
  expect(curationCompletionState(memory, false, [], [])).toBe('partial');
  expect(curationCompletionState(memory, true, [{ status: 'completed' }, { status: 'failed' }], [])).toBe('partial');
  expect(curationCompletionState(memory, true, [{ status: 'completed' }, { status: 'unknown' }], [])).toBe('unknown');
  expect(curationCompletionState(memory, true, [{ status: 'running' }], [])).toBe('unknown');
});
