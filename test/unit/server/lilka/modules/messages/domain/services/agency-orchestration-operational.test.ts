import { describe, expect, it } from 'bun:test';
import { buildAgencyOrchestrationOperationalBlock } from '@/server/lilka/messages/domain/services/agency-orchestration-operational';
import { GenerateTaskStepMessageUseCase } from '@/server/lilka/messages/domain/use-cases/generate-task-step-message.use-case';

describe('agency orchestration instructions', () => {
  it('gives parallel workers one completion rule without handoff requirements', () => {
    const result = buildAgencyOrchestrationOperationalBlock({ completionMode: 'parallel_branch', protocolNudge: true });
    expect(result).toContain('do not call `send_task`');
    expect(result).not.toContain('must route');
    expect(result).not.toContain('Required fields');
    expect(result).not.toContain('Mandatory action now');
    expect(result).toContain('post_task_comment');
    expect(result).toContain('shares responsibility for the overall task outcome');
    expect(result).toContain('assigned branch');
  });

  it('preserves explicit handoff destinations and terminal labels', () => {
    const handoff = buildAgencyOrchestrationOperationalBlock({ completionMode: 'handoff', nextStepLabels: ['- review-id: Review'] });
    expect(handoff).toContain('call `send_task`');
    expect(handoff).toContain('- review-id: Review');
    expect(handoff).toContain('targetStepId');
    expect(handoff).toContain('only when the note is relevant');
    const terminal = buildAgencyOrchestrationOperationalBlock({ completionMode: 'task_terminal', finalStepId: 'final-id' });
    expect(terminal).toContain('required `label`');
    expect(terminal).toContain('final-id');
  });

  it('lists each configured step and its agent in the handoff context', () => {
    const useCase = Object.create(GenerateTaskStepMessageUseCase.prototype) as any;
    const context = useCase.formatAgencySystemContext({
      baseSystemPrompt: '',
      stepName: 'Plan',
      stepDescription: 'Produce a plan.',
      agencyWorkflow: {
        name: 'Example',
        description: 'Deliver a feature.',
        members: [
          { stepId: 'implement-id', stepName: 'Implement', stepDescription: null, agentName: 'Implementer', allowedNextStepIds: [] },
          { stepId: 'review-id', stepName: 'Review', stepDescription: null, agentName: 'Reviewer', allowedNextStepIds: [] },
        ],
      },
      allowedNextStepIds: ['implement-id', 'review-id'],
      completionMode: 'handoff',
      parallelBranch: false,
    });
    expect(context).toContain('implement-id: Implement — agente: Implementer');
    expect(context).toContain('review-id: Review — agente: Reviewer');
  });

  it('lists nonterminal destinations when a handoff step has no explicit route list', () => {
    const useCase = Object.create(GenerateTaskStepMessageUseCase.prototype) as any;
    const context = useCase.formatAgencySystemContext({
      agencyWorkflow: {
        name: 'Example',
        description: 'Deliver a feature.',
        members: [
          { stepId: 'work-id', stepName: 'Work', stepDescription: null, agentName: 'Worker', allowedNextStepIds: [] },
          { stepId: 'final-id', stepName: 'Finalizado', stepDescription: null, agentName: 'System', allowedNextStepIds: [] },
        ],
      },
      allowedNextStepIds: [],
      finalStepId: 'final-id',
      completionMode: 'handoff',
      parallelBranch: false,
    });
    expect(context).toContain('work-id: Work — agente: Worker');
    expect(context).not.toContain('final-id:');
  });
});
