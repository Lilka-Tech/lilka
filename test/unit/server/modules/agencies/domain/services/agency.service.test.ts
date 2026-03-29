import { describe, expect, it } from 'bun:test';
import { AgencyService } from '@/server/modules/agencies/domain/services/agency.service';

const makeRepoMock = (overrides: any = {}) => ({
  find: async (args: any) => overrides.find?.(args) ?? [],
  findOne: async (args: any) => overrides.findOne?.(args) ?? null,
  create: (data: any) => data,
  save: async (data: any) => overrides.save?.(data) ?? { ...data, id: 'new-id' },
  update: async () => {},
  delete: async () => ({ affected: 0 }),
});

const makeStepServiceMock = () => ({
  createStep: async () => ({ id: 'step-id', name: 'Entrypoint' }),
  executeStepSequence: async function* () {
    yield { type: 'text-delta', textDelta: '' } as any;
    return '';
  },
});

const makeExecutionServiceMock = () => ({
  createExecution: async () => ({}),
});

const makeOutputWriterMock = () => ({
  writeOutputFile: async () => {},
});

const makeDeletionServiceMock = () => ({
  deleteAgency: async () => {},
});

describe('AgencyService', () => {
  it('queries agencies with relations', async () => {
    let capturedFindArgs: any;

    const repo = makeRepoMock({
      find: async (args: any) => {
        capturedFindArgs = args;
        return [];
      },
    });

    const service = new AgencyService(
      repo as any,
      makeStepServiceMock() as any,
      makeExecutionServiceMock() as any,
      makeOutputWriterMock() as any,
      makeDeletionServiceMock() as any,
    );

    await service.queryAgencies();

    expect(capturedFindArgs.relations).toContain('steps');
    expect(capturedFindArgs.relations).toContain('parentAgency');
  });

  it('creates an agency from input', async () => {
    let savedData: any;

    const repo = makeRepoMock({
      save: async (data: any) => {
        savedData = data;
        return { ...data, id: 'new-id' };
      },
      findOne: async () => ({
        id: 'new-id',
        name: 'Test',
        description: 'desc',
        outputPath: '/out',
        enableDirectChat: false,
        steps: [{ id: 'step-id', name: 'Entrypoint' }],
      }),
    });

    const service = new AgencyService(
      repo as any,
      makeStepServiceMock() as any,
      makeExecutionServiceMock() as any,
      makeOutputWriterMock() as any,
      makeDeletionServiceMock() as any,
    );

    const result = await service.createAgency({
      name: 'Test',
      description: 'desc',
      outputPath: '/out',
    } as any);

    expect(savedData.name).toBe('Test');
    expect(savedData.description).toBe('desc');
    expect(result.name).toBe('Test');
  });
});
