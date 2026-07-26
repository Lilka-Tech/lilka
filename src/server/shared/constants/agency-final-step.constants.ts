export const AGENCY_FINAL_STEP_NAME = 'Finalizado';

export const AGENCY_FINAL_STEP_ORDER = 9999;

export const AGENCY_OUTCOME_LABELS = ['cancelado', 'concluído', 'falha'] as const;

export type AgencyOutcomeLabel = (typeof AGENCY_OUTCOME_LABELS)[number];

export const AGENCY_FINAL_STEP_DESCRIPTION =
  'Step terminal da agência. Qualquer agente pode encerrar a task aqui usando send_task com label obrigatória: cancelado, concluído ou falha.';

export function isAgencyOutcomeLabel(value: unknown): value is AgencyOutcomeLabel {
  return typeof value === 'string' && (AGENCY_OUTCOME_LABELS as readonly string[]).includes(value);
}
