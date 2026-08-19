export const AGENCY_FINAL_STEP_NAME = 'Finalizado';

export const AGENCY_FAIL_STEP_NAME = 'Falha';

export const AGENCY_FINAL_STEP_ORDER = 2_147_483_646;

export const AGENCY_FAIL_STEP_ORDER = 2_147_483_647;

export const AGENCY_MAX_EXECUTABLE_STEP_ORDER = AGENCY_FINAL_STEP_ORDER - 1;

export const AGENCY_OUTCOME_LABELS = ['cancelado', 'concluído', 'falha'] as const;

export type AgencyOutcomeLabel = (typeof AGENCY_OUTCOME_LABELS)[number];

export const AGENCY_FINAL_STEP_DESCRIPTION =
  'Step terminal da agência. Qualquer agente pode encerrar a task aqui usando send_task com label obrigatória: cancelado, concluído ou falha.';

export const AGENCY_FAIL_STEP_DESCRIPTION =
  'Step de falha automática da agência. A task é roteada para cá quando um agente não utiliza send_task para indicar o próximo passo.';

export function isAgencyOutcomeLabel(value: unknown): value is AgencyOutcomeLabel {
  return typeof value === 'string' && (AGENCY_OUTCOME_LABELS as readonly string[]).includes(value);
}
