import { expect, it } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { HistoryStorageCapacityStatus } from '@/client/lilka/features/memories/components/HistoryStorageCapacityStatus';

it('shows observed quota excess only for measured usage above the limit', () => {
  for (const bytes of [undefined, 0, 99, 100]) {
    expect(renderToStaticMarkup(<HistoryStorageCapacityStatus bytes={bytes} maxBytes={100} />)).toBe('');
  }
  const markup = renderToStaticMarkup(<HistoryStorageCapacityStatus bytes={105} maxBytes={100} />);
  expect(markup).toContain('role="status"');
  expect(markup).toContain('exceeds the limit by 5 bytes');
  expect(markup).toContain('delivery remains pending');
  expect(markup).toContain('does not delete derived memories');
  expect(markup).toContain('Unindexed files and local queues');
});
