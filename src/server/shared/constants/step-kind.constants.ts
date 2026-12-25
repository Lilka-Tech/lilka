export const STEP_KINDS = ['normal', 'quality_gate', 'human_gate', 'final', 'fail'] as const;

export type StepKind = (typeof STEP_KINDS)[number];

export function isQualityGateStepKind(stepKind: StepKind | string | null | undefined): boolean {
  return stepKind === 'quality_gate';
}

export function isHumanGateStepKind(stepKind: StepKind | string | null | undefined): boolean {
  return stepKind === 'human_gate';
}

export function isFinalStepKind(stepKind: StepKind | string | null | undefined): boolean {
  return stepKind === 'final';
}

export function isFailStepKind(stepKind: StepKind | string | null | undefined): boolean {
  return stepKind === 'fail';
}

export function isTerminalStepKind(stepKind: StepKind | string | null | undefined): boolean {
  return stepKind === 'final' || stepKind === 'fail';
}

type ComparableStep = { id?: string; stepKind?: StepKind | string | null };

export function stepKindOrderRank(stepKind: StepKind | string | null | undefined): number {
  if (stepKind === 'final') return 1;
  if (stepKind === 'fail') return 2;
  return 0;
}

/** Stable presentation order only. Graph edges own execution semantics. */
export function compareAgencySteps<T extends ComparableStep>(left: T, right: T): number {
  return stepKindOrderRank(left.stepKind) - stepKindOrderRank(right.stepKind) || (left.id ?? '').localeCompare(right.id ?? '');
}
