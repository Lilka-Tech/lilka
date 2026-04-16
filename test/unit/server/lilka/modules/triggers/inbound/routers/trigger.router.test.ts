import { describe, expect, it } from 'bun:test';
import { TriggerFormatter } from '@/server/lilka/triggers/inbound/formatters/trigger.formatter';
import { TriggerRouter } from '@/server/lilka/triggers/inbound/routers/trigger.router';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('TriggerRouter', () => {
  it('delegates queryTriggers to use-case', async () => {
    const triggers = [
      {
        id: '1',
        type: 'file-watch',
        agencyId: 'a',
        isActive: true,
        watchForAdditions: true,
        watchForModifications: false,
      },
    ] as any;

    const formatter = new TriggerFormatter();
    const router = new TriggerRouter(
      createPinoLoggerMock() as any,
      { execute: async () => triggers } as any,
      { execute: async () => null } as any,
      { execute: async () => triggers[0] } as any,
      { execute: async () => triggers[0] } as any,
      { execute: async () => triggers[0] } as any,
      formatter,
    );

    const result = await router.queryTriggers();
    expect(result).toEqual(formatter.toTriggerListResponse(triggers));
  });
});
