import { describe, expect, it } from 'bun:test';
import { ModelService } from '@/server/lilka/models/domain/services/model.service';
import { StringHelper } from '@/server/shared/domain/helpers/string.helper';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('ModelService', () => {
  it('queries models with provider relation', async () => {
    const service = new ModelService(
      createPinoLoggerMock() as any,
      { findAll: async () => [] } as any,
      new StringHelper(),
    );

    const models = await service.queryModels();
    expect(models).toEqual([]);
  });

  it('queries models by provider', async () => {
    let capturedProviderId = '';

    const service = new ModelService(
      createPinoLoggerMock() as any,
      {
        findByProvider: async (providerId: string) => {
          capturedProviderId = providerId;
          return [];
        },
      } as any,
      new StringHelper(),
    );

    await service.queryModelsByProvider('provider-1');
    expect(capturedProviderId).toBe('provider-1');
  });

  it('updates capabilities for a model', async () => {
    let capturedUpdate: any;
    let capturedId: any;

    const service = new ModelService(
      createPinoLoggerMock() as any,
      {
        updateCapabilities: async (id: any, data: any) => {
          capturedId = id;
          capturedUpdate = data;
        },
      } as any,
      new StringHelper(),
    );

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

    const service = new ModelService(
      createPinoLoggerMock() as any,
      {
        updateCapabilities: async (id: any, data: any) => {
          updates.push({ id, ...data });
        },
      } as any,
      new StringHelper(),
    );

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
