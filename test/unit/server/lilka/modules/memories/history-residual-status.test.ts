import { expect, it } from 'bun:test';
import { historyResidualStatus } from '@/client/lilka/features/memories/historyResidualStatus';

it('distinguishes confirmed residual copies from incomplete inspection and verified absence', () => {
  expect(historyResidualStatus('present')).toBe('Cópias residuais confirmadas; apagamento físico pendente');
  expect(historyResidualStatus('not-inspected')).toBe('Cópias residuais ainda não verificadas');
  expect(historyResidualStatus('absent')).toBe('Resíduos verificados ausentes neste provedor');
  expect(new Set(['present', 'not-inspected', 'absent'].map((state) => historyResidualStatus(state as 'present'))).size).toBe(3);
});
