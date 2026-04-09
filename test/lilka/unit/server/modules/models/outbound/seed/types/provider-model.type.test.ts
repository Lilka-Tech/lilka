import { describe, expect, it } from 'bun:test';
import type { ProviderModel } from '@/server/modules/lilka/models/outbound/seed/types/provider-model.type';

describe('ProviderModel type', () => {
  it('requires id field', () => {
    const model: ProviderModel = { id: 'test-model' };
    expect(model.id).toBe('test-model');
  });

  it('allows extra properties', () => {
    const model: ProviderModel = { id: 'test', name: 'Test Model', description: 'A model' };
    expect(model.name).toBe('Test Model');
  });
});
