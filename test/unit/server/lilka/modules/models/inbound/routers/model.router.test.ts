import { describe, expect, it } from 'bun:test';
import { ModelRouter } from '@/server/lilka/models/inbound/routers/model.router';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('ModelRouter', () => {
  it('delegates queryModels to use-case', async () => {
    const models = [
      {
        id: '1',
        name: 'gpt-4',
        supportsTools: true,
        supportsStreaming: true,
      },
    ] as any[];

    const router = new ModelRouter(
      createPinoLoggerMock() as any,
      { execute: async () => models } as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );

    const result = await router.queryModels();
    expect(result).toEqual(models);
  });
});
