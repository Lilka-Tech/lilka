import { describe, expect, it } from 'bun:test';
import { TriggerFormatter } from '@/server/lilka/triggers/inbound/formatters/trigger.formatter';
import { TriggerRouter } from '@/server/lilka/triggers/inbound/routers/trigger.router';

describe('TriggerRouter', () => {
  it('delegates queryTriggers to service', async () => {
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
      {
        queryTriggers: async () => triggers,
      } as any,
      formatter,
    );

    const result = await router.queryTriggers();
    expect(result).toEqual(formatter.toDtoList(triggers));
  });
});
