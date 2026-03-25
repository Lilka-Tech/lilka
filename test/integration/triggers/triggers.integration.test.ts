import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import { createTestApp, modules } from '../setup';
import { TriggerService } from '@/server/modules/triggers/domain/services/trigger.service';

let app: any;
let service: TriggerService;

beforeAll(async () => {
  ({ app } = await createTestApp([modules.triggers]));
  service = app.get(TriggerService);
});

afterAll(async () => {
  await app.close();
});

describe('TriggerService integration', () => {
  let triggerId: string;

  it('creates a trigger', async () => {
    const trigger = await service.createTrigger({
      folderPath: '/tmp/test-watch',
      agencyId: '00000000-0000-0000-0000-000000000000',
      isActive: false,
      watchForAdditions: true,
      watchForModifications: false,
    });
    expect(trigger.id).toBeDefined();
    expect(trigger.folderPath).toBe('/tmp/test-watch');
    triggerId = trigger.id;
  });

  it('queries triggers with pagination', async () => {
    const result = await service.queryTriggers({ limit: 10, offset: 0 });
    expect(result.data.length).toBeGreaterThanOrEqual(1);
    expect(result.total).toBeGreaterThanOrEqual(1);
  });

  it('queries trigger by id', async () => {
    const found = await service.queryTriggerById(triggerId);
    expect(found).not.toBeNull();
    expect(found!.folderPath).toBe('/tmp/test-watch');
  });

  it('updates a trigger', async () => {
    const updated = await service.updateTrigger({ id: triggerId, filePattern: '.*\\.ts' });
    expect(updated).not.toBeNull();
    expect(updated!.filePattern).toBe('.*\\.ts');
  });

  it('returns null when updating non-existent trigger', async () => {
    const result = await service.updateTrigger({
      id: '00000000-0000-0000-0000-000000000000',
      isActive: false,
    });
    expect(result).toBeNull();
  });

  it('deletes a trigger', async () => {
    const deleted = await service.deleteTrigger(triggerId);
    expect(deleted).not.toBeNull();
    const found = await service.queryTriggerById(triggerId);
    expect(found).toBeNull();
  });
});
