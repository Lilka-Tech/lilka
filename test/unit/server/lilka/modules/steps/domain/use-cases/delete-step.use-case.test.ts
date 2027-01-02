import { describe, expect, it } from 'bun:test';
import { DeleteStepUseCase } from '@/server/lilka/steps/domain/use-cases/delete-step.use-case';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const logger = createPinoLoggerMock() as any;

describe('DeleteStepUseCase', () => {
  it('blocks deletion of mandatory final and fail stations', async () => {
    const steps: Record<string, any> = {
      final: { id: 'final', name: 'Completed', agencyId: 'a1', stepKind: 'final' },
      fail: { id: 'fail', name: 'Failed', agencyId: 'a1', stepKind: 'fail' },
    };
    const stepRepo = {
      findById: async (id: string) => steps[id] ?? null,
      findChildrenByParentId: async () => [],
      update: async () => null,
      delete: async () => ({ affected: 1 }),
    } as any;
    const agencyRepo = { findById: async () => ({ id: 'a1', steps: Object.values(steps) }), update: async () => null } as any;
    const useCase = new DeleteStepUseCase(logger, stepRepo, agencyRepo);

    await expect(useCase.execute('final')).rejects.toThrow(/Cannot delete the mandatory "Completed" station/);
    await expect(useCase.execute('fail')).rejects.toThrow(/Cannot delete the mandatory "Failed" station/);
  });

  it('clears returnStepId and allowedNextStepIds referencing the deleted station', async () => {
    const updatedPayloads: any[] = [];
    const impl = { id: 'impl', name: 'Implementer', agencyId: 'a1', stepKind: 'normal', allowedNextStepIds: ['gate'] };
    const gate = {
      id: 'gate',
      name: 'CorrectnessGate',
      agencyId: 'a1',
      stepKind: 'quality_gate',
      returnStepId: 'impl',
      allowedNextStepIds: ['impl', 'final'],
    };
    const gateReturnOnly = {
      id: 'gate-2',
      name: 'ContractsGate',
      agencyId: 'a1',
      stepKind: 'quality_gate',
      returnStepId: 'impl',
      allowedNextStepIds: ['final'],
    };
    const stepRepo = {
      findById: async (id: string) => (id === 'impl' ? impl : null),
      findChildrenByParentId: async () => [],
      update: async (payload: any) => {
        updatedPayloads.push(payload);
        return payload;
      },
      delete: async () => ({ affected: 1 }),
    } as any;
    const agencyRepo = {
      findById: async () => ({ id: 'a1', entryStepId: 'impl', steps: [impl, gate, gateReturnOnly] }),
      update: async () => null,
    } as any;

    const useCase = new DeleteStepUseCase(logger, stepRepo, agencyRepo);
    await useCase.execute('impl');

    expect(updatedPayloads).toEqual([
      { id: 'gate', allowedNextStepIds: ['final'], returnStepId: null },
      { id: 'gate-2', returnStepId: null },
    ]);
  });
});
