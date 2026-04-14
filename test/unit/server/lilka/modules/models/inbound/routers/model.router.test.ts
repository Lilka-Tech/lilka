import { describe, expect, it } from 'bun:test';
import { ModelFormatter } from '@/server/lilka/models/inbound/formatters/model.formatter';
import { ModelRouter } from '@/server/lilka/models/inbound/routers/model.router';

describe('ModelRouter', () => {
  it('delegates queryModels to service', async () => {
    const models = [
      {
        id: '1',
        name: 'gpt-4',
        supportsTools: true,
        supportsStreaming: true,
      },
    ] as any[];

    const formatter = new ModelFormatter();
    const router = new ModelRouter(
      {
        queryModels: async () => models,
      } as any,
      formatter,
    );

    const result = await router.queryModels();
    expect(result).toEqual(formatter.toDtoList(models));
  });
});
