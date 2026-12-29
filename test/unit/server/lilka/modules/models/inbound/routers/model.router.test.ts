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
      {} as any,
      {} as any,
    );

    const result = await router.queryModels();
    expect(result).toEqual(models);
  });

  it('forces connected-account model re-discovery via syncAccountModels', async () => {
    const calls: boolean[] = [];
    const router = new ModelRouter(
      createPinoLoggerMock() as any,
      { execute: async () => [], syncAccountModels: async (force: boolean) => calls.push(force) } as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );

    const result = await router.syncAccountModels();
    expect(result).toEqual({ success: true });
    expect(calls).toEqual([true]);
  });
});
