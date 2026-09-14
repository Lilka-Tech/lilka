import { expect, it } from 'bun:test';
import { historyEvidenceStatus } from '@/client/lilka/features/memories/historyEvidenceStatus';

it('distinguishes retention, deletion and unavailable evidence without promising complete erasure', () => {
  expect(historyEvidenceStatus('available').label).toBe('Available');
  expect(historyEvidenceStatus('expired').description).toBe('Raw history was removed by retention. Derived Chronicles and memories may remain.');
  expect(historyEvidenceStatus('deleted').description).toContain('residual copies');
  expect(historyEvidenceStatus('unavailable').description).toContain('does not prove expiration');
  expect(new Set(['available', 'expired', 'deleted', 'unavailable'].map((state) => historyEvidenceStatus(state).label)).size).toBe(4);
  for (const state of [null, undefined, '', 'constructor', 'new-state']) {
    expect(historyEvidenceStatus(state).label).toBe('Status unconfirmed');
  }
});
