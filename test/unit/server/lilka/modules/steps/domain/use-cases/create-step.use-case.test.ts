import { describe, expect, it } from 'bun:test';
import { AgencyStepOrderService } from '@/server/lilka/steps/domain/services/agency-step-order.service';
import { CreateStepUseCase } from '@/server/lilka/steps/domain/use-cases/create-step.use-case';
import { StepReferenceValidator } from '@/server/lilka/steps/domain/validators/step-reference.validator';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const makeLogger = () => createPinoLoggerMock() as any;

function createUseCase(stepsMap: Record<string, any>, options: { agencies?: Record<string, any>; agents?: Record<string, any> } = {}) {
  const mockRepo = {
    findById: async (id: string) => stepsMap[id] || null,
    findByAgency: async (agencyId: string) => Object.values(stepsMap).filter((s: any) => s.agencyId === agencyId),
    create: async (data: any) => ({ id: 'new-step', ...data }),
  } as any;
  const agencyRepo = {
    findById: async (id: string) => {
      const agency = options.agencies && Object.hasOwn(options.agencies, id) ? options.agencies[id] : { id, name: id };
      if (!agency) throw new Error(`Agency with id ${id} not found`);
      return agency;
    },
  } as any;
  const agentRepo = {
    findAgentById: async (id: string) => {
      const agent = options.agents && Object.hasOwn(options.agents, id) ? options.agents[id] : { id, name: id };
      if (!agent) throw new Error(`Agent with id ${id} not found`);
      return agent;
    },
  } as any;
  const referenceValidator = new StepReferenceValidator(makeLogger(), mockRepo, agencyRepo, agentRepo, new AgencyStepOrderService());
  return new CreateStepUseCase(makeLogger(), mockRepo, referenceValidator);
}

describe('CreateStepUseCase validations', () => {
  it('creates step when configuration is valid', async () => {
    const useCase = createUseCase({});
    const result = await useCase.execute({
      agencyId: 'a1',
      name: 'Regular Step',
    });
    expect(result).toBeDefined();
  });

  it('rejects missing agencyId before persistence', async () => {
    const useCase = createUseCase(
      {},
      {
        agencies: { a1: null },
      },
    );

    await expect(
      useCase.execute({
        agencyId: 'a1',
        name: 'Regular Step',
      }),
    ).rejects.toThrow(/Agency with id a1 not found/);
  });

  it('rejects missing agentId before persistence', async () => {
    const useCase = createUseCase(
      {},
      {
        agents: { ag1: null },
      },
    );

    await expect(
      useCase.execute({
        agencyId: 'a1',
        agentId: 'ag1',
        name: 'Regular Step',
      }),
    ).rejects.toThrow(/Agent with id ag1 not found/);
  });

  it('appends to the next available root order when order is omitted', async () => {
    const useCase = createUseCase({
      s1: { id: 's1', order: 0, agencyId: 'a1', parentId: null },
      s2: { id: 's2', order: 2, agencyId: 'a1', parentId: null },
    });

    const result = await useCase.execute({
      agencyId: 'a1',
      name: 'Regular Step',
    });

    expect(result.order).toBe(3);
  });

  it('ignores terminal destinations when appending a root step', async () => {
    const useCase = createUseCase({
      final: { id: 'final', name: 'Finalizado', stepKind: 'final', order: 9999, agencyId: 'a1', parentId: null },
      fail: { id: 'fail', name: 'Falha', stepKind: 'fail', order: 10000, agencyId: 'a1', parentId: null },
    });

    const result = await useCase.execute({ agencyId: 'a1', name: 'First executable step' });

    expect(result.order).toBe(0);
  });

  it('appends after executable siblings even when terminal orders are larger', async () => {
    const useCase = createUseCase({
      s1: { id: 's1', name: 'Executor', stepKind: 'normal', order: 2, agencyId: 'a1', parentId: null },
      final: { id: 'final', name: 'Finalizado', stepKind: 'final', order: 9999, agencyId: 'a1', parentId: null },
    });

    const result = await useCase.execute({ agencyId: 'a1', name: 'Reviewer' });

    expect(result.order).toBe(3);
  });

  it('rejects duplicate order in the same sequence before persistence', async () => {
    const useCase = createUseCase({
      s1: { id: 's1', name: 'Existing', order: 3, agencyId: 'a1', parentId: null },
    });

    await expect(
      useCase.execute({
        agencyId: 'a1',
        name: 'Regular Step',
        order: 3,
      }),
    ).rejects.toThrow(/order 3 is already used/i);
  });
});
