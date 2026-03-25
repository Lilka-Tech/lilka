import { describe, expect, it } from 'bun:test';
import { TriggerService } from '@/server/modules/triggers/domain/services/trigger.service';

describe('TriggerService', () => {
  it('queries all triggers', async () => {
    const service = new TriggerService({
      find: async () => [],
      findOne: async () => null,
      create: (data: any) => data,
      save: async (data: any) => data,
      remove: async () => {},
    } as any);

    const result = await service.queryTriggers();
    expect(result).toEqual([]);
  });

  it('returns null when deleting non-existent trigger', async () => {
    const service = new TriggerService({
      find: async () => [],
      findOne: async () => null,
      create: (data: any) => data,
      save: async (data: any) => data,
      remove: async () => {},
    } as any);

    const result = await service.deleteTrigger('nonexistent');
    expect(result).toBeNull();
  });
});
