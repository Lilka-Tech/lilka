import type { AgencyCompletionMode } from '@/server/lilka/tasks/domain/types/task.types';
import { AGENCY_FINAL_STEP_NAME, AGENCY_OUTCOME_LABELS } from '@/server/shared/constants/agency-final-step.constants';

export type AgencyOrchestrationOperationalInput = {
  completionMode: AgencyCompletionMode;
  finalStepId?: string | null;
  failStepId?: string | null;
  allowedNextStepIds?: string[];
  nextStepLabels?: string[];
  protocolNudge?: boolean;
};

const CORE_PROTOCOL = [
  '## Lilka agency orchestration',
  '',
  'A Lilka task is a durable workflow card: input, step history, agent comments, and structured routing.',
  '',
  '### Shared task, scoped responsibility',
  'The agency shares responsibility for the overall task outcome. You own only the work assigned to your current step: focus on that scope, avoid repeating completed work, and provide the evidence and output the next step needs.',
  '',
  '### send_task',
  'For handoff and final work roles, route the task forward with `send_task` after finishing your work.',
  'For those roles, prose does not advance the workflow — only a successful `send_task` does.',
  'Choose a listed destination step and pass its step ID as `targetStepId`; the agent name identifies its owner but is not the routing value.',
  'Example: call `send_task` with `{ instruction: "<result, evidence, open risks, and next action>", targetStepId: "<listed-step-id>" }`.',
  '',
  'Required fields:',
  '- instruction: concise summary of your output, evidence, decisions, risks, and what the next step must do',
  '- targetStepId: one of the allowed destination stepIds listed for this role',
  '',
  '### post_task_comment',
  'Use `post_task_comment` only when the note is relevant to another agency agent or the user: a decision, blocker, clarification request, verified finding, or evidence needed later. Do not post routine progress or duplicate the handoff; put the step result in `send_task.instruction`.',
  'Comments from an external agent are task-level context. They do not restart, resume, or reroute the task.',
  '',
  '### Parallel branches',
  'When instructions say the parallel parent combines results automatically, do not call `send_task`.',
].join('\n');

export function buildAgencyOrchestrationOperationalBlock(input: AgencyOrchestrationOperationalInput): string {
  const sections: string[] = [
    input.completionMode === 'parallel_branch'
      ? [
          '## Lilka agency orchestration',
          'A Lilka task is a durable workflow card: input, step history, agent comments, and structured routing.',
          'The agency shares responsibility for the overall task outcome. Own only your assigned branch, avoid repeating completed work, and return evidence the parallel parent can reconcile.',
          'Record only durable findings relevant to another agency agent or the user with `post_task_comment`; do not post routine progress or duplicate your branch output.',
        ].join('\n\n')
      : CORE_PROTOCOL,
  ];

  if (input.completionMode === 'task_terminal' || input.completionMode === 'subagency_terminal') {
    sections.push(
      [
        '### Final work step',
        `Finish your analysis/validation, then call ` +
          '`send_task` with `targetStepId` pointing to the `' +
          AGENCY_FINAL_STEP_NAME +
          '` step and a required `label`: ' +
          AGENCY_OUTCOME_LABELS.join(', ') +
          '.',
        'Do not rely on Lilka to finalize without `send_task`.',
        input.finalStepId ? `Final step id: ${input.finalStepId}` : '',
        input.failStepId ? `Failure step id (only if outcome is falha): ${input.failStepId}` : '',
      ]
        .filter(Boolean)
        .join('\n'),
    );
  } else if (input.completionMode === 'parallel_branch') {
    sections.push('### Parallel role\nComplete only this branch. The parallel parent merges outputs; do not call `send_task`.');
  } else {
    sections.push('### Handoff\nAfter completing this role, call `send_task` for the configured next step.');
    if (input.nextStepLabels?.length) {
      sections.push(`Allowed next steps:\n${input.nextStepLabels.join('\n')}`);
    }
  }

  if (input.protocolNudge && input.completionMode !== 'parallel_branch') {
    sections.push(
      [
        '### Mandatory action now',
        'Your generation is complete. You must perform the handoff via `send_task` before ending.',
        'Do not add more prose — call the routing tool now.',
      ].join('\n'),
    );
  }

  return sections.join('\n\n');
}

export function buildProtocolNudgeUserMessage(input: { completionMode: AgencyCompletionMode; workOutput: string; allowedDestinations?: string[] }): string {
  const preview = input.workOutput.slice(0, 2000);
  if (input.completionMode === 'task_terminal' || input.completionMode === 'subagency_terminal') {
    return [
      'Your work is complete. You must perform the handoff via send_task NOW to finalize the task.',
      '',
      `Work output to route:\n${preview}`,
      '',
      'Required send_task fields:',
      '- instruction: summary of your work output above',
      `- targetStepId: the ${AGENCY_FINAL_STEP_NAME} step id`,
      `- label: one of ${AGENCY_OUTCOME_LABELS.join(', ')}`,
    ].join('\n');
  }
  const destinations = input.allowedDestinations?.length
    ? input.allowedDestinations.map((id) => `- ${id}`).join('\n')
    : '- one of your allowed destinations from Team Overview';
  return [
    'Your work is complete. You must perform the handoff via send_task NOW.',
    '',
    `Work output to route:\n${preview}`,
    '',
    'Required send_task fields:',
    '- instruction: summary of your work output above',
    `- targetStepId: ${destinations}`,
  ].join('\n');
}
