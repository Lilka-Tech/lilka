import { describe, expect, it } from 'bun:test';
import { TriggerService } from '@/server/modules/triggers/domain/services/trigger.service';

describe('TriggerService', () => {
  it('queries triggers with pagination', async () => {
    let capturedArgs: any;

    const service = new TriggerService({
      find: async () => [],
      findAndCount: async (args: any) => {
        capturedArgs = args;
        return [[], 0];
      },
      findOne: async () => null,
      create: (data: any) => data,
      save: async (data: any) => data,
      remove: async () => {},
    } as any);

    const result = await service.queryTriggers({ limit: 10, offset: 0 });
    expect(result.data).toEqual([]);
    expect(result.total).toBe(0);
    expect(capturedArgs.take).toBe(10);
    expect(capturedArgs.skip).toBe(0);
  });

  it('returns null when deleting non-existent trigger', async () => {
    const service = new TriggerService({
      find: async () => [],
      findAndCount: async () => [[], 0],
      findOne: async () => null,
      create: (data: any) => data,
      save: async (data: any) => data,
      remove: async () => {},
    } as any);

    const result = await service.deleteTrigger('nonexistent');
    expect(result).toBeNull();
  });
});
