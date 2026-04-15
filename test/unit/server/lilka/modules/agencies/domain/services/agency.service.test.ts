import { describe, expect, it } from 'bun:test';
import { AgencyService } from '@/server/lilka/agencies/domain/services/agency.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const makeRepoMock = (overrides: any = {}) => ({
  findAll: async () => overrides.findAll?.() ?? [],
  findById: async (id: string) => overrides.findById?.(id) ?? null,
  create: async (data: any) => overrides.create?.(data) ?? { ...data, id: 'new-id' },
  update: async () => {},
  delete: async () => {},
});

const makeStepServiceMock = () => ({
  createStep: async () => ({ id: 'step-id', name: 'Entrypoint' }),
});

const makeOutputWriterMock = () => ({
  writeOutputFile: async () => {},
});

describe('AgencyService', () => {
  it('queries agencies with relations', async () => {
    const repo = makeRepoMock({
      findAll: async () => [],
    });

    const service = new AgencyService(
      createPinoLoggerMock() as any,
      repo as any,
      makeStepServiceMock() as any,
      makeOutputWriterMock() as any,
      { publish: () => {} } as any,
    );

    const agencies = await service.queryAgencies();
    expect(agencies).toEqual([]);
  });

  it('creates an agency from input', async () => {
    let savedData: any;

    const repo = makeRepoMock({
      create: async (data: any) => {
        savedData = data;
        return { ...data, id: 'new-id' };
      },
      findById: async () => ({
        id: 'new-id',
        name: 'Test',
        description: 'desc',
        outputPath: '/out',
        enableDirectChat: false,
        steps: [{ id: 'step-id', name: 'Entrypoint' }],
      }),
    });

    const service = new AgencyService(
      createPinoLoggerMock() as any,
      repo as any,
      makeStepServiceMock() as any,
      makeOutputWriterMock() as any,
      { publish: () => {} } as any,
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

  it('writes output via outputWriter', async () => {
    let writerCalled = false;
    let writerArgs: any;

    const repo = makeRepoMock({
      findById: async () => ({
        id: 'agency-1',
        name: 'Test Agency',
        outputPath: '/out',
      }),
    });

    const service = new AgencyService(
      createPinoLoggerMock() as any,
      repo as any,
      makeStepServiceMock() as any,
      {
        writeOutputFile: async (agency: any, output: string) => {
          writerCalled = true;
          writerArgs = { agency, output };
        },
      } as any,
      { publish: () => {} } as any,
    );

    await service.writeOutput('agency-1', 'Final output');

    expect(writerCalled).toBe(true);
    expect(writerArgs.output).toBe('Final output');
    expect(writerArgs.agency.id).toBe('agency-1');
  });
});
