import { AGENCY_FAIL_STEP_NAME, AGENCY_FINAL_STEP_NAME } from '@/server/shared/constants/agency-final-step.constants';
import { isFailStepKind, isFinalStepKind } from '@/server/shared/constants/step-kind.constants';

type TerminalStepCandidate = { id: string; name?: string | null; stepKind?: string | null };

export function resolveFinalStepId(steps: TerminalStepCandidate[]): string | null {
  return steps.find((step) => isFinalStepKind(step.stepKind) || step.name?.trim().toLowerCase() === AGENCY_FINAL_STEP_NAME.toLowerCase())?.id ?? null;
}

export function resolveFailStepId(steps: TerminalStepCandidate[]): string | null {
  return steps.find((step) => isFailStepKind(step.stepKind) || step.name?.trim().toLowerCase() === AGENCY_FAIL_STEP_NAME.toLowerCase())?.id ?? null;
}
