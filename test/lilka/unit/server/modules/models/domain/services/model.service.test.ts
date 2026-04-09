import { describe, expect, it } from 'bun:test';
import { ModelService } from '@/server/modules/lilka/models/domain/services/model.service';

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

  it('updates capabilities for a model', async () => {
    let capturedUpdate: any;
    let capturedId: any;

    const service = new ModelService({
      find: async () => [],
      findOne: async () => null,
      create: (data: any) => data,
      save: async (data: any) => data,
      update: async (id: any, data: any) => {
        capturedId = id;
        capturedUpdate = data;
      },
      delete: async () => ({ affected: 0 }),
    } as any);

    await service.updateCapabilities('model-1', {
      openRouterId: 'openai/gpt-4o',
      inputModalities: ['text', 'image'],
      outputModalities: ['text'],
    });

    expect(capturedId).toBe('model-1');
    expect(capturedUpdate.openRouterId).toBe('openai/gpt-4o');
    expect(capturedUpdate.inputModalities).toEqual(['text', 'image']);
    expect(capturedUpdate.outputModalities).toEqual(['text']);
  });

  it('bulk updates capabilities for multiple models', async () => {
    const updates: any[] = [];

    const service = new ModelService({
      find: async () => [],
      findOne: async () => null,
      create: (data: any) => data,
      save: async (data: any) => data,
      update: async (id: any, data: any) => {
        updates.push({ id, ...data });
      },
      delete: async () => ({ affected: 0 }),
    } as any);

    await service.bulkUpdateCapabilities([
      {
        id: 'model-1',
        openRouterId: 'openai/gpt-4o',
        inputModalities: ['text', 'image'],
        outputModalities: ['text'],
      },
      {
        id: 'model-2',
        openRouterId: 'anthropic/claude-3.5-sonnet',
        inputModalities: ['text'],
        outputModalities: ['text'],
      },
    ]);

    expect(updates).toHaveLength(2);
    expect(updates[0].id).toBe('model-1');
    expect(updates[1].id).toBe('model-2');
  });
});
