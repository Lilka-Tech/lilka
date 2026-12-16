import { describe, expect, it } from 'bun:test';
import { AgencyFinalStepService } from '@/server/lilka/steps/domain/services/agency-final-step.service';

describe('AgencyFinalStepService', () => {
  it('creates English display metadata while preserving legacy terminal recognition', async () => {
    const rows: any[] = [];
    const service = new AgencyFinalStepService(
      { info() {} } as never,
      {
        findByAgency: async () => rows,
        create: async (data: any) => {
          const row = { ...data, id: String(rows.length) };
          rows.push(row);
          return row;
        },
      } as never,
    );
    const final = await service.ensureFinalStep('agency' as never);
    const fail = await service.ensureFailStep('agency' as never);
    expect(final.name).toBe('Completed');
    expect(fail.name).toBe('Failed');
    expect(final.description).toContain('Line terminal station');
    expect(final.description).toContain('cancelado, concluído, or falha');
    expect(service.classifyTerminalStep({ name: 'Finalizado', stepKind: 'normal' })).toBe('final');
    expect(service.classifyTerminalStep({ name: 'Falha', stepKind: 'normal' })).toBe('fail');
    expect(service.classifyTerminalStep({ name: 'Completed', stepKind: 'normal' })).toBeNull();
  });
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
