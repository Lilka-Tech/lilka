import { describe, expect, it } from 'bun:test';
import { ApplyProjectSnapshotUseCase } from '@/server/lilka/projects/domain/use-cases/apply-project-snapshot.use-case';
import {
  AGENCY_FAIL_STEP_NAME,
  AGENCY_FAIL_STEP_ORDER,
  AGENCY_FINAL_STEP_NAME,
  AGENCY_FINAL_STEP_ORDER,
} from '@/server/shared/constants/agency-final-step.constants';
import { ProjectVisibility } from '@/server/shared/enums/project/project-visibility.enum';
import { EMPTY_PROJECT_SNAPSHOT } from '@/server/shared/schemas/project-snapshot.schema';

const projectId = '00000000-0000-4000-8000-000000000001';
const agencyId = '00000000-0000-4000-8000-000000000002';

type StoredStep = {
  id: string;
  agencyId: string;
  name: string;
  order: number;
  stepKind: string;
  parentId: string | null;
  allowedNextStepIds: string[];
};

const terminalSnapshotStep = (kind: 'final' | 'fail') => ({
  ref: `step:${kind}`,
  name: kind === 'final' ? AGENCY_FINAL_STEP_NAME : AGENCY_FAIL_STEP_NAME,
  description: `${kind} terminal`,
  order: kind === 'final' ? AGENCY_FINAL_STEP_ORDER : AGENCY_FAIL_STEP_ORDER,
  stepKind: kind,
  allowedNextStepRefs: [],
  maxRetries: 1,
});

function createHarness(snapshotTerminalKinds: Array<'final' | 'fail'>) {
  const project: any = { id: projectId, remoteVersion: 0 };
  const steps = new Map<string, StoredStep>();
  const mappings = new Map<string, string>();
  let terminalCreates = 0;

  const stepRepository = {
    findByAgency: async (id: string) => [...steps.values()].filter((step) => step.agencyId === id),
    findById: async (id: string) => steps.get(id) ?? null,
    delete: async (id: string) => {
      steps.delete(id);
    },
    create: async (input: Omit<StoredStep, 'id' | 'parentId'> & { parentId?: string | null }) => {
      const step = { ...input, id: `terminal-${++terminalCreates}`, parentId: input.parentId ?? null } as StoredStep;
      steps.set(step.id, step);
      return step;
    },
    update: async (input: Partial<StoredStep> & { id: string }) => {
      const existing = steps.get(input.id);
      if (!existing) return null;
      const updated = { ...existing, ...input };
      steps.set(updated.id, updated);
      return updated;
    },
  };
  const terminalService = {
    classifyTerminalStep: (step: { name: string; stepKind: string }) => {
      const name = step.name.trim().toLowerCase();
      if (step.stepKind === 'final' || name === AGENCY_FINAL_STEP_NAME.toLowerCase()) return 'final';
      if (step.stepKind === 'fail' || name === AGENCY_FAIL_STEP_NAME.toLowerCase()) return 'fail';
      return null;
    },
    ensureTerminalSteps: async () => {
      const ensure = async (kind: 'final' | 'fail') => {
        const existing = [...steps.values()].find((step) => step.stepKind === kind);
        if (existing) return existing;
        return stepRepository.create({
          agencyId,
          name: kind === 'final' ? AGENCY_FINAL_STEP_NAME : AGENCY_FAIL_STEP_NAME,
          order: kind === 'final' ? AGENCY_FINAL_STEP_ORDER : AGENCY_FAIL_STEP_ORDER,
          stepKind: kind,
          allowedNextStepIds: [],
        });
      };
      return { finalStep: await ensure('final'), failStep: await ensure('fail') };
    },
  };
  const entityRepository = { create: (value: any) => value, save: async (value: any) => value };
  const useCase = new ApplyProjectSnapshotUseCase(
    { info: () => undefined, debug: () => undefined } as any,
    { findById: async () => project, update: async (_id: string, data: any) => Object.assign(project, data) } as any,
    {} as any,
    {
      create: async (data: any) => ({ ...data, id: agencyId }),
      update: async (_id: string, data: any) => ({ ...data, id: agencyId }),
      findById: async () => ({ id: agencyId, projectId }),
    } as any,
    stepRepository as any,
    { upsertScopeSetting: async () => undefined } as any,
    { execute: async () => ({ id: 'memory' }) } as any,
    {} as any,
    {} as any,
    {} as any,
    {
      resolveMappedLocalId: async (_project: string, ref: string) => mappings.get(ref) ?? null,
      registerMapping: async ({ harnessRef, localId }: { harnessRef: string; localId: string }) => mappings.set(harnessRef, localId),
    } as any,
    entityRepository as any,
    entityRepository as any,
    entityRepository as any,
    entityRepository as any,
    entityRepository as any,
    entityRepository as any,
    entityRepository as any,
    entityRepository as any,
    entityRepository as any,
    entityRepository as any,
    entityRepository as any,
    terminalService as any,
    { canonicalOrders: () => new Map() } as any,
  );
  const snapshot = {
    ...EMPTY_PROJECT_SNAPSHOT,
    meta: { ...EMPTY_PROJECT_SNAPSHOT.meta, name: 'Legacy project', visibility: ProjectVisibility.PRIVATE },
    harness: {
      ...EMPTY_PROJECT_SNAPSHOT.harness,
      agencies: [
        {
          ref: 'agency:legacy',
          name: 'Legacy agency',
          description: 'Snapshot produced before both terminal steps were mandatory',
          steps: [
            {
              ref: 'step:work',
              name: 'Executar trabalho',
              description: 'Step executável legado',
              order: 0,
              stepKind: 'normal',
              allowedNextStepRefs: snapshotTerminalKinds.length > 0 ? [`step:${snapshotTerminalKinds[0]}`] : [],
              maxRetries: 1,
            },
            ...snapshotTerminalKinds.map(terminalSnapshotStep),
          ],
        },
      ],
    },
  };

  return { useCase, snapshot, steps, getTerminalCreates: () => terminalCreates };
}

describe('ApplyProjectSnapshotUseCase legacy terminal reconciliation', () => {
  for (const scenario of [
    { label: 'fail', present: ['final'] as Array<'final' | 'fail'> },
    { label: 'final', present: ['fail'] as Array<'final' | 'fail'> },
    { label: 'both terminal steps', present: [] as Array<'final' | 'fail'> },
  ]) {
    it(`retains canonical terminals and remains idempotent when the legacy snapshot omits ${scenario.label}`, async () => {
      const harness = createHarness(scenario.present);

      await harness.useCase.execute(projectId, harness.snapshot as any);
      const firstIds = [...harness.steps.values()].map((step) => step.id).sort();
      const createsAfterFirstImport = harness.getTerminalCreates();

      expect([...harness.steps.values()].map((step) => step.stepKind).sort()).toEqual(['fail', 'final', 'normal']);
      expect([...harness.steps.values()].find((step) => step.stepKind === 'final')?.order).toBe(AGENCY_FINAL_STEP_ORDER);
      expect([...harness.steps.values()].find((step) => step.stepKind === 'fail')?.order).toBe(AGENCY_FAIL_STEP_ORDER);
      if (scenario.present.length > 0) {
        const work = [...harness.steps.values()].find((step) => step.stepKind === 'normal');
        const routedTerminal = [...harness.steps.values()].find((step) => step.stepKind === scenario.present[0]);
        expect(work?.allowedNextStepIds).toEqual([routedTerminal?.id]);
      }

      await harness.useCase.execute(projectId, harness.snapshot as any);

      expect([...harness.steps.values()].map((step) => step.stepKind).sort()).toEqual(['fail', 'final', 'normal']);
      expect([...harness.steps.values()].map((step) => step.id).sort()).toEqual(firstIds);
      expect(harness.getTerminalCreates()).toBe(createsAfterFirstImport);
    });
  }
});
