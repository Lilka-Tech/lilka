import { describe, expect, it } from 'bun:test';
import { DeleteTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/delete-trigger.use-case';

const loggerStub = { info: () => {}, error: () => {}, debug: () => {}, warn: () => {} } as any;

describe('DeleteTriggerUseCase', () => {
  it('deletes a trigger and notifies watchers', async () => {
    let notifiedDeleted = false;
    const trigger = { id: 't-1' };

    const useCase = new DeleteTriggerUseCase(
      loggerStub,
      {
        remove: async () => trigger,
      } as any,
      {
        notifyDeleted: () => {
          notifiedDeleted = true;
        },
      } as any,
    );

    const result = await useCase.execute('t-1');
    expect(result).toBe(trigger as any);
    expect(notifiedDeleted).toBe(true);
  });

  it('returns null when trigger not found', async () => {
    let notifiedDeleted = false;

    const useCase = new DeleteTriggerUseCase(
      loggerStub,
      {
        remove: async () => null,
      } as any,
      {
        notifyDeleted: () => {
          notifiedDeleted = true;
        },
      } as any,
    );
    // Actually, notifyDeleted should not be called if result is null.
    // Let's check use case logic.

    const result = await useCase.execute('missing');
    expect(result).toBeNull();
    expect(notifiedDeleted).toBe(false);
  });
});
