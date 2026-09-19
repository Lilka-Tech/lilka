import { expect, mock, test } from 'bun:test';
import { QueryDecisionModelsUseCase } from '@/server/lilka/agents/domain/use-cases/query-decision-models.use-case';

test('decision model catalog returns persisted models in ascending name order', async () => {
  const models = [
    { id: 'fake', name: 'Fake', backendKind: 'fake' },
    { id: 'jev', name: 'Jev', backendKind: 'jev' },
  ];
  const find = mock(async (_options: unknown) => models);
  const query = new QueryDecisionModelsUseCase({ info: () => {} } as never, { find } as never);
  expect(await query.execute()).toEqual(models);
  expect(find.mock.calls[0]?.[0]).toEqual({ order: { name: 'ASC' } });
});

test('decision model catalog does not hide storage failures as an empty catalog', async () => {
  const failure = new Error('catalog unavailable');
  const query = new QueryDecisionModelsUseCase(
    { info: () => {} } as never,
    {
      find: async () => {
        throw failure;
      },
    } as never,
  );
  await expect(query.execute()).rejects.toBe(failure);
});
