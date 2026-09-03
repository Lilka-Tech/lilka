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
  '### send_task',
  'After you finish the work of your current role, you must route the task forward with `send_task`.',
  'Prose in the assistant message does not advance the workflow — only a successful `send_task` does.',
  '',
  'Required fields:',
  '- instruction: concise summary of your output, evidence, decisions, risks, and what the next step must do',
  '- targetStepId: one of the allowed destination stepIds listed for this role',
  '',
  '### post_task_comment',
  'Record durable findings, handoffs, and decisions with `post_task_comment`. Chat text and step output are not a substitute.',
  '',
  '### Parallel branches',
  'When instructions say the parallel parent combines results automatically, do not call `send_task`.',
].join('\n');

export function buildAgencyOrchestrationOperationalBlock(input: AgencyOrchestrationOperationalInput): string {
  const sections: string[] = [CORE_PROTOCOL];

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

  if (input.protocolNudge) {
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

export function buildProtocolNudgeUserMessage(input: {
  completionMode: AgencyCompletionMode;
  workOutput: string;
  allowedDestinations?: string[];
}): string {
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
  const destinations =
    input.allowedDestinations?.length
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
