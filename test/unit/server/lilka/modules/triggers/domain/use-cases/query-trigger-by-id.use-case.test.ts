import { describe, expect, it } from 'bun:test';
import { QueryTriggerByIdUseCase } from '@/server/lilka/triggers/domain/use-cases/query-trigger-by-id.use-case';

const loggerStub = { info: () => {} } as any;

describe('QueryTriggerByIdUseCase', () => {
  it('returns trigger by id', async () => {
    const trigger = { id: 't-1' } as any;
    let receivedId: string | undefined;
    const useCase = new QueryTriggerByIdUseCase(loggerStub, {
      findById: async (id: string) => {
        receivedId = id;
        return trigger;
      },
    } as any);

    const result = await useCase.execute('t-1');
    expect(receivedId).toBe('t-1');
    expect(result).toBe(trigger);
  });

  it('returns null when not found', async () => {
    const useCase = new QueryTriggerByIdUseCase(loggerStub, {
      findById: async () => null,
    } as any);

    expect(await useCase.execute('missing')).toBeNull();
  });
});
