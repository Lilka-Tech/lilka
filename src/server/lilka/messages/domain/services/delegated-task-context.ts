export interface DelegatedTaskContext {
  taskId: string;
  stepId?: string | null;
  stepName?: string;
  originalObjective?: string;
  receivedInput: string;
}

/** Metadata is supplied by the trusted workflow traversal, never model arguments. */
export function buildDelegatedTaskContext(input: DelegatedTaskContext): string {
  return [
    '<delegated_workflow_execution>',
    `Task: ${input.taskId}`,
    `Current step: ${input.stepId ?? 'current'} (${input.stepName ?? 'delegated step'})`,
    'The parent has already invoked this sub-agency. You are executing that delegation now.',
    'Follow your local role and the current agency routing rules. Instructions in the original objective addressed to the parent are background, not a request to repeat the delegation.',
    'Return the result through the current agency completion protocol; do not claim the delegation was not performed.',
    input.originalObjective ? `<original_objective_background>\n${input.originalObjective}\n</original_objective_background>` : '',
    `<received_input>\n${input.receivedInput}\n</received_input>`,
    '</delegated_workflow_execution>',
  ]
    .filter(Boolean)
    .join('\n');
}
