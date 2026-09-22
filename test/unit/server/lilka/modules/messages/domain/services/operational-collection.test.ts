import { expect, test } from 'bun:test';
import { projectOperationalCollection } from '@/server/lilka/messages/domain/services/operational-collection';

test('S1OA-23 projects only declared fields for each presentation and preserves unknown raw data', () => {
  const value = {
    entries: [
      { name: 'one', secret: 'hidden' },
      { name: 'one', secret: 'hidden2' },
    ],
  };
  for (const kind of ['table', 'list', 'cards'] as const) {
    const presentation = kind === 'table' ? { kind, columns: [{ key: 'name', label: 'Name' }] } : { kind, fields: ['name'] };
    expect(
      projectOperationalCollection('obs', value, {
        path: 'entries',
        presentation,
      }),
    ).toEqual({
      kind: 'collection',
      id: 'collection:obs',
      sourceObservationId: 'obs',
      presentation,
      rows: [{ name: 'one' }, { name: 'one' }],
    });
  }
  expect(projectOperationalCollection('obs', value)).toEqual({
    kind: 'collection',
    id: 'collection:obs',
    sourceObservationId: 'obs',
    presentation: { kind: 'raw' },
    raw: value,
  });
});
