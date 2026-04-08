import { describe, expect, it } from 'bun:test';
import { TriggerRouter } from '@/server/modules/lilka/triggers/inbound/routers/trigger.router';

describe('TriggerRouter', () => {
  it('delegates queryTriggers to service', async () => {
    const triggers = [{ id: '1' }] as any;

    const router = new TriggerRouter({
      queryTriggers: async () => triggers,
    } as any);

    const result = await router.queryTriggers();
    expect(result).toEqual(triggers);
  });
});
