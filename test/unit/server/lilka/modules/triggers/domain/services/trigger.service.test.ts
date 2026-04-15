import { describe, expect, it } from 'bun:test';
import { TriggerService } from '@/server/lilka/triggers/domain/services/trigger.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const mockRepo = {
  findAll: async () => [],
  findById: async () => null,
  create: async (data: any) => data,
  update: async () => null,
  remove: async () => null,
} as any;

const mockEventPublisher = {
  publish: () => {},
} as any;

describe('TriggerService', () => {
  it('queries all triggers', async () => {
    const service = new TriggerService(createPinoLoggerMock() as any, mockRepo, mockEventPublisher);

    const result = await service.queryTriggers();
    expect(result).toEqual([]);
  });

  it('returns null when deleting non-existent trigger', async () => {
    const service = new TriggerService(createPinoLoggerMock() as any, mockRepo, mockEventPublisher);

    const result = await service.deleteTrigger('nonexistent');
    expect(result).toBeNull();
  });
});
