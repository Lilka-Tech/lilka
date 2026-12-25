import { describe, expect, it } from 'bun:test';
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
    update: async (id: string, data: any) => Object.assign(options.agencies?.[id] ?? {}, data),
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
  const referenceValidator = new StepReferenceValidator(makeLogger(), mockRepo, agencyRepo, agentRepo);
  return new CreateStepUseCase(makeLogger(), mockRepo, referenceValidator, agencyRepo);
}

describe('CreateStepUseCase validations', () => {
  it('sets the first executable root as the agency entry', async () => {
    const agency = { id: 'a1', name: 'Agency', entryStepId: null };
    const useCase = createUseCase({}, { agencies: { a1: agency } });

    await useCase.execute({ agencyId: 'a1', agentId: 'agent-1', name: 'Executor' });

    expect(agency.entryStepId).toBe('new-step');
  });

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

  it('rejects a sub-agency owned by another project', async () => {
    const useCase = createUseCase(
      {},
      {
        agencies: {
          a1: { id: 'a1', name: 'Parent', projectId: 'project-1' },
          a2: { id: 'a2', name: 'Foreign child', projectId: 'project-2' },
        },
      },
    );

    await expect(useCase.execute({ agencyId: 'a1', subAgencyId: 'a2', name: 'Foreign child' })).rejects.toThrow(/same project/i);
  });

  it('accepts a sub-agency owned by the same project', async () => {
    const useCase = createUseCase(
      {},
      {
        agencies: {
          a1: { id: 'a1', name: 'Parent', projectId: 'project-1' },
          a2: { id: 'a2', name: 'Child', projectId: 'project-1' },
        },
      },
    );

    const result = await useCase.execute({ agencyId: 'a1', subAgencyId: 'a2', name: 'Child' });
    expect(result.subAgencyId).toBe('a2');
  });

  it('rejects using the agency itself as a sub-agency', async () => {
    const useCase = createUseCase({}, { agencies: { a1: { id: 'a1', name: 'Parent', projectId: 'project-1' } } });

    await expect(useCase.execute({ agencyId: 'a1', subAgencyId: 'a1', name: 'Cycle' })).rejects.toThrow(/cannot use itself/i);
  });

  it('rejects an indirect sub-agency cycle', async () => {
    const useCase = createUseCase(
      {
        bToC: { id: 'bToC', agencyId: 'b', subAgencyId: 'c' },
        cToA: { id: 'cToA', agencyId: 'c', subAgencyId: 'a' },
      },
      {
        agencies: {
          a: { id: 'a', name: 'A', projectId: 'project-1' },
          b: { id: 'b', name: 'B', projectId: 'project-1' },
          c: { id: 'c', name: 'C', projectId: 'project-1' },
        },
      },
    );

    await expect(useCase.execute({ agencyId: 'a', subAgencyId: 'b', name: 'A to B' })).rejects.toThrow(/create a cycle/i);
  });

  it('accepts a nested sub-agency graph that does not point back to its owner', async () => {
    const useCase = createUseCase(
      {
        bToC: { id: 'bToC', agencyId: 'b', subAgencyId: 'c' },
      },
      {
        agencies: {
          a: { id: 'a', name: 'A', projectId: 'project-1' },
          b: { id: 'b', name: 'B', projectId: 'project-1' },
          c: { id: 'c', name: 'C', projectId: 'project-1' },
        },
      },
    );

    const result = await useCase.execute({ agencyId: 'a', subAgencyId: 'b', name: 'A to B' });
    expect(result.subAgencyId).toBe('b');
  });

  it('does not persist a position for new graph nodes', async () => {
    const useCase = createUseCase({
      s1: { id: 's1', order: 0, agencyId: 'a1', parentId: null },
      s2: { id: 's2', order: 2, agencyId: 'a1', parentId: null },
    });

    const result = await useCase.execute({
      agencyId: 'a1',
      name: 'Regular Step',
    });

    expect(result).not.toHaveProperty('order');
  });

  it('does not derive a position from terminal destinations', async () => {
    const useCase = createUseCase({
      final: { id: 'final', name: 'Finalizado', stepKind: 'final', order: 9999, agencyId: 'a1', parentId: null },
      fail: { id: 'fail', name: 'Falha', stepKind: 'fail', order: 10000, agencyId: 'a1', parentId: null },
    });

    const result = await useCase.execute({ agencyId: 'a1', name: 'First executable step' });

    expect(result).not.toHaveProperty('order');
  });

  it('does not derive a position from executable siblings', async () => {
    const useCase = createUseCase({
      s1: { id: 's1', name: 'Executor', stepKind: 'normal', order: 2, agencyId: 'a1', parentId: null },
      final: { id: 'final', name: 'Finalizado', stepKind: 'final', order: 9999, agencyId: 'a1', parentId: null },
    });

    const result = await useCase.execute({ agencyId: 'a1', name: 'Reviewer' });

    expect(result).not.toHaveProperty('order');
  });

  it('ignores no positional concern when graph nodes share no route', async () => {
    const useCase = createUseCase({
      s1: { id: 's1', name: 'Existing', order: 3, agencyId: 'a1', parentId: null },
    });

    const result = await useCase.execute({ agencyId: 'a1', name: 'Regular Step' });
    expect(result).not.toHaveProperty('order');
  });

  it('accepts a valid returnStepId belonging to the same line and rejects cross-line returnStepId', async () => {
    const useCase = createUseCase({
      impl: { id: 'impl', name: 'Implementer', agencyId: 'a1', parentId: null },
      otherImpl: { id: 'otherImpl', name: 'Other', agencyId: 'a2', parentId: null },
    });

    const created = await useCase.execute({
      agencyId: 'a1',
      name: 'CorrectnessGate',
      stepKind: 'quality_gate',
      returnStepId: 'impl',
    });
    expect(created.returnStepId).toBe('impl');

    await expect(
      useCase.execute({
        agencyId: 'a1',
        name: 'BadGate',
        stepKind: 'quality_gate',
        returnStepId: 'otherImpl',
      }),
    ).rejects.toThrow(/belongs to another line/i);
  });
});
