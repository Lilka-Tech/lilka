import { describe, expect, it } from 'bun:test';
import { ModelService } from '@/server/modules/models/domain/services/model.service';

describe('ModelService', () => {
  it('queries models with provider relation', async () => {
    let capturedArgs: any;

    const service = new ModelService({
      find: async (args: any) => {
        capturedArgs = args;
        return [];
      },
      findOne: async () => null,
      create: (data: any) => data,
      save: async (data: any) => data,
      update: async () => {},
      delete: async () => ({ affected: 0 }),
    } as any);

    await service.queryModels();
    expect(capturedArgs.relations).toContain('provider');
  });

  it('queries models by provider', async () => {
    let capturedWhere: any;

    const service = new ModelService({
      find: async (args: any) => {
        capturedWhere = args;
        return [];
      },
      findOne: async () => null,
      create: (data: any) => data,
      save: async (data: any) => data,
      update: async () => {},
      delete: async () => ({ affected: 0 }),
    } as any);

    await service.queryModelsByProvider('provider-1');
    expect(capturedWhere.where.provider.id).toBe('provider-1');
  });
});
