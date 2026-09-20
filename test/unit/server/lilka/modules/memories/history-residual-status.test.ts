import { expect, it } from 'bun:test';
import { historyResidualStatus } from '@/client/lilka/features/memories/historyResidualStatus';

it('distinguishes confirmed residual copies from incomplete inspection and verified absence', () => {
  expect(historyResidualStatus('present')).toBe('Residual copies confirmed; physical erasure pending');
  expect(historyResidualStatus('not-inspected')).toBe('Residual copies not yet verified');
  expect(historyResidualStatus('absent')).toBe('No residue found in this provider');
  expect(new Set(['present', 'not-inspected', 'absent'].map((state) => historyResidualStatus(state as 'present'))).size).toBe(3);
});
