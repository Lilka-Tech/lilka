import { describe, expect, it } from 'bun:test';
import { NotFoundException } from '@nestjs/common';
import { WriteAgencyOutputUseCase } from '@/server/lilka/agencies/domain/use-cases/write-agency-output.use-case';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('WriteAgencyOutputUseCase', () => {
  it('writes output via output writer when agency exists', async () => {
    let writerArgs: any;

    const outputWriter = {
      writeOutputFile: async (agency: any, output: string) => {
        writerArgs = { agency, output };
      },
    } as any;

    const queryById = {
      execute: async (id: string) => [{ id, name: 'A', outputPath: '/out' }, null],
    } as any;

    const useCase = new WriteAgencyOutputUseCase(createPinoLoggerMock() as any, outputWriter, queryById);
    const [, error] = await useCase.execute('a1', 'Hello');

    expect(error).toBeNull();
    expect(writerArgs.agency.id).toBe('a1');
    expect(writerArgs.output).toBe('Hello');
  });

  it('throws NotFoundException when agency not found', async () => {
    const outputWriter = { writeOutputFile: async () => {} } as any;
    const queryById = { execute: async () => [null, null] } as any;

    const useCase = new WriteAgencyOutputUseCase(createPinoLoggerMock() as any, outputWriter, queryById);
    const [, error] = await useCase.execute('missing', 'x');
    expect(error).toBeInstanceOf(NotFoundException);
  });
});
