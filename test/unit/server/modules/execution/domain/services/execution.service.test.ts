import { describe, expect, it } from 'bun:test';
import { ExecutionService } from '@/server/modules/execution/domain/services/execution.service';

describe('ExecutionService.createExecution', () => {
  it('persists output when provided', async () => {
    let createInput: any;

    const repositoryMock = {
      create: (data: any) => {
        createInput = data;
        return data;
      },
      save: async (data: any) => data,
    };

    const service = new ExecutionService(repositoryMock as any);

    await service.createExecution({
      type: 'raw',
      input: 'in',
      output: 'out',
    });

    expect(createInput).toMatchObject({
      type: 'raw',
      input: 'in',
      output: 'out',
    });
  });
});
