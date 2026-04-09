import { describe, expect, it } from 'bun:test';
import { TriggerEntity } from '@/server/modules/lilka/triggers/domain/entities/trigger.entity';

describe('TriggerEntity', () => {
  it('can be instantiated', () => {
    const entity = new TriggerEntity();
    expect(entity).toBeInstanceOf(TriggerEntity);
  });
});
