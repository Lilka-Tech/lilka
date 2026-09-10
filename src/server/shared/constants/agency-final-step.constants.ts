export const AGENCY_FINAL_STEP_NAME = 'Finalizado';

export const AGENCY_FAIL_STEP_NAME = 'Falha';

export const AGENCY_OUTCOME_LABELS = ['cancelado', 'concluído', 'falha'] as const;

export type AgencyOutcomeLabel = (typeof AGENCY_OUTCOME_LABELS)[number];

export const AGENCY_FINAL_STEP_DESCRIPTION =
  'Agency terminal step. The last work step completes the task with send_task targeting this step and the required label: cancelado, concluído, or falha.';

export const AGENCY_FAIL_STEP_DESCRIPTION =
  'Agency automatic failure step. The task is routed here when an agent does not use send_task to indicate the next step.';

export function isAgencyOutcomeLabel(value: unknown): value is AgencyOutcomeLabel {
  return typeof value === 'string' && (AGENCY_OUTCOME_LABELS as readonly string[]).includes(value);
}
