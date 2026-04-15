import { describe, expect, it } from 'bun:test';
import { UpdateAgencyUseCase } from '@/server/lilka/agencies/domain/use-cases/update-agency.use-case';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('UpdateAgencyUseCase', () => {
  it('updates agency, strips id/undefined, publishes event and returns reloaded entity', async () => {
    let updatedId: string | undefined;
    let updatedData: any;
    const events: any[] = [];

    const repo = {
      update: async (id: string, data: any) => {
        updatedId = id;
        updatedData = data;
      },
    } as any;

    const eventPublisher = {
      publish: (topic: string, payload: any) => events.push({ topic, payload }),
    } as any;

    const queryById = {
      execute: async (id: string) => ({ id, name: 'Updated' }),
    } as any;

    const useCase = new UpdateAgencyUseCase(
      createPinoLoggerMock() as any,
      repo,
      eventPublisher,
      queryById,
    );

    const result = await useCase.execute({
      id: 'a1',
      name: 'Updated',
      description: undefined,
    });

    expect(updatedId).toBe('a1');
    expect(updatedData).toEqual({ name: 'Updated' });
    expect(result?.id).toBe('a1');
    expect(events).toHaveLength(1);
    expect(events[0].topic).toBe('agency.updated');
  });

  it('returns null and skips event when reload not found', async () => {
    const events: any[] = [];
    const repo = { update: async () => {} } as any;
    const eventPublisher = {
      publish: (topic: string, payload: any) => events.push({ topic, payload }),
    } as any;
    const queryById = { execute: async () => null } as any;

    const useCase = new UpdateAgencyUseCase(
      createPinoLoggerMock() as any,
      repo,
      eventPublisher,
      queryById,
    );
    const result = await useCase.execute({ id: 'missing', name: 'X' });

    expect(result).toBeNull();
    expect(events).toHaveLength(0);
  });
});
