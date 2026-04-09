import { describe, expect, it } from 'bun:test';
import { ModelPreferenceEntity } from '@/server/modules/lilka/user-settings/domain/entities/model-preference.entity';

describe('ModelPreferenceEntity', () => {
  it('can be instantiated', () => {
    const entity = new ModelPreferenceEntity();
    expect(entity).toBeInstanceOf(ModelPreferenceEntity);
  });
});
