import { describe, expect, it } from 'bun:test';
import { CreateStepUseCase } from '@/server/lilka/steps/domain/use-cases/create-step.use-case';
import { QualityGateValidator } from '@/server/lilka/steps/domain/validators/quality-gate.validator';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const makeLogger = () => createPinoLoggerMock() as any;

function createUseCase(stepsMap: Record<string, any>) {
  const mockRepo = {
    findById: async (id: string) => stepsMap[id] || null,
    findByAgency: async (agencyId: string) => Object.values(stepsMap).filter((s: any) => s.agencyId === agencyId),
    create: async (data: any) => ({ id: 'new-step', ...data }),
  } as any;
  const validator = new QualityGateValidator(makeLogger(), mockRepo);
  return new CreateStepUseCase(makeLogger(), mockRepo, { publish: () => {} } as any, validator);
}

describe('CreateStepUseCase quality-gate validations', () => {
  it('rejects quality-gate without agentId', async () => {
    const useCase = createUseCase({});
    await expect(
      useCase.execute({
        agencyId: 'a1',
        name: 'QA',
        isQualityGate: true,
        returnToStepId: 's1',
        order: 2,
      }),
    ).rejects.toThrow(/agentId/i);
  });

  it('rejects quality-gate without returnToStepId', async () => {
    const useCase = createUseCase({});
    await expect(
      useCase.execute({
        agencyId: 'a1',
        name: 'QA',
        isQualityGate: true,
        agentId: 'ag1',
        order: 2,
      }),
    ).rejects.toThrow(/returnToStepId/i);
  });

  it('rejects returnToStepId that does not exist', async () => {
    const useCase = createUseCase({});
    await expect(
      useCase.execute({
        agencyId: 'a1',
        name: 'QA',
        isQualityGate: true,
        agentId: 'ag1',
        returnToStepId: 'nonexistent',
        order: 2,
      }),
    ).rejects.toThrow(/not found/i);
  });

  it('rejects returnToStepId pointing to parallel child', async () => {
    const useCase = createUseCase({
      'child-1': { id: 'child-1', order: 0, agencyId: 'a1', parentId: 'parent-1' },
    });
    await expect(
      useCase.execute({
        agencyId: 'a1',
        name: 'QA',
        isQualityGate: true,
        agentId: 'ag1',
        returnToStepId: 'child-1',
        order: 2,
      }),
    ).rejects.toThrow();
  });

  it('rejects returnToStepId with equal or higher order', async () => {
    const useCase = createUseCase({
      s3: { id: 's3', order: 3, agencyId: 'a1', parentId: null },
    });
    await expect(
      useCase.execute({
        agencyId: 'a1',
        name: 'QA',
        isQualityGate: true,
        agentId: 'ag1',
        returnToStepId: 's3',
        order: 2,
      }),
    ).rejects.toThrow(/order/i);
  });

  it('accepts valid quality-gate configuration', async () => {
    const useCase = createUseCase({
      s1: { id: 's1', order: 0, agencyId: 'a1', parentId: null },
    });
    const result = await useCase.execute({
      agencyId: 'a1',
      name: 'QA',
      isQualityGate: true,
      agentId: 'ag1',
      returnToStepId: 's1',
      order: 2,
    });
    expect(result).toBeDefined();
  });

  it('skips validation when isQualityGate is false', async () => {
    const useCase = createUseCase({});
    const result = await useCase.execute({
      agencyId: 'a1',
      name: 'Regular Step',
    });
    expect(result).toBeDefined();
  });
});
