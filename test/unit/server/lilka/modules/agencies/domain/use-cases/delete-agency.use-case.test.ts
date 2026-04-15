import { describe, expect, it } from 'bun:test';
import { DeleteAgencyUseCase } from '@/server/lilka/agencies/domain/use-cases/delete-agency.use-case';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('DeleteAgencyUseCase', () => {
  it('deletes the agency and publishes event', async () => {
    let deletedId: string | undefined;
    const events: any[] = [];

    const repo = {
      delete: async (id: string) => {
        deletedId = id;
      },
    } as any;

    const eventPublisher = {
      publish: (topic: string, payload: any) => events.push({ topic, payload }),
    } as any;

    const useCase = new DeleteAgencyUseCase(createPinoLoggerMock() as any, repo, eventPublisher);
    await useCase.execute('a1');

    expect(deletedId).toBe('a1');
    expect(events).toEqual([{ topic: 'agency.deleted', payload: 'a1' }] as any);
  });
});
