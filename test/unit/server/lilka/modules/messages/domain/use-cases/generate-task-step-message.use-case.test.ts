import { describe, expect, it } from 'bun:test';
import { GenerateTaskStepMessageUseCase } from '@/server/lilka/messages/domain/use-cases/generate-task-step-message.use-case';

describe('GenerateTaskStepMessageUseCase', () => {
  it('skips memory context when project.injectMemoryContext is false', async () => {
    const useCase = Object.create(GenerateTaskStepMessageUseCase.prototype) as GenerateTaskStepMessageUseCase & {
      projects: { findOne: () => Promise<{ injectMemoryContext: boolean } | null> };
    };
    useCase.projects = {
      findOne: async () => ({ injectMemoryContext: false }),
    };

    expect(await (useCase as any).shouldInjectMemoryContext('project-1')).toBe(false);
  });

  it('defaults to injecting memory when project setting is missing', async () => {
    const useCase = Object.create(GenerateTaskStepMessageUseCase.prototype) as GenerateTaskStepMessageUseCase & {
      projects: { findOne: () => Promise<{ injectMemoryContext: boolean } | null> };
    };
    useCase.projects = {
      findOne: async () => null,
    };

    expect(await (useCase as any).shouldInjectMemoryContext('project-1')).toBe(true);
  });

  describe('workflow_transition domain (D6)', () => {
    const catalog = [
      { id: 'step-review', name: 'Review' },
      { id: 'step-implement', name: 'Implement' },
      { id: 'step-qa', name: 'QA' },
      { id: 'step-secret', name: 'Not reachable from here' },
    ];

    function useCase(): any {
      return Object.create(GenerateTaskStepMessageUseCase.prototype);
    }

    it('builds workflow candidates from the fixture of 3 allowed next steps', () => {
      const allowedNextStepIds = ['step-review', 'step-implement', 'step-qa'];

      const candidates = useCase().buildWorkflowTransitionCandidates(allowedNextStepIds, catalog);

      expect(candidates).toHaveLength(3);
      expect(candidates).toEqual([
        { kind: 'CONTINUE', targetStepId: 'step-review', label: 'Review' },
        { kind: 'CONTINUE', targetStepId: 'step-implement', label: 'Implement' },
        { kind: 'CONTINUE', targetStepId: 'step-qa', label: 'QA' },
      ]);
    });

    it('excludes any step outside the allowed-next-step list from the candidate space', () => {
      const allowedNextStepIds = ['step-review', 'step-implement', 'step-qa'];

      const candidates = useCase().buildWorkflowTransitionCandidates(allowedNextStepIds, catalog);

      expect(candidates.some((candidate: { targetStepId?: string }) => candidate.targetStepId === 'step-secret')).toBe(false);
    });

    it('returns an empty candidate space when there are no legal next steps', () => {
      expect(useCase().buildWorkflowTransitionCandidates(undefined, catalog)).toEqual([]);
      expect(useCase().buildWorkflowTransitionCandidates([], catalog)).toEqual([]);
    });

    it('materializes a send_task plan that passes validateSendTaskRoute for an allowed target', () => {
      const materialized = useCase().materializeWorkflowSendTask({
        targetStepId: 'step-implement',
        completionMode: 'handoff',
        finalStepId: 'final-step',
        failStepId: 'fail-step',
        allowedNextStepIds: ['step-review', 'step-implement', 'step-qa'],
        catalog,
      });

      expect(materialized).toEqual({ resolvedStepId: 'step-implement', label: 'Implement' });
    });

    it('discards a materialized plan targeting a step outside the allowed list (illegal transition)', () => {
      const materialized = useCase().materializeWorkflowSendTask({
        targetStepId: 'step-secret',
        completionMode: 'handoff',
        finalStepId: 'final-step',
        failStepId: 'fail-step',
        allowedNextStepIds: ['step-review', 'step-implement', 'step-qa'],
        catalog,
      });

      expect(materialized).toBeNull();
    });

    it('returns null when System 1 has no workflow plan to materialize', () => {
      const materialized = useCase().materializeWorkflowSendTask({
        targetStepId: undefined,
        completionMode: 'handoff',
        allowedNextStepIds: ['step-review'],
        catalog,
      });

      expect(materialized).toBeNull();
    });
  });
});
