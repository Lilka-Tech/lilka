import { describe, expect, it } from 'bun:test';
import { NotFoundException } from '@nestjs/common';
import { CreateAgencyUseCase } from '@/server/lilka/agencies/domain/use-cases/create-agency.use-case';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const makeLogger = () => createPinoLoggerMock() as any;

describe('CreateAgencyUseCase', () => {
  it('creates agency without synthetic default steps and returns reloaded entity', async () => {
    let savedData: any;

    const repo = {
      create: async (data: any) => {
        savedData = data;
        return { ...data, id: 'new-id' };
      },
    } as any;

    const queryById = {
      execute: async (id: string) => ({ id, name: 'Test', steps: [] }),
    } as any;

    const useCase = new CreateAgencyUseCase(makeLogger(), repo, queryById);

    const result = await useCase.execute({
      name: 'Test',
      description: 'desc',
      outputPath: '/out',
      outputFormat: 'md',
      enableDirectChat: false,
    });

    expect(savedData.name).toBe('Test');
    expect((result as any).steps).toHaveLength(0);
    expect(result.id).toBe('new-id');
  });

  it('throws NotFoundException if reload returns null', async () => {
    const repo = {
      create: async (data: any) => ({ ...data, id: 'orphan' }),
    } as any;
    const queryById = { execute: async () => null } as any;

    const useCase = new CreateAgencyUseCase(makeLogger(), repo, queryById);

    await expect(
      useCase.execute({
        name: 'x',
        description: 'y',
        outputFormat: 'md',
        enableDirectChat: false,
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
