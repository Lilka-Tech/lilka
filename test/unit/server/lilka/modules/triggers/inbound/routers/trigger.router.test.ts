import { describe, expect, it } from 'bun:test';
import { toTriggerListResponse } from '@/server/lilka/triggers/inbound/dtos/trigger.dto';
import { TriggerRouter } from '@/server/lilka/triggers/inbound/routers/trigger.router';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('TriggerRouter', () => {
  it('delegates queryTriggers to use-case', async () => {
    const triggers = [
      {
        id: '1',
        projectId: 'p-1',
        type: 'file-watch' as any,
        agencyId: 'a',
        isActive: true,
        watchForAdditions: true,
        watchForModifications: false,
      },
    ] as any;

    const router = new TriggerRouter(
      createPinoLoggerMock() as any,
      { execute: async () => triggers } as any,
      { execute: async () => null } as any,
      { execute: async () => triggers[0] } as any,
      { execute: async () => triggers[0] } as any,
      { execute: async () => triggers[0] } as any,
    );

    const result = await router.queryTriggers({ projectId: 'p-1' });
    expect(result).toEqual(toTriggerListResponse(triggers));
  });
});
