import type { AgencyCompletionMode } from '@/server/lilka/tasks/domain/types/task.types';
import {
  AGENCY_FAIL_STEP_NAME,
  AGENCY_FINAL_STEP_NAME,
  AGENCY_OUTCOME_LABELS,
  isAgencyOutcomeLabel,
} from '@/server/shared/constants/agency-final-step.constants';

export type SendTaskRouteCatalogEntry = { id: string; name: string };

export type ValidateSendTaskRouteInput = {
  completionMode: AgencyCompletionMode;
  finalStepId?: string | null;
  failStepId?: string | null;
  allowedNextStepIds?: string[];
  targetStepId: string;
  label?: string | null;
  catalog: SendTaskRouteCatalogEntry[];
};

export type SendTaskRouteValidationResult = { success: true; resolvedStepId: string } | { success: false; code: string; error: string; nextStep?: string };

export function resolveSendTaskTargetStepId(catalog: SendTaskRouteCatalogEntry[], targetStepId?: string | null): string | null {
  if (!targetStepId?.trim()) return null;
  const normalized = targetStepId.trim();
  if (catalog.some((entry) => entry.id === normalized)) return normalized;
  const byName = catalog.find((entry) => entry.name.toLowerCase() === normalized.toLowerCase());
  return byName?.id ?? null;
}

export function validateSendTaskRoute(input: ValidateSendTaskRouteInput): SendTaskRouteValidationResult {
  const resolvedStepId = resolveSendTaskTargetStepId(input.catalog, input.targetStepId);
  if (!resolvedStepId) {
    const allowed = formatAllowedDestinations(input);
    return {
      success: false,
      code: 'SEND_TASK_UNKNOWN_TARGET',
      error: `Unknown send_task destination "${input.targetStepId}".`,
      nextStep: allowed ? `Use one of: ${allowed}` : 'Use a configured destination station id from the operational instructions.',
    };
  }

  const targetsFinal = Boolean(input.finalStepId && resolvedStepId === input.finalStepId);
  const targetsFail = Boolean(input.failStepId && resolvedStepId === input.failStepId);
  const explicitlyAllowedFail = targetsFail && Boolean(input.allowedNextStepIds?.includes(resolvedStepId));

  if (input.completionMode === 'handoff' && (targetsFinal || (targetsFail && !explicitlyAllowedFail))) {
    return {
      success: false,
      code: 'SEND_TASK_TERMINAL_TARGET',
      error: 'send_task accepts only nonterminal destinations during handoff stations.',
      nextStep: 'Route to a nonterminal station, or complete the final work station and send_task to Finalizado with label.',
    };
  }

  if (input.completionMode === 'task_terminal' && !targetsFinal && !targetsFail) {
    return {
      success: false,
      code: 'SEND_TASK_TERMINAL_TARGET_REQUIRED',
      error: 'Final work station must send_task to the Finalizado or Falha station with a valid label.',
      nextStep: formatTerminalDestinationHint(input),
    };
  }

  if ((targetsFinal || targetsFail) && !isAgencyOutcomeLabel(input.label)) {
    return {
      success: false,
      code: 'SEND_TASK_LABEL_REQUIRED',
      error: 'Routing to a terminal station requires label: cancelado, concluído or falha.',
      nextStep: `Call send_task again with label set to one of: ${AGENCY_OUTCOME_LABELS.join(', ')}.`,
    };
  }

  if ((input.completionMode === 'handoff' || input.completionMode === 'task_terminal') && input.allowedNextStepIds?.length) {
    if (!input.allowedNextStepIds.includes(resolvedStepId)) {
      const allowed = formatAllowedDestinations(input);
      return {
        success: false,
        code: 'SEND_TASK_UNAUTHORIZED_TARGET',
        error: `Destination "${input.targetStepId}" is not allowed from this station.`,
        nextStep: allowed ? `Use one of: ${allowed}` : 'Use a destination from the allowed list for this station.',
      };
    }
  }

  return { success: true, resolvedStepId };
}

function formatAllowedDestinations(input: ValidateSendTaskRouteInput): string {
  const ids = input.allowedNextStepIds ?? [];
  if (ids.length === 0) return '';
  return ids
    .map((id) => {
      const name = input.catalog.find((entry) => entry.id === id)?.name;
      return name ? `${id} (${name})` : id;
    })
    .join(', ');
}

function formatTerminalDestinationHint(input: ValidateSendTaskRouteInput): string {
  const parts: string[] = [];
  if (input.finalStepId) {
    parts.push(`${input.finalStepId} (${AGENCY_FINAL_STEP_NAME})`);
  }
  if (input.failStepId) {
    parts.push(`${input.failStepId} (${AGENCY_FAIL_STEP_NAME})`);
  }
  return parts.length ? `Route to ${parts.join(' or ')} with a required label.` : 'Route to the configured terminal station with a required label.';
}

export function buildSendTaskRouteCatalog(input: {
  agencyWorkflow?: { members: Array<{ stepId: string; stepName: string }> } | null;
  finalStepId?: string | null;
  failStepId?: string | null;
}): SendTaskRouteCatalogEntry[] {
  const catalog = new Map<string, string>();
  for (const member of input.agencyWorkflow?.members ?? []) {
    catalog.set(member.stepId, member.stepName);
  }
  if (input.finalStepId) catalog.set(input.finalStepId, AGENCY_FINAL_STEP_NAME);
  if (input.failStepId) catalog.set(input.failStepId, AGENCY_FAIL_STEP_NAME);
  return [...catalog.entries()].map(([id, name]) => ({ id, name }));
}
