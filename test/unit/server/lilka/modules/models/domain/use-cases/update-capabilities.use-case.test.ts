import { describe, expect, it } from 'bun:test';
import { UpdateCapabilitiesUseCase } from '@/server/lilka/models/domain/use-cases/update-capabilities.use-case';

const loggerMock = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} };

describe('UpdateCapabilitiesUseCase', () => {
  it('delegates to repository.updateCapabilities with payload', async () => {
    let capturedUpdate: any;
    let capturedId: any;

    const useCase = new UpdateCapabilitiesUseCase(
      loggerMock as any,
      {
        updateCapabilities: async (id: any, data: any) => {
          capturedId = id;
          capturedUpdate = data;
        },
      } as any,
    );

    await useCase.execute('model-1', {
      openRouterId: 'openai/gpt-4o',
      inputModalities: ['text', 'image'],
      outputModalities: ['text'],
    });

    expect(capturedId).toBe('model-1');
    expect(capturedUpdate.openRouterId).toBe('openai/gpt-4o');
    expect(capturedUpdate.inputModalities).toEqual(['text', 'image']);
    expect(capturedUpdate.outputModalities).toEqual(['text']);
  });
});
