import { describe, expect, it } from 'bun:test';
import { ModelRouter } from '@/server/modules/lilka/models/inbound/routers/model.router';

describe('ModelRouter', () => {
  it('delegates queryModels to service', async () => {
    const models = [{ id: '1', name: 'gpt-4' }] as any[];

    const router = new ModelRouter({
      queryModels: async () => models,
    } as any);

    const result = await router.queryModels();
    expect(result).toEqual(models);
  });
});
