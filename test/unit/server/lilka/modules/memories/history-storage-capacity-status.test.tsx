import { expect, it } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { HistoryStorageCapacityStatus } from '@/client/lilka/features/memories/components/HistoryStorageCapacityStatus';

it('shows observed quota excess only for measured usage above the limit', () => {
  for (const bytes of [undefined, 0, 99, 100]) {
    expect(renderToStaticMarkup(<HistoryStorageCapacityStatus bytes={bytes} maxBytes={100} />)).toBe('');
  }
  const markup = renderToStaticMarkup(<HistoryStorageCapacityStatus bytes={105} maxBytes={100} />);
  expect(markup).toContain('role="status"');
  expect(markup).toContain('acima do limite em 5 bytes');
  expect(markup).toContain('a entrega fica pendente');
  expect(markup).toContain('não exclui memórias derivadas');
  expect(markup).toContain('Arquivos não indexados e filas locais');
});
