import { describe, expect, it } from 'bun:test';
import { NotFoundException } from '@nestjs/common';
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

    const useCase = new WriteAgencyOutputUseCase(
      { setContext: () => {}, log: () => {} } as any,
      outputWriter,
      queryById,
    );
    await useCase.execute('a1', 'Hello');

    expect(writerArgs.agency.id).toBe('a1');
    expect(writerArgs.output).toBe('Hello');
  });

  it('throws NotFoundException when agency not found', async () => {
    const outputWriter = { writeOutputFile: async () => {} } as any;
    const queryById = { execute: async () => null } as any;

    const useCase = new WriteAgencyOutputUseCase(
      { setContext: () => {}, log: () => {} } as any,
      outputWriter,
      queryById,
    );
    await expect(useCase.execute('missing', 'x')).rejects.toBeInstanceOf(NotFoundException);
  });
});
