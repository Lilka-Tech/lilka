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

  it('renders an enriched <line_context> block with Line explanation, Task title, topology, Participants & responsibilities, [YOU ARE HERE], comment collaboration guidance, upstream trail, and destinations', () => {
    const useCase = Object.create(GenerateTaskStepMessageUseCase.prototype) as any;
    const context = useCase.formatAgencySystemContext({
      baseSystemPrompt: '',
      taskTitle: 'Add streaming CSV parser',
      stepId: 'draft-id',
      stepName: 'Draft',
      stepDescription: 'Write the draft artifact.',
      stepKind: 'normal',
      stepAttempt: 1,
      stepMaxAttempts: 1,
      entryStepId: 'research-id',
      lineTopologySteps: [
        { id: 'research-id', name: 'Research', description: 'Gather sources', stepKind: 'normal', allowedNextStepIds: ['draft-id'], agentName: 'Researcher' },
        { id: 'draft-id', name: 'Draft', description: 'Write the draft artifact.', stepKind: 'normal', allowedNextStepIds: ['review-id'], agentName: 'Writer' },
        {
          id: 'review-id',
          name: 'Review',
          description: 'Verify citations and clarity.',
          stepKind: 'quality_gate',
          returnStepId: 'draft-id',
          allowedNextStepIds: ['final-id'],
          agentName: 'Reviewer',
        },
      ],
      upstreamRecords: [
        {
          stepId: 'research-id',
          stepName: 'Research',
          status: 'completed',
          attempt: 1,
          observations: 'Collected 5 primary sources and key metrics.',
          artifacts: ['notes/sources.md'],
          verification: 'All links verified',
        },
      ],
      agencyWorkflow: {
        name: 'EditorialLine',
        description: 'Produce a verified report.',
        members: [
          { stepId: 'research-id', stepName: 'Research', stepDescription: 'Gather sources', agentName: 'Researcher', allowedNextStepIds: ['draft-id'] },
          { stepId: 'draft-id', stepName: 'Draft', stepDescription: 'Write the draft artifact.', agentName: 'Writer', allowedNextStepIds: ['review-id'] },
          {
            stepId: 'review-id',
            stepName: 'Review',
            stepDescription: 'Verify citations and clarity.',
            agentName: 'Reviewer',
            allowedNextStepIds: ['final-id'],
          },
        ],
      },
      allowedNextStepIds: ['review-id', 'final-id', 'fail-id'],
      finalStepId: 'final-id',
      failStepId: 'fail-id',
      completionMode: 'handoff',
      parallelBranch: false,
    });

    expect(context).toContain('<line_context>');
    expect(context).toContain('Line: EditorialLine');
    expect(context).toContain('collaborative multi-station workflow');
    expect(context).toContain('Task: Add streaming CSV parser');
    expect(context).toContain('Goal: Produce a verified report.');
    expect(context).toContain('Topology: 1. Research -> 2. Draft [YOU ARE HERE] -> 3. Review (gate, returns->Draft) -> Completed');
    expect(context).toContain('Participants & responsibilities:');
    expect(context).toContain('- Research (agent: Researcher) — Gather sources');
    expect(context).toContain('- Draft (agent: Writer) [YOU ARE HERE] — Write the draft artifact.');
    expect(context).toContain('- Review (agent: Reviewer) — Verify citations and clarity.');
    expect(context).toContain('Current station: Draft (kind: normal, attempt: 1/1)');
    expect(context).toContain('Responsibility: Write the draft artifact.');
    expect(context).toContain("Scope: Complete ONLY this station's responsibility; do not repeat completed upstream work.");
    expect(context).toContain('list_task_comments');
    expect(context).toContain('post_task_comment');
    expect(context).toContain('Upstream trail:');
    expect(context).toContain('- Research: Collected 5 primary sources and key metrics. | artifacts: notes/sources.md | verification: All links verified');
    expect(context).toContain('Allowed next stations:');
    expect(context).toContain('- Review (review-id) [owner: Reviewer] — Verify citations and clarity.');
    expect(context).toContain('walkthrough REQUIRED for concluído');
    expect(context).toContain('requires label: falha');
    expect(context).toContain('</line_context>');
  });

  it('lists nonterminal destinations when a handoff step has no explicit route list', () => {
    const useCase = Object.create(GenerateTaskStepMessageUseCase.prototype) as any;
    const context = useCase.formatAgencySystemContext({
      stepId: 'work-id',
      stepName: 'Work',
      agencyWorkflow: {
        name: 'Example',
        description: 'Deliver a feature.',
        members: [
          { stepId: 'work-id', stepName: 'Work', stepDescription: 'Run main task', agentName: 'Worker', allowedNextStepIds: [] },
          { stepId: 'final-id', stepName: 'Finalizado', stepDescription: null, agentName: 'System', allowedNextStepIds: [] },
        ],
      },
      allowedNextStepIds: [],
      finalStepId: 'final-id',
      completionMode: 'handoff',
      parallelBranch: false,
    });
    expect(context).toContain('- Work (work-id) [owner: Worker] — Run main task');
    expect(context).not.toContain('Finalizado (final-id)');
  });

  it('gives quality_gate stations strict JSON verdict rules without send_task or nudge demands', () => {
    const block = buildAgencyOrchestrationOperationalBlock({
      completionMode: 'quality_gate',
      protocolNudge: true,
      nextStepLabels: ['- impl-id: Implement'],
    });
    expect(block).toContain('Do not call `send_task`');
    expect(block).toContain('"status": "approved" | "changes_required"');
    expect(block).not.toContain('Mandatory action now');
    expect(block).not.toContain('Allowed next stations');

    const useCase = Object.create(GenerateTaskStepMessageUseCase.prototype) as any;
    const context = useCase.formatAgencySystemContext({
      baseSystemPrompt: '',
      stepName: 'CorrectnessGate',
      stepDescription: 'Validate tests and edge cases.',
      agencyWorkflow: {
        name: 'ReviewLine',
        description: 'Deliver verified code.',
        members: [
          { stepId: 'impl-id', stepName: 'Implement', stepDescription: null, agentName: 'Implementer', allowedNextStepIds: [] },
          { stepId: 'gate-b', stepName: 'ContractsGate', stepDescription: null, agentName: 'Contracts', allowedNextStepIds: [] },
        ],
      },
      allowedNextStepIds: ['impl-id', 'gate-b'],
      finalStepId: 'final-id',
      completionMode: 'quality_gate',
      parallelBranch: false,
      protocolNudge: true,
    });
    expect(context).toContain('Do not call `send_task`');
    expect(context).not.toContain('impl-id: Implement');
    expect(context).not.toContain('Mandatory action now');
  });
});
