import { expect, it } from 'bun:test';
import { historyEvidenceStatus } from '@/client/lilka/features/memories/historyEvidenceStatus';

it('distinguishes retention, deletion and unavailable evidence without promising complete erasure', () => {
  expect(historyEvidenceStatus('available').label).toBe('Disponível');
  expect(historyEvidenceStatus('expired').description).toContain('derivados podem permanecer');
  expect(historyEvidenceStatus('deleted').description).toContain('cópias residuais');
  expect(historyEvidenceStatus('unavailable').description).toContain('não comprova expiração');
  expect(new Set(['available', 'expired', 'deleted', 'unavailable'].map((state) => historyEvidenceStatus(state).label)).size).toBe(4);
  for (const state of [null, undefined, '', 'constructor', 'new-state']) {
    expect(historyEvidenceStatus(state).label).toBe('Estado não confirmado');
  }
});
