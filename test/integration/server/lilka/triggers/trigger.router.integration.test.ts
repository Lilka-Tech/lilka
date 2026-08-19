import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { TriggerRouter } from '@/server/lilka/triggers/inbound/routers/trigger.router';
import { createTriggersTestApp } from './triggers-test.setup';

let app: any;
let triggerRouter: TriggerRouter;

beforeAll(async () => {
  ({ app } = await createTriggersTestApp());
  triggerRouter = app.get(TriggerRouter);
});

afterAll(async () => {
  await app.close();
});

describe('TriggerRouter integration', () => {
  const projectId = '10000000-0000-4000-8000-000000000001';
  let triggerId: string;

  it('creates a trigger through router', async () => {
    const trigger = await triggerRouter.createTrigger({
      projectId,
      name: 'Test Trigger',
      type: 'cron' as any,
      cronExpression: '* * * * *',
      agencyId: '00000000-0000-0000-0000-000000000000',
      isActive: false,
    });
    expect(trigger.id).toBeDefined();
    triggerId = trigger.id;
  });

  it('queries triggers through router', async () => {
    const triggers = await triggerRouter.queryTriggers({ projectId });
    expect(triggers.length).toBeGreaterThanOrEqual(1);
  });

  it('validates cron expression', async () => {
    const result = await triggerRouter.validateCronExpression({ expression: '* * * * *' });
    expect(result.valid).toBe(true);
  });

  it('updates trigger through router', async () => {
    const updated = await triggerRouter.updateTrigger({ projectId, id: triggerId, isActive: false });
    expect(updated!.isActive).toBe(false);
  });

  it('deletes trigger through router', async () => {
    const result = await triggerRouter.deleteTrigger({ projectId, id: triggerId });
    expect(result.success).toBe(true);
    const found = await triggerRouter.queryTriggerById({ projectId, id: triggerId });
    expect(found).toBeNull();
  });
});
