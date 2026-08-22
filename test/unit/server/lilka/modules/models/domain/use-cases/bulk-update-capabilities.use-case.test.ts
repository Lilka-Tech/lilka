import { describe, expect, it } from 'bun:test';
import { BulkUpdateCapabilitiesUseCase } from '@/server/lilka/models/domain/use-cases/bulk-update-capabilities.use-case';

const loggerMock = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} };

describe('BulkUpdateCapabilitiesUseCase', () => {
  it('invokes repository.updateCapabilities once per update', async () => {
    const updates: any[] = [];

    const useCase = new BulkUpdateCapabilitiesUseCase(
      loggerMock as any,
      {
        updateCapabilities: async (id: any, data: any) => {
          updates.push({ id, ...data });
        },
      } as any,
    );

    await useCase.execute([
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
