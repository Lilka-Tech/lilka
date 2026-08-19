import { describe, expect, it } from 'bun:test';
import { AgencyFinalStepService } from '@/server/lilka/steps/domain/services/agency-final-step.service';

describe('AgencyFinalStepService', () => {
  it('converges duplicate terminals and remaps incoming routes idempotently', async () => {
    const steps: any[] = [
      { id: 'a', agencyId: 'agency', name: 'Work', stepKind: 'normal', order: 0, parentId: null, allowedNextStepIds: ['f2'] },
      { id: 'f1', agencyId: 'agency', name: 'Finalizado', stepKind: 'final', order: 9, parentId: null, allowedNextStepIds: [] },
      { id: 'f2', agencyId: 'agency', name: 'Finalizado', stepKind: 'normal', order: 10, parentId: null, allowedNextStepIds: [] },
      { id: 'x1', agencyId: 'agency', name: 'Falha', stepKind: 'fail', order: 11, parentId: null, allowedNextStepIds: [] },
      { id: 'x2', agencyId: 'agency', name: 'Falha', stepKind: 'fail', order: 12, parentId: null, allowedNextStepIds: [] },
    ];
    const repository = {
      runInTransaction: async (work: (repository: unknown) => Promise<unknown>) => work(repository),
      remapStepReferences: async () => true,
      findByAgency: async () => [...steps],
      findById: async (id: string) => steps.find((step) => step.id === id) ?? null,
      update: async ({ id, ...update }: any) => {
        const step = steps.find((candidate) => candidate.id === id);
        Object.assign(step, update);
        return step;
      },
      delete: async (id: string) => {
        steps.splice(
          steps.findIndex((step) => step.id === id),
          1,
        );
      },
    };
    const service = new AgencyFinalStepService({ info: () => {}, warn: () => {} } as never, repository as never);

    const first = await service.ensureTerminalSteps('agency' as never);
    const second = await service.ensureTerminalSteps('agency' as never);

    expect(first.finalStep.id).toBe('f1');
    expect(first.failStep.id).toBe('x1');
    expect(second.finalStep.id).toBe('f1');
    expect(steps.filter((step) => service.classifyTerminalStep(step) === 'final')).toHaveLength(1);
    expect(steps.filter((step) => service.classifyTerminalStep(step) === 'fail')).toHaveLength(1);
    expect(steps.find((step) => step.id === 'a')?.allowedNextStepIds).toEqual(['f1']);
  });
});
