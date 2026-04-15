import { describe, expect, it } from 'bun:test';
import { NotFoundException } from '@nestjs/common';
import { CreateAgencyUseCase } from '@/server/lilka/agencies/domain/use-cases/create-agency.use-case';

const makeStepMock = () => ({
  createStep: async () => ({ id: 'step-id' }),
});

const makeLogger = () => ({ setContext: () => {}, log: () => {} }) as any;

describe('CreateAgencyUseCase', () => {
  it('creates agency, creates default steps, publishes event and returns reloaded entity', async () => {
    let savedData: any;
    const createdSteps: any[] = [];
    const events: any[] = [];

    const repo = {
      create: async (data: any) => {
        savedData = data;
        return { ...data, id: 'new-id' };
      },
    } as any;

    const stepService = {
      createStep: async (input: any) => {
        createdSteps.push(input);
        return { id: 'step' };
      },
    } as any;

    const eventPublisher = {
      publish: (topic: string, payload: any) => events.push({ topic, payload }),
    } as any;

    const queryById = {
      execute: async (id: string) => ({ id, name: 'Test', steps: createdSteps }),
    } as any;

    const useCase = new CreateAgencyUseCase(
      makeLogger(),
      repo,
      stepService,
      eventPublisher,
      queryById,
    );

    const result = await useCase.execute({
      name: 'Test',
      description: 'desc',
      outputPath: '/out',
      outputFormat: 'md',
      enableDirectChat: false,
    });

    expect(savedData.name).toBe('Test');
    expect(createdSteps).toHaveLength(2);
    expect(createdSteps[0].name).toBe('Entrypoint');
    expect(createdSteps[1].name).toBe('Output');
    expect(events).toHaveLength(1);
    expect(events[0].topic).toBe('agency.created');
    expect(result.id).toBe('new-id');
  });

  it('throws NotFoundException if reload returns null', async () => {
    const repo = {
      create: async (data: any) => ({ ...data, id: 'orphan' }),
    } as any;
    const stepService = makeStepMock() as any;
    const eventPublisher = { publish: () => {} } as any;
    const queryById = { execute: async () => null } as any;

    const useCase = new CreateAgencyUseCase(
      makeLogger(),
      repo,
      stepService,
      eventPublisher,
      queryById,
    );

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
