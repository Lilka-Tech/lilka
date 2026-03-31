import { describe, expect, it } from 'bun:test';
import { ModelEntity } from '@/server/modules/models/domain/entities/model.entity';

describe('ModelEntity', () => {
  it('can be instantiated', () => {
    const entity = new ModelEntity();
    expect(entity).toBeInstanceOf(ModelEntity);
  });
});
