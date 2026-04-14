import { describe, expect, it } from 'bun:test';
import { AgencyNotFoundError } from '@/server/lilka/agencies/domain/errors/agency-not-found.error';
import { WriteAgencyOutputUseCase } from '@/server/lilka/agencies/domain/use-cases/write-agency-output.use-case';

describe('WriteAgencyOutputUseCase', () => {
  it('writes output via output writer when agency exists', async () => {
    let writerArgs: any;

    const outputWriter = {
      writeOutputFile: async (agency: any, output: string) => {
        writerArgs = { agency, output };
      },
    } as any;

    const queryById = {
      execute: async (id: string) => ({ id, name: 'A', outputPath: '/out' }),
    } as any;

    const useCase = new WriteAgencyOutputUseCase(outputWriter, queryById);
    await useCase.execute('a1', 'Hello');

    expect(writerArgs.agency.id).toBe('a1');
    expect(writerArgs.output).toBe('Hello');
  });

  it('throws AgencyNotFoundError when agency not found', async () => {
    const outputWriter = { writeOutputFile: async () => {} } as any;
    const queryById = { execute: async () => null } as any;

    const useCase = new WriteAgencyOutputUseCase(outputWriter, queryById);
    await expect(useCase.execute('missing', 'x')).rejects.toBeInstanceOf(AgencyNotFoundError);
  });
});
