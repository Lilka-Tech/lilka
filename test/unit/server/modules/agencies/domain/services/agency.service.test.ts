import { describe, expect, it } from 'bun:test';
import { AgencyService } from '@/server/modules/agencies/domain/services/agency.service';

describe('AgencyService', () => {
  it('queries agencies with relations', async () => {
    let capturedFindArgs: any;

    const repositoryMock = {
      find: async (args: any) => {
        capturedFindArgs = args;
        return [];
      },
      findOne: async () => null,
      create: (data: any) => data,
      save: async (data: any) => data,
      update: async () => {},
      delete: async () => ({ affected: 0 }),
    };

    const service = new AgencyService(
      repositoryMock as any,
      {
        executeStepSequence: async function* () {
          yield { type: 'text-delta', textDelta: '' } as any;
          return '';
        },
      } as any,
      { createExecution: async () => ({}) } as any,
    );

    await service.queryAgencies();

    expect(capturedFindArgs.relations).toContain('steps');
    expect(capturedFindArgs.relations).toContain('parentAgency');
  });

  it('creates an agency from input', async () => {
    let createdData: any;

    const repositoryMock = {
      find: async () => [],
      findOne: async () => null,
      create: (data: any) => data,
      save: async (data: any) => {
        createdData = data;
        return { ...data, id: 'new-id' };
      },
      update: async () => {},
      delete: async () => ({ affected: 0 }),
    };

    const service = new AgencyService(
      repositoryMock as any,
      {
        executeStepSequence: async function* () {
          yield { type: 'text-delta', textDelta: '' } as any;
          return '';
        },
      } as any,
      { createExecution: async () => ({}) } as any,
    );

    await service.createAgency({ name: 'Test', description: 'desc', outputPath: '/out' } as any);

    expect(createdData.name).toBe('Test');
    expect(createdData.description).toBe('desc');
  });
});
