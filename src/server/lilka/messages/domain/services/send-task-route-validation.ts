import type { AgencyCompletionMode } from '@/server/lilka/tasks/domain/types/task.types';
import {
  AGENCY_FAIL_STEP_NAME,
  AGENCY_FINAL_STEP_NAME,
  AGENCY_OUTCOME_LABELS,
  type AgencyOutcomeLabel,
} from '@/server/shared/constants/agency-final-step.constants';

export type SendTaskRouteCatalogEntry = { id: string; name: string };

export const MIN_TERMINAL_WALKTHROUGH_CHARS = 20;

export type ValidateSendTaskRouteInput = {
  completionMode: AgencyCompletionMode;
  finalStepId?: string | null;
  failStepId?: string | null;
  allowedNextStepIds?: string[];
  targetStepId: string;
  label?: string | null;
  walkthrough?: string | null;
  requireTerminalWalkthrough?: boolean;
  catalog: SendTaskRouteCatalogEntry[];
};

export type SendTaskRouteValidationResult = { success: true; resolvedStepId: string } | { success: false; code: string; error: string; nextStep?: string };

const FINAL_STEP_ALIASES = new Set(['finalizado', 'completed', 'done', 'concluído', 'concluido']);
const FAIL_STEP_ALIASES = new Set(['falha', 'failed', 'cancelled', 'canceled', 'cancelado']);

const OUTCOME_LABEL_ALIASES: Record<string, AgencyOutcomeLabel> = {
  cancelado: 'cancelado',
  cancelled: 'cancelado',
  canceled: 'cancelado',
  concluído: 'concluído',
  concluido: 'concluído',
  completed: 'concluído',
  done: 'concluído',
  falha: 'falha',
  failed: 'falha',
};

export function normalizeAgencyOutcomeLabel(value: unknown): AgencyOutcomeLabel | null {
  if (typeof value !== 'string') return null;
  return OUTCOME_LABEL_ALIASES[value.trim().toLowerCase()] ?? null;
}

function resolveTerminalAlias(catalog: SendTaskRouteCatalogEntry[], lowered: string): string | null {
  if (FINAL_STEP_ALIASES.has(lowered)) {
    return catalog.find((entry) => FINAL_STEP_ALIASES.has(entry.name.trim().toLowerCase()))?.id ?? null;
  }
  if (FAIL_STEP_ALIASES.has(lowered)) {
    return catalog.find((entry) => FAIL_STEP_ALIASES.has(entry.name.trim().toLowerCase()))?.id ?? null;
  }
  return null;
}

function findCatalogMatchByName(
  catalog: SendTaskRouteCatalogEntry[],
  lowered: string,
  allowedIds?: ReadonlySet<string>,
): SendTaskRouteCatalogEntry | undefined {
  const matches = catalog.filter((entry) => entry.name.trim().toLowerCase() === lowered);
  if (matches.length === 0) return undefined;
  if (allowedIds?.size) {
    return matches.find((entry) => allowedIds.has(entry.id)) ?? matches[0];
  }
  return matches[0];
}

export function resolveSendTaskTargetStepId(
  catalog: SendTaskRouteCatalogEntry[],
  targetStepId?: string | null,
  allowedStepIds?: readonly string[],
): string | null {
  if (!targetStepId?.trim()) return null;
  const normalized = targetStepId.trim();
  if (catalog.some((entry) => entry.id === normalized)) return normalized;
  const lowered = normalized.toLowerCase();
  const allowedSet = allowedStepIds?.length ? new Set(allowedStepIds) : undefined;
  const byName = findCatalogMatchByName(catalog, lowered, allowedSet);
  if (byName) return byName.id;
  return resolveTerminalAlias(catalog, lowered);
}

function checkHandoffTerminalTarget(
  input: ValidateSendTaskRouteInput,
  resolvedStepId: string,
  targetsFinal: boolean,
  targetsFail: boolean,
): Extract<SendTaskRouteValidationResult, { success: false }> | null {
  if (input.completionMode !== 'handoff') return null;
  const explicitlyAllowed = Boolean(input.allowedNextStepIds?.includes(resolvedStepId));
  if ((!targetsFinal && !targetsFail) || explicitlyAllowed) return null;
  return {
    success: false,
    code: 'SEND_TASK_TERMINAL_TARGET',
    error: 'send_task accepts only nonterminal destinations during handoff stations unless explicitly allowed.',
    nextStep: 'Route to an allowed destination station, or complete the final work station and send_task to Completed/Finalizado with label.',
  };
}

function checkTerminalWalkthroughRequirement(
  input: ValidateSendTaskRouteInput,
  targetsFinal: boolean,
  normalizedLabel: AgencyOutcomeLabel | null,
): Extract<SendTaskRouteValidationResult, { success: false }> | null {
  if (input.requireTerminalWalkthrough !== true || input.completionMode === 'subagency_terminal' || !targetsFinal || normalizedLabel !== 'concluído') {
    return null;
  }
  if ((input.walkthrough ?? '').trim().length >= MIN_TERMINAL_WALKTHROUGH_CHARS) return null;
  return {
    success: false,
    code: 'SEND_TASK_WALKTHROUGH_REQUIRED',
    error:
      'Completing a Line requires a substantive `walkthrough` summarizing delivered changes/artifacts, tests/validations executed with real outcomes, requirements verified, and any caveats.',
    nextStep: 'Call send_task again with a detailed `walkthrough` field (>= 20 characters).',
  };
}

function checkTerminalStepRequirement(
  input: ValidateSendTaskRouteInput,
  targetsFinal: boolean,
  targetsFail: boolean,
): Extract<SendTaskRouteValidationResult, { success: false }> | null {
  if (input.completionMode === 'task_terminal' && !targetsFinal && !targetsFail) {
    return {
      success: false,
      code: 'SEND_TASK_TERMINAL_TARGET_REQUIRED',
      error: 'Final work station must send_task to the Completed/Finalizado or Failed/Falha station with a valid label.',
      nextStep: formatTerminalDestinationHint(input),
    };
  }
  const normalizedLabel = normalizeAgencyOutcomeLabel(input.label);
  if ((targetsFinal || targetsFail) && !normalizedLabel) {
    return {
      success: false,
      code: 'SEND_TASK_LABEL_REQUIRED',
      error: 'Routing to a terminal station requires label: cancelado, concluído, falha (or completed, done, failed, cancelled).',
      nextStep: `Call send_task again with label set to one of: ${AGENCY_OUTCOME_LABELS.join(', ')} (or completed, done, failed, cancelled).`,
    };
  }
  return checkTerminalWalkthroughRequirement(input, targetsFinal, normalizedLabel);
}

function validateTerminalRouteRules(
  input: ValidateSendTaskRouteInput,
  resolvedStepId: string,
): Extract<SendTaskRouteValidationResult, { success: false }> | null {
  const targetsFinal = Boolean(input.finalStepId && resolvedStepId === input.finalStepId);
  const targetsFail = Boolean(input.failStepId && resolvedStepId === input.failStepId);
  return checkHandoffTerminalTarget(input, resolvedStepId, targetsFinal, targetsFail) ?? checkTerminalStepRequirement(input, targetsFinal, targetsFail);
}

function buildPreferredResolutionIds(input: ValidateSendTaskRouteInput): string[] {
  const ids = [...(input.allowedNextStepIds ?? [])];
  if (input.finalStepId) ids.push(input.finalStepId);
  if (input.failStepId) ids.push(input.failStepId);
  return ids;
}

export function validateSendTaskRoute(input: ValidateSendTaskRouteInput): SendTaskRouteValidationResult {
  const resolvedStepId = resolveSendTaskTargetStepId(input.catalog, input.targetStepId, buildPreferredResolutionIds(input));
  if (!resolvedStepId) {
    const allowed = formatAllowedDestinations(input);
    return {
      success: false,
      code: 'SEND_TASK_UNKNOWN_TARGET',
      error: `Unknown send_task destination "${input.targetStepId}".`,
      nextStep: allowed ? `Use one of: ${allowed}` : 'Use a configured destination station id or name from the line context.',
    };
  }

  const terminalError = validateTerminalRouteRules(input, resolvedStepId);
  if (terminalError) return terminalError;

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
      return name ? `${name} (${id})` : id;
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
