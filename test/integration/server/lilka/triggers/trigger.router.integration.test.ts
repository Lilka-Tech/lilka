import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { TriggerRouter } from '@/server/lilka/triggers/inbound/routers/trigger.router';
import { TriggersModule } from '@/server/lilka/triggers/triggers.module';
import { createTestApp } from '../setup';

let app: any;
let triggerRouter: TriggerRouter;

beforeAll(async () => {
  ({ app } = await createTestApp([TriggersModule]));
  triggerRouter = app.get(TriggerRouter);
});

afterAll(async () => {
  await app.close();
});

describe('TriggerRouter integration', () => {
  let triggerId: string;

  it('creates a trigger through router', async () => {
    const trigger = await triggerRouter.createTrigger({
      name: 'Test Trigger',
      type: 'cron',
      cronExpression: '* * * * *',
      agencyId: '00000000-0000-0000-0000-000000000000',
      isActive: false,
    });
    expect(trigger.id).toBeDefined();
    triggerId = trigger.id;
  });

  it('creates a webhook trigger through router', async () => {
    const trigger = await triggerRouter.createTrigger({
      name: 'Webhook Trigger',
      type: 'webhook',
      webhookSlug: 'router-webhook',
      webhookSecret: 'secret',
      agencyId: '00000000-0000-0000-0000-000000000000',
      isActive: false,
    });
    expect(trigger.webhookPath).toBe('/webhook/triggers/router-webhook');
    await triggerRouter.deleteTrigger({ id: trigger.id });
  });

  it('queries triggers through router', async () => {
    const triggers = await triggerRouter.queryTriggers();
    expect(triggers.length).toBeGreaterThanOrEqual(1);
  });

  it('validates cron expression', async () => {
    const result = await triggerRouter.validateCronExpression({ expression: '* * * * *' });
    expect(result.valid).toBe(true);
  });

  it('updates trigger through router', async () => {
    const updated = await triggerRouter.updateTrigger({ id: triggerId, isActive: false });
    expect(updated!.isActive).toBe(false);
  });

  it('deletes trigger through router', async () => {
    const result = await triggerRouter.deleteTrigger({ id: triggerId });
    expect(result.success).toBe(true);
    const found = await triggerRouter.queryTriggerById({ id: triggerId });
    expect(found).toBeNull();
  });
});
