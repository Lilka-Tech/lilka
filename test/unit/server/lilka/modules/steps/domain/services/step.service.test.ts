import { describe, expect, it } from 'bun:test';
import { StepService } from '@/server/lilka/steps/domain/services/step.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('StepService', () => {
  it('queries steps with options', async () => {
    let capturedOptions: any;

    const service = new StepService(
      createPinoLoggerMock() as any,
      {
        findAll: async (opts: any) => {
          capturedOptions = opts;
          return { data: [], total: 0 };
        },
      } as any,
      { publish: () => {} } as any,
    );

    await service.querySteps({ limit: 10, offset: 0 });
    expect(capturedOptions).toEqual({ limit: 10, offset: 0 });
  });
});

describe('StepService quality-gate validations', () => {
  // Helper: mock repo that returns specific steps
  function createService(stepsMap: Record<string, any>) {
    const mockRepo = {
      findById: async (id: string) => stepsMap[id] || null,
      findByAgency: async (agencyId: string) =>
        Object.values(stepsMap).filter((s: any) => s.agencyId === agencyId),
      create: async (data: any) => ({ id: 'new-step', ...data }),
      update: async (data: any) => ({ ...stepsMap[data.id], ...data }),
      delete: async () => ({ affected: 1 }),
      findAll: async () => ({ data: [], total: 0 }),
    } as any;
    return new StepService(createPinoLoggerMock() as any, mockRepo, { publish: () => {} } as any);
  }

  it('rejects quality-gate without agentId', async () => {
    const service = createService({});
    await expect(
      service.createStep({
        agencyId: 'a1',
        name: 'QA',
        isQualityGate: true,
        returnToStepId: 's1',
        order: 2,
      }),
    ).rejects.toThrow(/agentId/i);
  });

  it('rejects quality-gate without returnToStepId', async () => {
    const service = createService({});
    await expect(
      service.createStep({
        agencyId: 'a1',
        name: 'QA',
        isQualityGate: true,
        agentId: 'ag1',
        order: 2,
      }),
    ).rejects.toThrow(/returnToStepId/i);
  });

  it('rejects returnToStepId that does not exist', async () => {
    const service = createService({});
    await expect(
      service.createStep({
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
    const service = createService({
      'child-1': { id: 'child-1', order: 0, agencyId: 'a1', parentId: 'parent-1' },
    });
    await expect(
      service.createStep({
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
    const service = createService({
      s3: { id: 's3', order: 3, agencyId: 'a1', parentId: null },
    });
    await expect(
      service.createStep({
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
    const service = createService({
      s1: { id: 's1', order: 0, agencyId: 'a1', parentId: null },
    });
    const result = await service.createStep({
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
    const service = createService({});
    const result = await service.createStep({
      agencyId: 'a1',
      name: 'Regular Step',
    });
    expect(result).toBeDefined();
  });
});
