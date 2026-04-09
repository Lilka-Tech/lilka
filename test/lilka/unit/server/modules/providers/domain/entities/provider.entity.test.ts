import { describe, expect, it } from 'bun:test';
import { ProviderEntity } from '@/server/modules/lilka/providers/domain/entities/provider.entity';

describe('ProviderEntity', () => {
  it('can be instantiated', () => {
    const entity = new ProviderEntity();
    expect(entity).toBeInstanceOf(ProviderEntity);
  });
});
