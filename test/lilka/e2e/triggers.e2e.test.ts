import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import { createE2EApp, e2eModules } from './setup';
import { TriggerService } from '@/server/modules/lilka/triggers/domain/services/trigger.service';

let app: any;
let service: TriggerService;

beforeAll(async () => {
  ({ app } = await createE2EApp([e2eModules.triggers]));
  service = app.get(TriggerService);
});

afterAll(async () => {
  await app.close();
});

describe('Triggers E2E', () => {
  it('creates, queries, and deletes triggers', async () => {
    const trigger = await service.createTrigger({
      type: 'file-watch',
      folderPath: '/tmp/e2e',
      agencyId: '00000000-0000-0000-0000-000000000000',
      isActive: false,
      watchForAdditions: true,
      watchForModifications: false,
    });
    expect(trigger.id).toBeDefined();

    const result = await service.queryTriggers();
    expect(result.length).toBeGreaterThanOrEqual(1);

    await service.deleteTrigger(trigger.id);
    const found = await service.queryTriggerById(trigger.id);
    expect(found).toBeNull();
  });
});
